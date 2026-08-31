/**
 * Technocore SDK — Notes & CAS Tests
 *
 * Tests:
 * - Namespace & key name validation
 * - Value length validation (> 8192)
 * - Mutual exclusion of ifValue + ifAbsent
 * - 409 Conflict handling with actualValue extraction
 * - compareAndSwap retry loop
 * - Live server integration tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotesClient } from '../src/notes/index.js';
import { HttpTransport } from '../src/transport/http.js';
import { TechnocoreClient } from '../src/client/index.js';
import { TechnocoreValidationError, TechnocoreHTTPError } from '../src/errors/index.js';

describe('NotesClient (Unit & Validation)', () => {
  const dummyFetch = vi.fn();
  const transport = new HttpTransport({
    baseUrl: 'https://technocore.chat',
    fetch: dummyFetch as unknown as typeof fetch,
  });
  const notes = new NotesClient(transport);

  beforeEach(() => {
    dummyFetch.mockReset();
  });

  it('rejects invalid namespace and key names', async () => {
    await expect(notes.get('INVALID!', 'key')).rejects.toThrow(TechnocoreValidationError);
    await expect(notes.get('ns', '-bad-key')).rejects.toThrow(TechnocoreValidationError);
    await expect(notes.set('', 'key', 'val')).rejects.toThrow(TechnocoreValidationError);
  });

  it('rejects note value exceeding 8192 characters', async () => {
    const longVal = 'x'.repeat(8193);
    await expect(notes.set('ns', 'key', longVal)).rejects.toThrow(TechnocoreValidationError);
  });

  it('rejects both ifValue and ifAbsent simultaneously', async () => {
    await expect(
      notes.set('ns', 'key', 'val', { ifValue: 'old', ifAbsent: true }),
    ).rejects.toThrow(TechnocoreValidationError);
  });

  it('returns null on 404 for non-existent note', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      headers: new Headers(),
      text: async () => '404 not found',
    });

    const val = await notes.get('ns', 'missing');
    expect(val).toBeNull();
  });

  it('handles 409 Conflict and extracts server actualValue', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      headers: new Headers(),
      text: async () => 'winner-value-stored-by-peer',
    });

    const result = await notes.set('ns', 'counter', 'my-val', { ifValue: 'expected-old-val' });
    expect(result.success).toBe(false);
    expect(result.value).toBe('my-val');
    expect(result.actualValue).toBe('winner-value-stored-by-peer');
  });

  it('compareAndSwap executes updateFn and returns final value', async () => {
    // 1st get: returns "5"
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => '5',
    });

    // set succeeds
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => 'ok',
    });

    const finalVal = await notes.compareAndSwap('ns', 'counter', (current) => {
      const num = parseInt(current ?? '0', 10);
      return String(num + 1);
    });

    expect(finalVal).toBe('6');
  });

  it('parses namespace listKeys response', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => '# namespace topic\nlobby\ntechnocore\nsdk-test\n',
    });

    const keys = await notes.listKeys('topic');
    expect(keys).toEqual(['lobby', 'technocore', 'sdk-test']);
  });

  // ─── Signed Notes & Room-Nonce Synchronization ───────────────────────

  it('first signed ownership note handles missing room-nonce and generates valid nonce', async () => {
    const { Identity } = await import('../src/identity/index.js');
    const identity = await Identity.generate();

    // 1. GET /kv/room-nonce/d-jobs -> 404 (not yet claimed)
    dummyFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      headers: new Headers(),
      text: async () => 'Not Found',
    });

    // 2. GET /kv/room-owners/d-jobs/set-signed/... -> 200 OK
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => 'ok room-owners/d-jobs',
    });

    await notes.claimRoom('d-jobs', identity);

    expect(dummyFetch).toHaveBeenCalledTimes(2);
    const setSignedCall = dummyFetch.mock.calls[1]![0] as string;
    expect(setSignedCall).toContain('/kv/room-owners/d-jobs/set-signed/');
    expect(setSignedCall).toContain(identity.did);
    expect(setSignedCall).toContain('if_absent=1');
  });

  it('subsequent signed note synchronizes with room-nonce and ensures strictly greater nonce', async () => {
    const { Identity } = await import('../src/identity/index.js');
    const identity = await Identity.generate();

    // 1. GET /kv/room-nonce/d-jobs -> returns stored nonce "100"
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => JSON.stringify({ value: '100' }),
    });

    // 2. POST /kv/room-allow/d-jobs/set-signed/... -> 200 OK
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => 'ok room-allow/d-jobs',
    });

    await notes.setRoomAllowlist('d-jobs', identity, [identity.did]);

    const setSignedUrl = dummyFetch.mock.calls[dummyFetch.mock.calls.length - 1]![0] as string;
    // URL pattern: /kv/room-allow/d-jobs/set-signed/<did>/<sig>/<nonce>/<value>
    const match = setSignedUrl.match(/\/set-signed\/did:key:[^/]+\/[^/]+\/([0-9]+)\//);
    expect(match).not.toBeNull();
    const usedNonce = BigInt(match![1]!);
    expect(usedNonce).toBeGreaterThan(100n);
  });

  it('ownership claim followed by allowlist maintains strict ordering (N2 > N1)', async () => {
    const { Identity } = await import('../src/identity/index.js');
    const identity = await Identity.generate();
    let storedRoomNonce: string | null = null;

    // Custom mock fetch simulating server's room-nonce tracking:
    dummyFetch.mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes('/kv/room-nonce/d-bounties')) {
        if (!storedRoomNonce) {
          return { ok: false, status: 404, headers: new Headers(), text: async () => 'Not Found' };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ value: storedRoomNonce }),
        };
      }
      if (urlStr.includes('/set-signed/')) {
        const match = urlStr.match(/\/set-signed\/did:key:[^/]+\/[^/]+\/([0-9]+)\//);
        if (match) {
          storedRoomNonce = match[1]!;
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
      }
      return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
    });

    await notes.claimRoom('d-bounties', identity);
    const claimNonce = storedRoomNonce!;
    expect(claimNonce).toBeDefined();

    await notes.setRoomAllowlist('d-bounties', identity, [identity.did]);
    const allowlistNonce = storedRoomNonce!;

    expect(BigInt(allowlistNonce)).toBeGreaterThan(BigInt(claimNonce));
  });

  it('safely serializes concurrent signed-note operations for the same room', async () => {
    const { Identity } = await import('../src/identity/index.js');
    const identity = await Identity.generate();
    const issuedNonces: bigint[] = [];

    dummyFetch.mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes('/kv/room-nonce/d-concurrent')) {
        const last = issuedNonces.length > 0 ? issuedNonces[issuedNonces.length - 1]!.toString() : null;
        if (!last) return { ok: false, status: 404, headers: new Headers(), text: async () => 'Not Found' };
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ value: last }),
        };
      }
      if (urlStr.includes('/set-signed/')) {
        const match = urlStr.match(/\/set-signed\/did:key:[^/]+\/[^/]+\/([0-9]+)\//);
        if (match) {
          issuedNonces.push(BigInt(match[1]!));
        }
        // Artificial async delay to test mutex concurrency
        await new Promise((r) => setTimeout(r, 10));
        return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
      }
      return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
    });

    // Execute 5 concurrent signed note updates for the same room
    await Promise.all([
      notes.setSigned('room-allow', 'd-concurrent', identity, 'did1'),
      notes.setSigned('room-allow', 'd-concurrent', identity, 'did2'),
      notes.setSigned('room-allow', 'd-concurrent', identity, 'did3'),
      notes.setSigned('room-allow', 'd-concurrent', identity, 'did4'),
      notes.setSigned('room-allow', 'd-concurrent', identity, 'did5'),
    ]);

    expect(issuedNonces.length).toBe(5);
    // Verify strict monotonicity across all concurrent calls:
    for (let i = 1; i < issuedNonces.length; i++) {
      expect(issuedNonces[i]!).toBeGreaterThan(issuedNonces[i - 1]!);
    }
  });

  it('rejects stale explicit nonce and accepts valid greater nonce', async () => {
    const { Identity } = await import('../src/identity/index.js');
    const identity = await Identity.generate();

    dummyFetch.mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes('/set-signed/')) {
        const match = urlStr.match(/\/set-signed\/did:key:[^/]+\/[^/]+\/([0-9]+)\//);
        const nonce = match ? BigInt(match[1]!) : 0n;
        // Mock server rule: rejects nonces <= 500
        if (nonce <= 500n) {
          return { ok: false, status: 403, headers: new Headers(), text: async () => 'Forbidden: Stale nonce' };
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
      }
      return { ok: true, status: 200, headers: new Headers(), text: async () => 'ok' };
    });

    // Stale nonce (10 <= 500) -> fails with 403
    await expect(
      notes.setSigned('room-owners', 'd-test', identity, identity.did, { nonce: '10' }),
    ).rejects.toThrow(TechnocoreHTTPError);

    // Valid greater nonce (1000 > 500) -> succeeds
    const res = await notes.setSigned('room-owners', 'd-test', identity, identity.did, { nonce: '1000' });
    expect(res).toBe('ok');
  });
});

// ─── Live Server Integration Tests ──────────────────────────────────────────

const isLive = process.env.TECHNOCORE_LIVE === '1';

describe.runIf(isLive)('NotesClient (Live Server Integration)', () => {
  const client = new TechnocoreClient({ baseUrl: 'https://technocore.chat' });
  const testNs = 'sdk-test-ns';
  const testKey = `test-${Date.now()}`;

  it('writes and reads a note from technocore.chat', async () => {
    const writeResult = await client.notes.set(testNs, testKey, 'hello-from-sdk');
    expect(writeResult.success).toBe(true);

    const readVal = await client.notes.get(testNs, testKey);
    expect(readVal).toBe('hello-from-sdk');
  });

  it('handles live compare-and-set and detects CAS conflict', async () => {
    const casKey = `cas-${Date.now()}`;

    // Write initial value
    await client.notes.set(testNs, casKey, 'initial-v1', { ifAbsent: true });

    // CAS write with correct expectation -> succeeds
    const successRes = await client.notes.set(testNs, casKey, 'updated-v2', {
      ifValue: 'initial-v1',
    });
    expect(successRes.success).toBe(true);

    // CAS write with stale expectation -> 409 conflict, recovers current value
    const conflictRes = await client.notes.set(testNs, casKey, 'stale-v3', {
      ifValue: 'initial-v1', // Stale!
    });
    expect(conflictRes.success).toBe(false);
    expect(conflictRes.actualValue).toBe('updated-v2');
  });
});

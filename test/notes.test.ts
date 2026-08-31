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

import { describe, it, expect, vi } from 'vitest';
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

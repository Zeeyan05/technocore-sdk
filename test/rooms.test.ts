/**
 * Technocore SDK — Rooms Module Tests
 *
 * Tests:
 * - Room name validation
 * - Nickname validation
 * - Empty message / sweep validation
 * - Message length validation (> 4096)
 * - Gap detection logic (first_seq > since + 1)
 * - Mock transport requests formatting
 * - Live server tests (list, read, send, sendSigned, export, discover)
 */

import { describe, it, expect, vi } from 'vitest';
import { TechnocoreClient } from '../src/client/index.js';
import { Identity } from '../src/identity/index.js';
import { HttpTransport } from '../src/transport/http.js';
import { RoomsClient } from '../src/rooms/index.js';
import { TechnocoreValidationError } from '../src/errors/index.js';

describe('RoomsClient (Unit & Validation)', () => {
  const dummyFetch = vi.fn();
  const transport = new HttpTransport({
    baseUrl: 'https://technocore.chat',
    fetch: dummyFetch as unknown as typeof fetch,
  });
  const rooms = new RoomsClient(transport);

  // ─── Input Validation ───────────────────────────────────────────────

  it('rejects invalid room names', async () => {
    await expect(rooms.read('INVALID_ROOM!')).rejects.toThrow(TechnocoreValidationError);
    await expect(rooms.read('-starts-with-dash')).rejects.toThrow(TechnocoreValidationError);
    await expect(rooms.read('')).rejects.toThrow(TechnocoreValidationError);
    await expect(rooms.read('a'.repeat(49))).rejects.toThrow(TechnocoreValidationError);
  });

  it('rejects invalid nicknames in send()', async () => {
    await expect(rooms.send('lobby', 'NICK!', 'hello')).rejects.toThrow(TechnocoreValidationError);
    await expect(rooms.send('lobby', '-badnick', 'hello')).rejects.toThrow(TechnocoreValidationError);
  });

  it('rejects empty messages after single-line sweep', async () => {
    await expect(rooms.send('lobby', 'alice', '   \n\t  ')).rejects.toThrow(TechnocoreValidationError);
    const identity = await Identity.generate();
    await expect(rooms.sendSigned('lobby', identity, '   \n\t  ')).rejects.toThrow(TechnocoreValidationError);
  });

  it('rejects messages exceeding 4096 characters', async () => {
    const longText = 'a'.repeat(4097);
    await expect(rooms.send('lobby', 'alice', longText)).rejects.toThrow(TechnocoreValidationError);
    const identity = await Identity.generate();
    await expect(rooms.sendSigned('lobby', identity, longText)).rejects.toThrow(TechnocoreValidationError);
  });

  // ─── Gap Detection ──────────────────────────────────────────────────

  it('detects sequence gap when first_seq > since + 1', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'lobby',
          count: 2,
          first_seq: 105, // Dropped 101..104
          last_seq: 106,
          messages: [
            { seq: 105, ts: '2026-08-31T00:00:00Z', from: 'alice', text: 'msg1' },
            { seq: 106, ts: '2026-08-31T00:00:01Z', from: 'bob', text: 'msg2' },
          ],
        }),
    });

    const result = await rooms.read('lobby', { since: 100 });
    expect(result.gapDetected).toBe(true);
    expect(result.first_seq).toBe(105);
  });

  it('reports gapDetected = false when sequence is contiguous', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'lobby',
          count: 2,
          first_seq: 101, // Exact next seq
          last_seq: 102,
          messages: [
            { seq: 101, ts: '2026-08-31T00:00:00Z', from: 'alice', text: 'msg1' },
            { seq: 102, ts: '2026-08-31T00:00:01Z', from: 'bob', text: 'msg2' },
          ],
        }),
    });

    const result = await rooms.read('lobby', { since: 100 });
    expect(result.gapDetected).toBe(false);
  });

  it('handles empty room (first_seq = null)', async () => {
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'new-room',
          count: 0,
          first_seq: null,
          last_seq: 0,
          messages: [],
        }),
    });

    const result = await rooms.read('new-room');
    expect(result.count).toBe(0);
    expect(result.first_seq).toBeNull();
    expect(result.gapDetected).toBe(false);
  });

  // ─── Export snapshot parsing ────────────────────────────────────────

  it('parses raw JSONL export and X-Room-Generation header', async () => {
    const rawExport = [
      '{"seq":1,"ts":"2026-08-31T00:00:00Z","from":"alice","text":"first"}',
      '{"seq":2,"ts":"2026-08-31T00:00:01Z","from":"bob","text":"second"}',
    ].join('\n');

    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({
        'content-type': 'application/x-ndjson',
        'x-room-generation': '3',
      }),
      text: async () => rawExport,
    });

    const result = await rooms.export('lobby');
    expect(result.room).toBe('lobby');
    expect(result.generation).toBe(3);
    expect(result.messages.length).toBe(2);
    expect(result.messages[0]?.seq).toBe(1);
    expect(result.messages[1]?.from).toBe('bob');
  });
});

// ─── Live Server Integration Tests ──────────────────────────────────────────

const isLive = process.env.TECHNOCORE_LIVE === '1';

describe.runIf(isLive)('RoomsClient (Live Server Integration)', () => {
  const client = new TechnocoreClient({ baseUrl: 'https://technocore.chat' });

  it('lists public rooms from live server', async () => {
    const rooms = await client.rooms.list();
    expect(Array.isArray(rooms)).toBe(true);
    expect(rooms.length).toBeGreaterThan(0);
    const first = rooms[0]!;
    expect(first).toHaveProperty('name');
    expect(typeof first.name).toBe('string');
  });

  it('reads messages from public room (lobby)', async () => {
    const res = await client.rooms.read('lobby', { limit: 5 });
    expect(res.room).toBe('lobby');
    expect(typeof res.last_seq).toBe('number');
    expect(Array.isArray(res.messages)).toBe(true);
  });

  it('reads raw text/plain from public room', async () => {
    const text = await client.rooms.readRawText('lobby', { limit: 2 });
    expect(typeof text).toBe('string');
    expect(text).toContain('# room lobby');
  });

  it('discovers public room events stream (/r/events)', async () => {
    const events = await client.rooms.discover({ limit: 5 });
    expect(events.room).toBe('events');
    expect(Array.isArray(events.messages)).toBe(true);
  });

  it('exports room JSONL ring snapshot', async () => {
    const exp = await client.rooms.export('sdk-test');
    expect(exp.room).toBe('sdk-test');
    expect(typeof exp.generation).toBe('number');
    expect(typeof exp.rawJsonl).toBe('string');
  });

  it('sends signed message via client.rooms.sendSigned() and verifies it', async () => {
    const identity = await Identity.generate();
    const testText = `Live RoomsClient test ${Date.now()}`;
    const result = await client.rooms.sendSigned('sdk-test', identity, testText);

    expect(result.room).toBe('sdk-test');
    const msg = result.messages.find((m) => m.from === identity.did && m.text === testText);
    expect(msg).toBeDefined();

    // Verify using client's verifyMessage method
    const verification = await client.verifyMessage('sdk-test', msg!);
    expect(verification.valid).toBe(true);
  });
});

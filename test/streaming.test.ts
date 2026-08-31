/**
 * Technocore SDK — Streaming Tests
 *
 * Tests:
 * - AsyncIterable yielding messages
 * - Cursor advancement
 * - Sequence gap callback invocation
 * - Error retry & backoff
 * - AbortSignal clean cancellation
 * - Live server stream test
 */

import { describe, it, expect, vi } from 'vitest';
import { RoomsClient } from '../src/rooms/index.js';
import { streamRoom } from '../src/streaming/index.js';
import { HttpTransport } from '../src/transport/http.js';
import { TechnocoreClient } from '../src/client/index.js';
import { Identity } from '../src/identity/index.js';
import { TechnocoreHTTPError } from '../src/errors/index.js';

describe('Streaming (Unit & Simulation)', () => {
  it('yields incoming messages and advances cursor', async () => {
    const dummyFetch = vi.fn();
    const transport = new HttpTransport({
      baseUrl: 'https://technocore.chat',
      fetch: dummyFetch as unknown as typeof fetch,
    });
    const rooms = new RoomsClient(transport);

    // Initial read response
    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'lobby',
          count: 2,
          first_seq: 10,
          last_seq: 11,
          messages: [
            { seq: 10, ts: '2026-08-31T00:00:00Z', from: 'alice', text: 'hello' },
            { seq: 11, ts: '2026-08-31T00:00:01Z', from: 'bob', text: 'world' },
          ],
        }),
    });

    const controller = new AbortController();
    const received: string[] = [];

    for await (const item of streamRoom(rooms, 'lobby', {
      since: 9,
      signal: controller.signal,
    })) {
      received.push(item.message.text);
      if (received.length === 2) {
        controller.abort(); // Clean exit
      }
    }

    expect(received).toEqual(['hello', 'world']);
  });

  it('triggers onGap callback when sequence gap occurs', async () => {
    const dummyFetch = vi.fn();
    const transport = new HttpTransport({
      baseUrl: 'https://technocore.chat',
      fetch: dummyFetch as unknown as typeof fetch,
    });
    const rooms = new RoomsClient(transport);

    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'lobby',
          count: 1,
          first_seq: 50, // Gap: previous was 10
          last_seq: 50,
          messages: [{ seq: 50, ts: '2026-08-31T00:00:00Z', from: 'alice', text: 'resumed' }],
        }),
    });

    const controller = new AbortController();
    let gapReported: { lastSeenSeq: number; firstReceivedSeq: number; missedEstimate: number } | null = null;

    for await (const _ of streamRoom(rooms, 'lobby', {
      since: 10,
      signal: controller.signal,
      onGap: (gap) => {
        gapReported = gap;
        controller.abort();
      },
    })) {
      // Loop ends on gap
    }

    expect(gapReported).not.toBeNull();
    expect(gapReported?.lastSeenSeq).toBe(10);
    expect(gapReported?.firstReceivedSeq).toBe(50);
    expect(gapReported?.missedEstimate).toBe(39);
  });

  it('retries on transient errors and invokes onError callback', async () => {
    const dummyFetch = vi.fn();
    const transport = new HttpTransport({
      baseUrl: 'https://technocore.chat',
      fetch: dummyFetch as unknown as typeof fetch,
    });
    const rooms = new RoomsClient(transport);

    // Fail once with 503, then succeed
    dummyFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      headers: new Headers(),
      text: async () => 'Service Unavailable',
    });

    dummyFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () =>
        JSON.stringify({
          room: 'lobby',
          count: 1,
          first_seq: 1,
          last_seq: 1,
          messages: [{ seq: 1, ts: '2026-08-31T00:00:00Z', from: 'alice', text: 'recovered' }],
        }),
    });

    const controller = new AbortController();
    let errorSeen: Error | null = null;
    const received: string[] = [];

    for await (const item of streamRoom(rooms, 'lobby', {
      since: 0,
      backoffInitialMs: 10, // fast retry for test
      signal: controller.signal,
      onError: (err) => {
        errorSeen = err;
      },
    })) {
      received.push(item.message.text);
      controller.abort();
    }

    expect(errorSeen).not.toBeNull();
    expect(errorSeen).toBeInstanceOf(TechnocoreHTTPError);
    expect(received).toEqual(['recovered']);
  });

  it('terminates immediately if AbortSignal is already aborted', async () => {
    const dummyFetch = vi.fn();
    const transport = new HttpTransport({ fetch: dummyFetch as unknown as typeof fetch });
    const rooms = new RoomsClient(transport);

    const controller = new AbortController();
    controller.abort();

    const items: unknown[] = [];
    for await (const item of streamRoom(rooms, 'lobby', { signal: controller.signal })) {
      items.push(item);
    }

    expect(items.length).toBe(0);
    expect(dummyFetch).not.toHaveBeenCalled();
  });
});

// ─── Live Server Streaming Test ─────────────────────────────────────────────

const isLive = process.env.TECHNOCORE_LIVE === '1';

describe.runIf(isLive)('Streaming (Live Server Integration)', () => {
  it('streams live messages from technocore.chat room and terminates cleanly', async () => {
    const client = new TechnocoreClient({ baseUrl: 'https://technocore.chat' });
    const identity = await Identity.generate();
    const testRoom = 'sdk-test';

    // Step 1: Read current last_seq in room
    const current = await client.rooms.read(testRoom, { limit: 1 });
    const baselineSeq = current.last_seq;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    // Send a message after a brief delay while streaming is active
    const testMessage = `Streaming test message ${Date.now()}`;
    setTimeout(async () => {
      await client.rooms.sendSigned(testRoom, identity, testMessage);
    }, 500);

    const received: string[] = [];
    for await (const item of client.rooms.stream(testRoom, {
      since: baselineSeq,
      wait: 5,
      signal: controller.signal,
    })) {
      if (item.message.text === testMessage) {
        received.push(item.message.text);
        controller.abort(); // We received our message, end stream
      }
    }

    clearTimeout(timeout);
    expect(received).toContain(testMessage);
  });
});

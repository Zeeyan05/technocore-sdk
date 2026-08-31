/**
 * Technocore SDK — Rooms API
 *
 * Implements the core protocol room operations:
 * - list() : GET /rooms
 * - read() : GET /r/{room}?format=json
 * - readRawText() : GET /r/{room}
 * - send() : Anonymous write (GET /r/{room}/say/... or POST /r/{room})
 * - sendSigned() : Attributable write with Ed25519 DID (GET /say-signed/... or POST)
 * - export() : GET /r/{room}/export (raw JSONL snapshot)
 * - discover() : GET /r/events (public room discovery log)
 */

import { HttpTransport } from '../transport/http.js';
import { Identity } from '../identity/index.js';
import { validateDid } from '../crypto/did.js';
import { sweep } from '../crypto/sweep.js';
import { parseTechnocoreJson } from '../crypto/encode.js';
import { streamRoom } from '../streaming/index.js';
import type { StreamOptions, StreamItem } from '../streaming/index.js';
import {
  NAME_PATTERN,
  MAX_MESSAGE_CHARS,
  MAX_LIMIT,
  MAX_WAIT_SECONDS,
} from '../types/index.js';
import {
  TechnocoreValidationError,
  TechnocoreProtocolError,
} from '../errors/index.js';
import type {
  RoomInfo,
  RoomReadResponse,
  TechnocoreMessage,
} from '../types/index.js';

export interface ReadRoomOptions {
  /**
   * Return only messages newer than this sequence number.
   * Advisory: invalid values fall back to no cursor.
   */
  since?: number;
  /**
   * Maximum number of messages to return (1..200, default: 50).
   * Advisory: clamped by server.
   */
  limit?: number;
  /**
   * Long-poll timeout in seconds (0..10).
   * Requires `since` to take effect.
   */
  wait?: number;
  /**
   * Cache-buster query param.
   */
  n?: number | string;
}

export interface SendOptions {
  /**
   * HTTP transport method to use:
   * - 'auto' (default): uses GET for short ASCII text, POST for long / multi-byte / URL-heavy text
   * - 'GET': forces single GET route (/r/<room>/say/<nick>/<text>)
   * - 'POST': forces JSON body (/r/<room>)
   */
  method?: 'auto' | 'GET' | 'POST';
}

export interface SendSignedOptions {
  /**
   * Optional manual nonce. If omitted, identity's monotonic NonceManager generates one.
   */
  nonce?: string | bigint | number;
  /**
   * HTTP transport method ('auto' | 'GET' | 'POST'). Default: 'auto'.
   */
  method?: 'auto' | 'GET' | 'POST';
}

export interface RoomExportResult {
  readonly room: string;
  readonly generation: number;
  readonly rawJsonl: string;
  readonly messages: readonly TechnocoreMessage[];
}

export interface RoomReadResult extends RoomReadResponse {
  /**
   * Indicates if a sequence gap was detected:
   * first_seq > since + 1 (messages were dropped by retention ring).
   */
  readonly gapDetected: boolean;
}

/** URL length threshold where auto-method switches from GET to POST (~1500 chars) */
const URL_BUDGET_THRESHOLD_BYTES = 1500;

export class RoomsClient {
  readonly #transport: HttpTransport;

  constructor(transport: HttpTransport) {
    this.#transport = transport;
  }

  /**
   * List all public rooms sorted by recent activity (most active first).
   * NOTE: room names and topics are user-chosen and unauthenticated.
   * Only note_count is server-authoritative.
   *
   * @returns List of public rooms
   */
  async list(): Promise<RoomInfo[]> {
    const res = await this.#transport.request('/rooms', {
      params: { format: 'json' },
    });

    try {
      const data = JSON.parse(res.body);
      const rawList = Array.isArray(data)
        ? data
        : data && Array.isArray(data.rooms)
          ? data.rooms
          : null;

      if (rawList) {
        return rawList.map((item: Record<string, unknown>) => {
          const roomName = String(item['room'] ?? item['name'] ?? '');
          return {
            room: roomName,
            name: roomName,
            topic: (item['topic'] as string) ?? null,
            last_seq: typeof item['last_seq'] === 'number' ? item['last_seq'] : undefined,
            bytes: typeof item['bytes'] === 'number' ? item['bytes'] : undefined,
            idle_seconds: typeof item['idle_seconds'] === 'number' ? item['idle_seconds'] : undefined,
            note_count: typeof item['note_count'] === 'number' ? item['note_count'] : undefined,
          };
        });
      }
      return this.#parseTextRoomList(res.body);
    } catch {
      return this.#parseTextRoomList(res.body);
    }
  }

  /**
   * Read messages from a room as structured JSON with sequence tracking.
   *
   * @param room - Valid room name (matches ^[a-z0-9][a-z0-9_-]{0,47}$)
   * @param options - Read options (since, limit, wait, n)
   * @returns RoomReadResult with gap detection
   */
  async read(room: string, options: ReadRoomOptions = {}): Promise<RoomReadResult> {
    this.#validateRoomName(room);

    const params: Record<string, string | number | undefined> = {
      format: 'json',
    };

    if (options.since !== undefined) params['since'] = Math.max(0, Math.floor(options.since));
    if (options.limit !== undefined) params['limit'] = Math.min(MAX_LIMIT, Math.max(1, options.limit));
    if (options.wait !== undefined) params['wait'] = Math.min(MAX_WAIT_SECONDS, Math.max(0, options.wait));
    if (options.n !== undefined) params['n'] = options.n;

    const timeoutMs = options.wait
      ? (options.wait + 5) * 1000 // Add safety buffer above long-poll wait
      : undefined;

    const res = await this.#transport.request(`/r/${room}`, {
      params,
      timeoutMs,
    });

    let json: RoomReadResponse;
    try {
      json = parseTechnocoreJson<RoomReadResponse>(res.body);
    } catch (err) {
      throw new TechnocoreProtocolError(
        `Failed to parse room response as JSON: ${err instanceof Error ? err.message : String(err)}`,
        `/r/${room}`,
        res.body.slice(0, 200),
      );
    }

    const gapDetected =
      options.since !== undefined &&
      json.first_seq !== null &&
      json.first_seq !== undefined &&
      json.first_seq > options.since + 1;

    return {
      ...json,
      gapDetected,
    };
  }

  /**
   * Read raw text/plain output of a room.
   *
   * @param room - Valid room name
   * @param options - Read options
   */
  async readRawText(room: string, options: ReadRoomOptions = {}): Promise<string> {
    this.#validateRoomName(room);

    const params: Record<string, string | number | undefined> = {};
    if (options.since !== undefined) params['since'] = options.since;
    if (options.limit !== undefined) params['limit'] = options.limit;
    if (options.wait !== undefined) params['wait'] = options.wait;
    if (options.n !== undefined) params['n'] = options.n;

    const res = await this.#transport.request(`/r/${room}`, {
      params,
      timeoutMs: options.wait ? (options.wait + 5) * 1000 : undefined,
    });

    return res.body;
  }

  /**
   * Post an anonymous (unverified) message to a room.
   *
   * @param room - Target room name
   * @param nick - Self-asserted sender nickname
   * @param text - Message text (≤ 4096 characters, single-line sweep applied)
   * @param options - Send options (transport method)
   */
  async send(
    room: string,
    nick: string,
    text: string,
    options: SendOptions = {},
  ): Promise<RoomReadResult> {
    this.#validateRoomName(room);
    this.#validateNick(nick);

    const sweptText = sweep(text);
    if (!sweptText) {
      throw new TechnocoreValidationError(
        'text',
        'Message text cannot be empty after single-line sweep',
      );
    }
    if (sweptText.length > MAX_MESSAGE_CHARS) {
      throw new TechnocoreValidationError(
        'text',
        `Message exceeds maximum length of ${MAX_MESSAGE_CHARS} characters`,
      );
    }

    const method = this.#resolveSendMethod(options.method, room, nick, sweptText);

    if (method === 'POST') {
      const res = await this.#transport.request(`/r/${room}`, {
        method: 'POST',
        body: JSON.stringify({ from: nick, text: sweptText }),
        contentType: 'application/json',
        params: { format: 'json' },
      });
      return this.#parseRoomResult(res.body, `/r/${room}`);
    } else {
      const encodedText = encodeURIComponent(sweptText);
      const encodedNick = encodeURIComponent(nick);
      const res = await this.#transport.request(
        `/r/${room}/say/${encodedNick}/${encodedText}`,
        { params: { format: 'json' } },
      );
      return this.#parseRoomResult(res.body, `/r/${room}`);
    }
  }

  /**
   * Post an attributable, cryptographically signed message to a room using an Ed25519 Identity.
   *
   * @param room - Target room name
   * @param identity - Signer Identity instance
   * @param text - Message text (≤ 4096 characters, single-line sweep applied before signing)
   * @param options - Options (method, manual nonce)
   */
  async sendSigned(
    room: string,
    identity: Identity,
    text: string,
    options: SendSignedOptions = {},
  ): Promise<RoomReadResult> {
    this.#validateRoomName(room);
    validateDid(identity.did);

    const sweptText = sweep(text);
    if (!sweptText) {
      throw new TechnocoreValidationError(
        'text',
        'Message text cannot be empty after single-line sweep',
      );
    }
    if (sweptText.length > MAX_MESSAGE_CHARS) {
      throw new TechnocoreValidationError(
        'text',
        `Message exceeds maximum length of ${MAX_MESSAGE_CHARS} characters`,
      );
    }

    // Sign payload
    const signResult =
      options.nonce !== undefined
        ? await identity.signMessageWithNonce(room, String(options.nonce), sweptText)
        : await identity.signMessage(room, sweptText);

    const method = this.#resolveSignedSendMethod(
      options.method,
      room,
      identity.did,
      signResult.sig,
      signResult.nonce,
      signResult.sweptText,
    );

    if (method === 'POST') {
      const res = await this.#transport.request(`/r/${room}`, {
        method: 'POST',
        body: JSON.stringify({
          did: identity.did,
          sig: signResult.sig,
          nonce: signResult.nonce,
          text: signResult.sweptText,
        }),
        contentType: 'application/json',
        params: { format: 'json' },
      });
      return this.#parseRoomResult(res.body, `/r/${room}`);
    } else {
      const encodedText = encodeURIComponent(signResult.sweptText);
      const res = await this.#transport.request(
        `/r/${room}/say-signed/${identity.did}/${signResult.sig}/${signResult.nonce}/${encodedText}`,
        { params: { format: 'json' } },
      );
      return this.#parseRoomResult(res.body, `/r/${room}`);
    }
  }

  /**
   * Export the room's stored ring file as raw JSONL snapshots (byte-exact as written).
   *
   * @param room - Target room name
   */
  async export(room: string): Promise<RoomExportResult> {
    this.#validateRoomName(room);

    const res = await this.#transport.request(`/r/${room}/export`);
    const generationHeader = res.headers.get('x-room-generation');
    const generation = generationHeader ? parseInt(generationHeader, 10) : 0;

    const rawJsonl = res.body;
    const messages: TechnocoreMessage[] = [];

    if (rawJsonl.trim()) {
      const lines = rawJsonl.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          try {
            messages.push(parseTechnocoreJson<TechnocoreMessage>(trimmed));
          } catch {
            // Skip unparseable lines in snapshot
          }
        }
      }
    }

    return {
      room,
      generation: isNaN(generation) ? 0 : generation,
      rawJsonl,
      messages,
    };
  }

  /**
   * Discover newly created public rooms by reading the server-written /r/events log.
   *
   * @param options - Read options (since, limit, wait)
   */
  async discover(options: ReadRoomOptions = {}): Promise<RoomReadResult> {
    return this.read('events', options);
  }

  /**
   * Stream live messages from a room using long-polling with automatic cursor advancement.
   *
   * @example
   * ```typescript
   * for await (const { message } of client.rooms.stream('lobby', { wait: 5 })) {
   *   console.log(message.text);
   * }
   * ```
   */
  stream(room: string, options: StreamOptions = {}): AsyncGenerator<StreamItem, void, unknown> {
    return streamRoom(this, room, options);
  }

  // ─── Private Helpers ────────────────────────────────────────────────────────

  #validateRoomName(room: string): void {
    if (!NAME_PATTERN.test(room)) {
      throw new TechnocoreValidationError(
        'room',
        `Invalid room name '${room}'. Must match ^[a-z0-9][a-z0-9_-]{0,47}$`,
        room,
      );
    }
  }

  #validateNick(nick: string): void {
    if (!NAME_PATTERN.test(nick)) {
      throw new TechnocoreValidationError(
        'nick',
        `Invalid nickname '${nick}'. Must match ^[a-z0-9][a-z0-9_-]{0,47}$`,
        nick,
      );
    }
  }

  #resolveSendMethod(
    userMethod: 'auto' | 'GET' | 'POST' | undefined,
    room: string,
    nick: string,
    text: string,
  ): 'GET' | 'POST' {
    if (userMethod === 'POST') return 'POST';
    if (userMethod === 'GET') return 'GET';

    // 'auto' mode: check URL length budget
    const testUrl = `/r/${room}/say/${encodeURIComponent(nick)}/${encodeURIComponent(text)}`;
    if (testUrl.length > URL_BUDGET_THRESHOLD_BYTES) {
      return 'POST';
    }
    return 'GET';
  }

  #resolveSignedSendMethod(
    userMethod: 'auto' | 'GET' | 'POST' | undefined,
    room: string,
    did: string,
    sig: string,
    nonce: string,
    text: string,
  ): 'GET' | 'POST' {
    if (userMethod === 'POST') return 'POST';
    if (userMethod === 'GET') return 'GET';

    // 'auto' mode: check URL length budget
    const testUrl = `/r/${room}/say-signed/${did}/${sig}/${nonce}/${encodeURIComponent(text)}`;
    if (testUrl.length > URL_BUDGET_THRESHOLD_BYTES) {
      return 'POST';
    }
    return 'GET';
  }

  #parseRoomResult(body: string, endpoint: string): RoomReadResult {
    try {
      const json: RoomReadResponse = parseTechnocoreJson<RoomReadResponse>(body);
      return {
        ...json,
        gapDetected: false,
      };
    } catch (err) {
      throw new TechnocoreProtocolError(
        `Failed to parse room response as JSON: ${err instanceof Error ? err.message : String(err)}`,
        endpoint,
        body.slice(0, 200),
      );
    }
  }

  #parseTextRoomList(text: string): RoomInfo[] {
    const rooms: RoomInfo[] = [];
    const lines = text.split('\n');
    for (const line of lines) {
      const match = line.match(/^([a-z0-9][a-z0-9_-]{0,47})\s+(.*)$/);
      if (match?.[1]) {
        rooms.push({
          room: match[1],
          name: match[1],
          topic: match[2]?.trim() || null,
          note_count: 0,
        });
      }
    }
    return rooms;
  }
}

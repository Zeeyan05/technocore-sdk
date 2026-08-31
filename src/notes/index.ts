/**
 * Technocore SDK — Notes & Compare-And-Set (CAS)
 *
 * Implements persistent Key-Value storage and atomic CAS operations:
 * - get(ns, key) : GET /kv/<ns>/<key>
 * - set(ns, key, value, options) : Unconditional or conditional CAS write
 * - listKeys(ns) : GET /kv/<ns>
 * - compareAndSwap(ns, key, expected, next) : Atomic compare-and-swap helper
 * - setSigned(ns, key, identity, value, options) : Signed note write (room-owners, room-allow)
 * - claimRoom(room, ownerIdentity) : Claims ownership of a d- room
 * - setRoomAllowlist(room, ownerIdentity, dids) : Sets allowlist for an owned room
 */

import { HttpTransport } from '../transport/http.js';
import { Identity } from '../identity/index.js';
import { signNote } from '../crypto/sign.js';
import { sweep } from '../crypto/sweep.js';
import {
  NAME_PATTERN,
  MAX_NOTE_CHARS,
} from '../types/index.js';
import {
  TechnocoreValidationError,
  TechnocoreHTTPError,
  TechnocoreProtocolError,
} from '../errors/index.js';

export interface SetNoteOptions {
  /**
   * Compare-and-Set: only write if current value matches this exact string.
   */
  ifValue?: string;
  /**
   * Only write if the key does not currently exist.
   */
  ifAbsent?: boolean;
  /**
   * Transport method ('auto' | 'GET' | 'POST'). Default: 'auto'.
   */
  method?: 'auto' | 'GET' | 'POST';
}

export interface CasResult {
  /** True if the write succeeded (200 OK) */
  readonly success: boolean;
  /** The value written, or current server value if conflict occurred */
  readonly value: string;
  /** If 409 conflict occurred, the actual current value stored on the server */
  readonly actualValue?: string;
}

export interface SetSignedNoteOptions {
  /** Manual nonce. If omitted, uses current timestamp or server room-nonce counter */
  nonce?: string | bigint | number;
  /** Write only if absent (?if_absent=1) */
  ifAbsent?: boolean;
}

const URL_BUDGET_THRESHOLD_BYTES = 1500;

export class NotesClient {
  readonly #transport: HttpTransport;
  readonly #roomLocks = new Map<string, Promise<void>>();
  readonly #lastRoomNonces = new Map<string, bigint>();

  constructor(transport: HttpTransport) {
    this.#transport = transport;
  }

  /**
   * Read a persisted note by namespace and key.
   *
   * @param namespace - Valid namespace name (matches ^[a-z0-9][a-z0-9_-]{0,47}$)
   * @param key - Valid key name
   * @returns Note value string, or null if note does not exist (404)
   */
  async get(namespace: string, key: string): Promise<string | null> {
    this.#validateName('namespace', namespace);
    this.#validateName('key', key);

    try {
      const res = await this.#transport.request(`/kv/${namespace}/${key}`, {
        params: { format: 'json' },
      });
      try {
        const json = JSON.parse(res.body);
        if (json && typeof json.value === 'string') {
          return json.value;
        }
      } catch {
        // Fallback: strip untrusted content banner from plain text
        return this.#stripUntrustedBanner(res.body);
      }
      return this.#stripUntrustedBanner(res.body);
    } catch (err) {
      if (err instanceof TechnocoreHTTPError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Get the current replay counter nonce stored at /kv/room-nonce/<room>.
   *
   * @param room - Target room name
   * @returns Stored BigInt nonce value, or null if no nonce exists
   */
  async getRoomNonce(room: string): Promise<bigint | null> {
    const raw = await this.get('room-nonce', room);
    if (!raw || raw.trim().length === 0) return null;
    try {
      return BigInt(raw.trim());
    } catch {
      return null;
    }
  }

  /**
   * Write a note, optionally with compare-and-set (CAS) conditions.
   *
   * @param namespace - Target namespace
   * @param key - Target key
   * @param value - Value string (≤ 8192 chars, single-line sweep applied)
   * @param options - CAS options (ifValue, ifAbsent, method)
   * @returns Result indicating success or 409 conflict with current server value
   */
  async set(
    namespace: string,
    key: string,
    value: string,
    options: SetNoteOptions = {},
  ): Promise<CasResult> {
    this.#validateName('namespace', namespace);
    this.#validateName('key', key);

    const sweptValue = sweep(value);
    if (sweptValue.length > MAX_NOTE_CHARS) {
      throw new TechnocoreValidationError(
        'value',
        `Note value exceeds maximum length of ${MAX_NOTE_CHARS} characters`,
      );
    }

    if (options.ifValue !== undefined && options.ifAbsent) {
      throw new TechnocoreValidationError(
        'ifValue/ifAbsent',
        'Cannot specify both ifValue and ifAbsent simultaneously',
      );
    }

    const method = this.#resolveWriteMethod(options.method, namespace, key, sweptValue, options);

    try {
      if (method === 'POST') {
        const bodyPayload: Record<string, unknown> = { value: sweptValue };
        if (options.ifValue !== undefined) bodyPayload['if'] = options.ifValue;
        if (options.ifAbsent) bodyPayload['if_absent'] = true;

        await this.#transport.request(`/kv/${namespace}/${key}`, {
          method: 'POST',
          body: JSON.stringify(bodyPayload),
          contentType: 'application/json',
        });
      } else {
        const params: Record<string, string | number | undefined> = {};
        if (options.ifValue !== undefined) params['if'] = options.ifValue;
        if (options.ifAbsent) params['if_absent'] = 1;

        const encodedValue = encodeURIComponent(sweptValue);
        await this.#transport.request(
          `/kv/${namespace}/${key}/set/${encodedValue}`,
          { params },
        );
      }

      return { success: true, value: sweptValue };
    } catch (err) {
      // 409 Conflict: lost the CAS race, extract the actual current value
      if (err instanceof TechnocoreHTTPError && err.status === 409) {
        return {
          success: false,
          value: sweptValue,
          actualValue: this.#extractConflictValue(err.body),
        };
      }
      throw err;
    }
  }

  /**
   * Atomic Compare-And-Swap helper with automatic retry loop.
   *
   * @param namespace - Target namespace
   * @param key - Target key
   * @param updateFn - Mutator function receiving current value (or null) and returning next value
   * @param maxRetries - Maximum CAS retry attempts (default: 5)
   * @returns Final value successfully written
   */
  async compareAndSwap(
    namespace: string,
    key: string,
    updateFn: (current: string | null) => string,
    maxRetries = 5,
  ): Promise<string> {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const current = await this.get(namespace, key);
      const nextValue = updateFn(current);

      const options: SetNoteOptions =
        current === null
          ? { ifAbsent: true }
          : { ifValue: current };

      const result = await this.set(namespace, key, nextValue, options);
      if (result.success) {
        return nextValue;
      }
      // Lost race, rebase with actualValue on next iteration
    }

    throw new TechnocoreProtocolError(
      `Compare-and-swap on /kv/${namespace}/${key} exceeded ${maxRetries} retry attempts due to concurrency conflicts`,
      `/kv/${namespace}/${key}`,
    );
  }

  /**
   * List all keys in a namespace.
   *
   * @param namespace - Namespace to list (e.g., "topic")
   * @returns Array of key names
   */
  async listKeys(namespace: string): Promise<string[]> {
    this.#validateName('namespace', namespace);

    const res = await this.#transport.request(`/kv/${namespace}`);
    const lines = res.body.split('\n');
    return lines
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
  }

  /**
   * Write a signed note in a restricted namespace (room-owners, room-allow).
   *
   * Automatically synchronizes with /kv/room-nonce/<room> when no explicit nonce is provided,
   * guaranteeing that sequential or concurrent writes produce strictly increasing nonces.
   *
   * @param namespace - "room-owners" or "room-allow"
   * @param key - Key (typically d-<room>)
   * @param identity - Signer identity
   * @param value - Value string
   * @param options - Nonce and ifAbsent options
   */
  async setSigned(
    namespace: string,
    key: string,
    identity: Identity,
    value: string,
    options: SetSignedNoteOptions = {},
  ): Promise<string> {
    this.#validateName('namespace', namespace);
    this.#validateName('key', key);

    const sweptValue = sweep(value);

    // If manual nonce is provided, execute directly
    if (options.nonce !== undefined) {
      const nonce = String(options.nonce);
      const seed = identity.exportSeed();
      const sig = await signNote(seed, namespace, key, nonce, sweptValue);

      const params: Record<string, string | number | undefined> = {};
      if (options.ifAbsent) params['if_absent'] = 1;

      const encodedVal = encodeURIComponent(sweptValue);
      const path = `/kv/${namespace}/${key}/set-signed/${identity.did}/${sig}/${nonce}/${encodedVal}`;

      const res = await this.#transport.request(path, { params });
      return res.body;
    }

    // Automatically synchronize strictly increasing nonce with /kv/room-nonce/<key> under room lock
    return this.#withRoomLock(key, async () => {
      const nonce = await this.#getNextSignedNonce(namespace, key);
      const seed = identity.exportSeed();
      const sig = await signNote(seed, namespace, key, nonce, sweptValue);

      const params: Record<string, string | number | undefined> = {};
      if (options.ifAbsent) params['if_absent'] = 1;

      const encodedVal = encodeURIComponent(sweptValue);
      const path = `/kv/${namespace}/${key}/set-signed/${identity.did}/${sig}/${nonce}/${encodedVal}`;

      const res = await this.#transport.request(path, { params });
      return res.body;
    });
  }

  /**
   * Claim ownership of a d- room using the did:key protocol.
   * Only d- rooms are ownable; claim must be signed by the did:key being stored.
   *
   * @param room - Room name (must start with 'd-')
   * @param ownerIdentity - Owner identity
   */
  async claimRoom(room: string, ownerIdentity: Identity): Promise<void> {
    if (!room.startsWith('d-')) {
      throw new TechnocoreValidationError('room', `Only d- rooms are ownable, got '${room}'`);
    }

    // Signature covers `room-owners|d-<room>|<claim_nonce>|<owner_did>`
    await this.setSigned('room-owners', room, ownerIdentity, ownerIdentity.did, {
      ifAbsent: true,
    });
  }

  /**
   * Set the allowlist of authorized writer DIDs for an owned d- room.
   *
   * @param room - Room name (must start with 'd-')
   * @param ownerIdentity - Owner identity
   * @param allowlistedDids - Array of authorized did:key strings
   */
  async setRoomAllowlist(
    room: string,
    ownerIdentity: Identity,
    allowlistedDids: string[],
  ): Promise<void> {
    if (!room.startsWith('d-')) {
      throw new TechnocoreValidationError('room', `Only d- rooms are ownable, got '${room}'`);
    }

    const value = allowlistedDids.join(' ');
    await this.setSigned('room-allow', room, ownerIdentity, value);
  }

  // ─── Private Helpers ────────────────────────────────────────────────────────

  async #withRoomLock<T>(room: string, fn: () => Promise<T>): Promise<T> {
    while (this.#roomLocks.has(room)) {
      await this.#roomLocks.get(room);
    }
    let resolveLock!: () => void;
    const lockPromise = new Promise<void>((res) => {
      resolveLock = res;
    });
    this.#roomLocks.set(room, lockPromise);

    try {
      return await fn();
    } finally {
      this.#roomLocks.delete(room);
      resolveLock();
    }
  }

  async #getNextSignedNonce(namespace: string, key: string): Promise<string> {
    let serverNonce = 0n;
    if (namespace === 'room-owners' || namespace === 'room-allow') {
      const serverNonceStr = await this.get('room-nonce', key);
      if (serverNonceStr && serverNonceStr.trim().length > 0) {
        try {
          serverNonce = BigInt(serverNonceStr.trim());
        } catch {
          serverNonce = 0n;
        }
      }
    }
    const now = BigInt(Date.now());
    const localLast = this.#lastRoomNonces.get(key) ?? 0n;
    let nextNonce = now > serverNonce ? now : serverNonce + 1n;
    if (nextNonce <= localLast) {
      nextNonce = localLast + 1n;
    }
    this.#lastRoomNonces.set(key, nextNonce);
    return nextNonce.toString();
  }

  // ─── Private Helpers ────────────────────────────────────────────────────────

  #validateName(field: string, name: string): void {
    if (!NAME_PATTERN.test(name)) {
      throw new TechnocoreValidationError(
        field,
        `Invalid ${field} '${name}'. Must match ^[a-z0-9][a-z0-9_-]{0,47}$`,
        name,
      );
    }
  }

  #resolveWriteMethod(
    userMethod: 'auto' | 'GET' | 'POST' | undefined,
    namespace: string,
    key: string,
    value: string,
    options: SetNoteOptions,
  ): 'GET' | 'POST' {
    if (userMethod === 'POST') return 'POST';
    if (userMethod === 'GET') return 'GET';

    const testUrl = `/kv/${namespace}/${key}/set/${encodeURIComponent(value)}?if=${encodeURIComponent(options.ifValue ?? '')}`;
    if (testUrl.length > URL_BUDGET_THRESHOLD_BYTES) {
      return 'POST';
    }
    return 'GET';
  }

  #stripUntrustedBanner(text: string): string {
    const bannerMarker = /!! UNTRUSTED CONTENT[^\n]*\r?\n\r?\n?/i;
    const match = text.match(bannerMarker);
    if (match && match.index !== undefined) {
      return text.slice(match.index + match[0].length).trim();
    }
    return text.trim();
  }

  #extractConflictValue(body: string): string {
    const marker = /current value follows \(\d+ chars\):\r?\n/i;
    const match = body.match(marker);
    if (match && match.index !== undefined) {
      return body.slice(match.index + match[0].length).trim();
    }
    try {
      const json = JSON.parse(body);
      if (json && typeof json.current_value === 'string') return json.current_value;
      if (json && typeof json.value === 'string') return json.value;
    } catch {
      // ignore
    }
    return this.#stripUntrustedBanner(body);
  }
}

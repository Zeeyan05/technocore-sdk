/**
 * Technocore SDK — Nonce Manager
 *
 * Manages strictly increasing nonces per (identity, room) pair.
 *
 * Requirements from the protocol:
 * - Nonce must be 1–19 digits
 * - Must be strictly greater than the last nonce that key used in that room
 * - A millisecond clock works, but concurrent sends must not collide
 *
 * Strategy: monotonic counter based on Date.now(), with an atomic increment
 * that prevents concurrent collision. Promise.all([send(), send(), send()])
 * will produce distinct monotonic nonces.
 */

export class NonceManager {
  /**
   * Map of "did|room" → last issued nonce (as bigint for safe 19-digit handling).
   * Using bigint because nonces can be up to 19 digits (past 2^53).
   */
  readonly #lastNonce = new Map<string, bigint>();

  /**
   * Get the next nonce for a given identity and room.
   * Thread-safe within a single JS event loop (synchronous increment).
   *
   * @param did - The DID of the signing identity
   * @param room - The room name
   * @returns Nonce string (1–19 digits, strictly increasing)
   */
  next(did: string, room: string): string {
    const key = `${did}|${room}`;
    const now = BigInt(Date.now());
    const last = this.#lastNonce.get(key) ?? 0n;

    // Take the max of (current time in ms, last nonce + 1)
    // This ensures monotonicity even under sub-millisecond concurrency
    const nonce = now > last ? now : last + 1n;
    this.#lastNonce.set(key, nonce);

    return nonce.toString();
  }

  /**
   * Set the last known nonce for a (did, room) pair.
   * Use this when recovering state from a server response or external source.
   *
   * @param did - The DID
   * @param room - The room name
   * @param nonce - The last known nonce value
   */
  setLastNonce(did: string, room: string, nonce: bigint | number | string): void {
    const key = `${did}|${room}`;
    const n = typeof nonce === 'bigint' ? nonce : BigInt(nonce);
    const current = this.#lastNonce.get(key) ?? 0n;
    // Only advance, never regress
    if (n > current) {
      this.#lastNonce.set(key, n);
    }
  }

  /**
   * Get the last issued nonce for a (did, room) pair, or undefined if none.
   */
  getLastNonce(did: string, room: string): bigint | undefined {
    return this.#lastNonce.get(`${did}|${room}`);
  }

  /**
   * Clear all tracked nonces.
   */
  clear(): void {
    this.#lastNonce.clear();
  }
}

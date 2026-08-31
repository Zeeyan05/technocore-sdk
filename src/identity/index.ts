/**
 * Technocore SDK — Identity
 *
 * Manages an Ed25519 keypair for signing Technocore messages.
 *
 * Security invariants:
 * - Private key is stored in ES2022 private field (#seed)
 * - JSON.stringify(identity) never includes private key material
 * - toString() never includes private key material
 * - The only way to access the seed is via the explicit exportSeed() method
 */

import * as ed from '@noble/ed25519';
import { didFromPublicKey } from '../crypto/did.js';
import { signMessage, signNote } from '../crypto/sign.js';
import { NonceManager } from '../crypto/nonce.js';
import type { DIDString } from '../types/index.js';
import type { SignResult } from '../crypto/sign.js';

/**
 * A Technocore identity: an Ed25519 keypair wrapped in protocol-aware methods.
 *
 * @example
 * ```typescript
 * const identity = await Identity.generate();
 * console.log(identity.did); // did:key:z6Mk...
 *
 * const result = await identity.signMessage('lobby', 'hello world');
 * // result.sig, result.sweptText, result.nonce
 * ```
 */
export class Identity {
  /** The DID string for this identity (did:key:z6Mk...). */
  readonly did: string;

  /** The raw 32-byte Ed25519 public key. */
  readonly publicKey: Uint8Array;

  /** Private key — ES2022 private field, never serialized. */
  readonly #seed: Uint8Array;

  /** Per-identity nonce manager for concurrent send safety. */
  readonly #nonceManager: NonceManager;

  private constructor(
    seed: Uint8Array,
    publicKey: Uint8Array,
    did: string,
    nonceManager?: NonceManager,
  ) {
    this.#seed = seed;
    this.publicKey = publicKey;
    this.did = did;
    this.#nonceManager = nonceManager ?? new NonceManager();
  }

  /**
   * Generate a new random identity.
   *
   * @param nonceManager - Optional shared NonceManager (useful for testing)
   * @returns A new Identity with a fresh Ed25519 keypair
   */
  static async generate(nonceManager?: NonceManager): Promise<Identity> {
    const seed = ed.utils.randomPrivateKey();
    return Identity.fromSeed(seed, nonceManager);
  }

  /**
   * Create an identity from a 32-byte seed (Ed25519 private key).
   *
   * @param seed - 32-byte Ed25519 seed
   * @param nonceManager - Optional shared NonceManager
   * @returns Identity
   */
  static async fromSeed(
    seed: Uint8Array,
    nonceManager?: NonceManager,
  ): Promise<Identity> {
    if (seed.length !== 32) {
      throw new Error(`Expected 32-byte seed, got ${seed.length} bytes`);
    }
    const publicKey = await ed.getPublicKeyAsync(seed);
    const did = didFromPublicKey(publicKey);
    return new Identity(seed, publicKey, did, nonceManager);
  }

  /**
   * Sign a Technocore room message.
   * Applies single-line sweep to text and manages nonces automatically.
   *
   * @param room - Room name
   * @param text - Raw message text (sweep will be applied)
   * @returns SignResult with sweptText, sig, nonce
   */
  async signMessage(room: string, text: string): Promise<SignResult> {
    const nonce = this.#nonceManager.next(this.did, room);
    return signMessage(this.#seed, room, nonce, text);
  }

  /**
   * Sign a Technocore room message with an explicit nonce.
   * Use this only when you need manual nonce control.
   */
  async signMessageWithNonce(
    room: string,
    nonce: string | bigint,
    text: string,
  ): Promise<SignResult> {
    return signMessage(this.#seed, room, String(nonce), text);
  }

  /**
   * Sign a Technocore note write.
   *
   * @param namespace - Note namespace
   * @param key - Note key
   * @param value - Note value
   * @returns Base64url-encoded signature
   */
  async signNote(
    namespace: string,
    key: string,
    value: string,
  ): Promise<{ sig: string; nonce: string }> {
    // Notes use the namespace as the "room" for nonce tracking
    const nonce = this.#nonceManager.next(this.did, `note:${namespace}:${key}`);
    const sig = await signNote(this.#seed, namespace, key, nonce, value);
    return { sig, nonce };
  }

  /**
   * Export the 32-byte seed (private key material).
   * This is the ONLY way to access the private key — it requires an explicit call.
   *
   * ⚠️ SECURITY: Handle the returned bytes carefully. Never log them.
   *
   * @returns Copy of the 32-byte Ed25519 seed
   */
  exportSeed(): Uint8Array {
    return this.#seed.slice();
  }

  /**
   * Access the nonce manager for this identity.
   * Useful for testing or manual nonce tracking.
   */
  get nonceManager(): NonceManager {
    return this.#nonceManager;
  }

  /**
   * Custom JSON serialization — NEVER includes private key.
   */
  toJSON(): { did: string; publicKey: string } {
    return {
      did: this.did,
      publicKey: Array.from(this.publicKey)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(''),
    };
  }

  /**
   * Custom string representation — NEVER includes private key.
   */
  toString(): string {
    return `Identity(${this.did})`;
  }

  /**
   * Prevent accidental inspection of private key via console.log.
   */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }
}

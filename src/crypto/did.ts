/**
 * Technocore SDK — DID Operations
 *
 * did:key with Ed25519 only.
 * Format: did:key:z6Mk[base58btc-encoded-multicodec-pubkey]
 *
 * Multicodec prefix for ed25519-pub: 0xed 0x01
 * Multibase: base58btc with 'z' prefix
 *
 * The full DID is exactly 56 characters.
 */

import { base58btcEncode, base58btcDecode } from './encode.js';
import { TechnocoreDIDError } from '../errors/index.js';
import { DID_PATTERN, DID_LENGTH } from '../types/index.js';

/** Multicodec prefix for ed25519-pub: [0xed, 0x01] */
const ED25519_MULTICODEC_PREFIX = new Uint8Array([0xed, 0x01]);

/** The did:key prefix before the multibase-encoded key. */
const DID_KEY_PREFIX = 'did:key:z';

/**
 * Generate a DID string from a raw 32-byte Ed25519 public key.
 *
 * @param publicKey - 32-byte Ed25519 public key
 * @returns DID string (did:key:z6Mk...)
 * @throws TechnocoreDIDError if publicKey is not 32 bytes
 */
export function didFromPublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) {
    throw new TechnocoreDIDError(
      `Expected 32-byte Ed25519 public key, got ${publicKey.length} bytes`,
    );
  }

  // Prepend multicodec prefix [0xed, 0x01] to the 32-byte public key
  const multicodecKey = new Uint8Array(34);
  multicodecKey.set(ED25519_MULTICODEC_PREFIX);
  multicodecKey.set(publicKey, 2);

  // Encode as base58btc (without the 'z' prefix — we add it as part of did:key:z)
  // @scure/base base58btc.encode returns string without multibase prefix
  const encoded = base58btcEncode(multicodecKey);

  return `did:key:z${encoded}`;
}

/**
 * Extract the raw 32-byte Ed25519 public key from a DID string.
 *
 * @param did - A valid Technocore DID string
 * @returns 32-byte public key
 * @throws TechnocoreDIDError if DID is malformed
 */
export function publicKeyFromDid(did: string): Uint8Array {
  validateDid(did);

  // Strip 'did:key:z' prefix to get the base58btc-encoded multicodec key
  const encoded = did.slice(DID_KEY_PREFIX.length);
  const decoded = base58btcDecode(encoded);

  // Verify multicodec prefix
  if (
    decoded.length !== 34 ||
    decoded[0] !== 0xed ||
    decoded[1] !== 0x01
  ) {
    throw new TechnocoreDIDError(
      `DID does not contain a valid Ed25519 multicodec key (expected 0xed01 prefix, 34 bytes)`,
      did,
    );
  }

  return decoded.slice(2);
}

/**
 * Validate a DID string format.
 *
 * @param did - String to validate
 * @throws TechnocoreDIDError if invalid
 */
export function validateDid(did: string): void {
  if (typeof did !== 'string') {
    throw new TechnocoreDIDError('DID must be a string');
  }
  if (did.length !== DID_LENGTH) {
    throw new TechnocoreDIDError(
      `DID must be exactly ${DID_LENGTH} characters, got ${did.length}`,
      did,
    );
  }
  if (!DID_PATTERN.test(did)) {
    throw new TechnocoreDIDError(
      'DID must match did:key:z6Mk[base58btc]{44}',
      did,
    );
  }
}

/**
 * Check if a string is a valid Technocore DID (non-throwing).
 */
export function isValidDid(did: string): boolean {
  return typeof did === 'string' && did.length === DID_LENGTH && DID_PATTERN.test(did);
}

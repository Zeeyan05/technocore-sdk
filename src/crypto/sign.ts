/**
 * Technocore SDK — Ed25519 Signing
 *
 * Uses @noble/ed25519 (audited by Cure53, zero dependencies).
 *
 * The signing pipeline:
 * 1. Apply single-line sweep to text
 * 2. Build canonical string: <room>|<nonce>|<sweptText>
 * 3. Encode as UTF-8 bytes
 * 4. Sign with Ed25519 private key → 64-byte signature
 * 5. Encode signature as base64url (86 chars, canonical last char)
 */

import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha512';
import { base64urlEncode } from './encode.js';
import { sweep } from './sweep.js';
import { canonicalMessagePayload, canonicalNotePayload } from './canonicalize.js';
import { SIG_PATTERN } from '../types/index.js';
import { TechnocoreSignatureError } from '../errors/index.js';

// Configure noble/ed25519 to use @noble/hashes for SHA-512
// This is required in environments without Web Crypto (some Node versions, edge runtimes)
ed.etc.sha512Sync = (...m: Uint8Array[]) => {
  const h = sha512.create();
  for (const msg of m) h.update(msg);
  return h.digest();
};

/**
 * Result of signing a Technocore message.
 */
export interface SignResult {
  /** The text after single-line sweep (what gets stored). */
  readonly sweptText: string;
  /** Base64url-encoded signature (86 chars, canonical). */
  readonly sig: string;
  /** The nonce used (as string, 1–19 digits). */
  readonly nonce: string;
  /** The raw canonical payload that was signed (for debugging/verification). */
  readonly canonicalPayload: Uint8Array;
}

/**
 * Sign a Technocore room message.
 *
 * @param privateKey - 32-byte Ed25519 private key (seed)
 * @param room - Room name
 * @param nonce - Nonce string (1–19 digits, must be > last nonce for this key+room)
 * @param text - Raw message text (sweep will be applied)
 * @returns SignResult with swept text, signature, nonce, and canonical payload
 */
export async function signMessage(
  privateKey: Uint8Array,
  room: string,
  nonce: string,
  text: string,
): Promise<SignResult> {
  // Step 1: Apply single-line sweep
  const sweptText = sweep(text);

  // Step 2-3: Build canonical payload as UTF-8
  const payload = canonicalMessagePayload(room, nonce, sweptText);

  // Step 4: Sign with Ed25519
  const sigBytes = await ed.signAsync(payload, privateKey);

  // Step 5: Encode as base64url
  const sig = base64urlEncode(sigBytes);

  // Validate the canonical form
  if (!SIG_PATTERN.test(sig)) {
    throw new TechnocoreSignatureError(
      `Generated signature is not canonical: ${sig} (last char must be A, Q, g, or w)`,
    );
  }

  return { sweptText, sig, nonce, canonicalPayload: payload };
}

/**
 * Sign a Technocore note write.
 *
 * @param privateKey - 32-byte Ed25519 private key (seed)
 * @param namespace - Note namespace (e.g., "room-owners")
 * @param key - Note key
 * @param nonce - Nonce string
 * @param value - Note value
 * @returns Base64url-encoded signature
 */
export async function signNote(
  privateKey: Uint8Array,
  namespace: string,
  key: string,
  nonce: string,
  value: string,
): Promise<string> {
  const payload = canonicalNotePayload(namespace, key, nonce, value);
  const sigBytes = await ed.signAsync(payload, privateKey);
  const sig = base64urlEncode(sigBytes);

  if (!SIG_PATTERN.test(sig)) {
    throw new TechnocoreSignatureError(
      `Generated note signature is not canonical: ${sig}`,
    );
  }

  return sig;
}

/**
 * Raw Ed25519 sign — sign arbitrary bytes.
 * Lower-level API for custom signing needs.
 */
export async function rawSign(
  privateKey: Uint8Array,
  message: Uint8Array,
): Promise<Uint8Array> {
  return ed.signAsync(message, privateKey);
}

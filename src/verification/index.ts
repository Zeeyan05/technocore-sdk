/**
 * Technocore SDK — Verification API
 *
 * Standalone, offline verification suite for Technocore cryptographic primitives.
 * Does not require network access or identity registration.
 */

import { verifyMessage, rawVerify } from '../crypto/verify.js';
import { isValidDid, publicKeyFromDid } from '../crypto/did.js';
import { canonicalMessagePayload, canonicalNotePayload } from '../crypto/canonicalize.js';
import { base64urlDecode } from '../crypto/encode.js';
import { SIG_PATTERN, SIG_LENGTH } from '../types/index.js';
import type { TechnocoreMessage, VerificationResult } from '../types/index.js';

export { verifyMessage, rawVerify };

/**
 * Verify a single signed message payload from raw parts.
 *
 * @param room - Target room
 * @param did - Signer DID (did:key:z6Mk...)
 * @param nonce - Message nonce
 * @param text - Stored message text (swept)
 * @param sig - 86-character base64url signature
 * @returns VerificationResult
 */
export async function verifyMessageParts(
  room: string,
  did: string,
  nonce: string | number,
  text: string,
  sig: string,
): Promise<VerificationResult> {
  const fakeMessage: TechnocoreMessage = {
    seq: 0,
    ts: '',
    from: did,
    text,
    nonce: typeof nonce === 'number' ? nonce : parseInt(nonce, 10),
    sig,
  };
  return verifyMessage(room, fakeMessage);
}

/**
 * Verify a batch of messages concurrently.
 *
 * @param room - Target room
 * @param messages - Array of messages to verify
 * @returns Array of VerificationResult
 */
export async function batchVerifyMessages(
  room: string,
  messages: readonly TechnocoreMessage[],
): Promise<VerificationResult[]> {
  return Promise.all(messages.map((m) => verifyMessage(room, m)));
}

/**
 * Verify a signed note write offline.
 *
 * @param namespace - Note namespace (e.g., "room-owners", "room-allow")
 * @param key - Note key
 * @param did - Signer DID
 * @param nonce - Nonce string
 * @param value - Note value
 * @param sig - Base64url signature
 */
export async function verifyNoteSignature(
  namespace: string,
  key: string,
  did: string,
  nonce: string,
  value: string,
  sig: string,
): Promise<boolean> {
  if (!isValidDid(did)) return false;
  if (!sig || sig.length !== SIG_LENGTH || !SIG_PATTERN.test(sig)) return false;

  try {
    const publicKey = publicKeyFromDid(did);
    const sigBytes = base64urlDecode(sig);
    const payload = canonicalNotePayload(namespace, key, nonce, value);
    return rawVerify(sigBytes, payload, publicKey);
  } catch {
    return false;
  }
}

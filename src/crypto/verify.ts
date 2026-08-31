/**
 * Technocore SDK — Ed25519 Verification
 *
 * Verifies signed Technocore messages offline — no network access required
 * when the message contains enough information (room, nonce, text, sig, DID).
 *
 * Distinguishes:
 * - syntactically valid DID
 * - valid signature format
 * - cryptographically valid signature
 * These are different concepts. Never say "verified" when only the DID format is valid.
 */

import * as ed from '@noble/ed25519';
import { base64urlDecode } from './encode.js';
import { publicKeyFromDid, isValidDid } from './did.js';
import { canonicalMessagePayload } from './canonicalize.js';
import { SIG_PATTERN, SIG_LENGTH } from '../types/index.js';
import type { TechnocoreMessage, VerificationResult } from '../types/index.js';

/**
 * Verify a signed Technocore message.
 *
 * @param room - The room the message belongs to
 * @param message - The message object (must have `from`, `nonce`, `sig`, `text`)
 * @returns Structured VerificationResult — never throws for invalid messages
 */
export async function verifyMessage(
  room: string,
  message: TechnocoreMessage,
): Promise<VerificationResult> {
  const did = message.from;

  // Check 1: DID format
  const didFormatValid = isValidDid(did);
  if (!didFormatValid) {
    return {
      valid: false,
      didFormatValid: false,
      signatureFormatValid: false,
      signatureValid: false,
      did,
      error: `Invalid DID format: ${did}`,
    };
  }

  // Check 2: Signature presence and format
  const sig = message.sig;
  if (sig === undefined) {
    return {
      valid: false,
      didFormatValid: true,
      signatureFormatValid: false,
      signatureValid: false,
      did,
      error: 'Message has no signature field (written before sig recording was added — not re-verifiable)',
    };
  }

  const signatureFormatValid =
    typeof sig === 'string' && sig.length === SIG_LENGTH && SIG_PATTERN.test(sig);

  if (!signatureFormatValid) {
    return {
      valid: false,
      didFormatValid: true,
      signatureFormatValid: false,
      signatureValid: false,
      did,
      error: `Invalid signature format: expected 86 base64url chars ending in A/Q/g/w`,
    };
  }

  // Check 3: Nonce presence
  if (message.nonce === undefined || message.nonce === null) {
    return {
      valid: false,
      didFormatValid: true,
      signatureFormatValid: true,
      signatureValid: false,
      did,
      error: 'Message has a signature but no nonce',
    };
  }

  // Check 4: Cryptographic verification
  try {
    const publicKey = publicKeyFromDid(did);
    const sigBytes = base64urlDecode(sig);

    if (sigBytes.length !== 64) {
      return {
        valid: false,
        didFormatValid: true,
        signatureFormatValid: true,
        signatureValid: false,
        did,
        error: `Signature decoded to ${sigBytes.length} bytes, expected 64`,
      };
    }

    // Rebuild canonical payload: <room>|<nonce>|<text>
    // The stored text should already be swept — use it directly
    const payload = canonicalMessagePayload(room, String(message.nonce), message.text);

    const signatureValid = await ed.verifyAsync(sigBytes, payload, publicKey);

    return {
      valid: signatureValid,
      didFormatValid: true,
      signatureFormatValid: true,
      signatureValid,
      did,
      error: signatureValid ? undefined : 'Ed25519 signature verification failed',
    };
  } catch (err) {
    return {
      valid: false,
      didFormatValid: true,
      signatureFormatValid: true,
      signatureValid: false,
      did,
      error: `Verification error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Raw Ed25519 verify — verify arbitrary bytes against a signature and public key.
 * Lower-level API.
 */
export async function rawVerify(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): Promise<boolean> {
  return ed.verifyAsync(signature, message, publicKey);
}

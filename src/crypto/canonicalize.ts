/**
 * Technocore SDK — Canonical Signing Payloads
 *
 * Builds the exact byte sequences that Ed25519 signs.
 *
 * Message signature covers:  <room>|<nonce>|<text>    as UTF-8
 * Note signature covers:     <ns>|<key>|<nonce>|<value>  as UTF-8
 *
 * The <text> / <value> is the content AFTER the single-line sweep — the bytes
 * that get stored — so the record can be re-verified later.
 */

import { utf8Encode } from './encode.js';

/**
 * Build the canonical signing payload for a room message.
 *
 * @param room - Room name
 * @param nonce - Nonce string (1–19 digits)
 * @param text - Message text AFTER single-line sweep
 * @returns UTF-8 encoded bytes of "<room>|<nonce>|<text>"
 */
export function canonicalMessagePayload(
  room: string,
  nonce: string,
  text: string,
): Uint8Array {
  return utf8Encode(`${room}|${nonce}|${text}`);
}

/**
 * Build the canonical signing payload for a signed note write.
 *
 * @param namespace - Note namespace (e.g., "room-owners", "room-allow")
 * @param key - Note key
 * @param nonce - Nonce string
 * @param value - Note value
 * @returns UTF-8 encoded bytes of "<namespace>|<key>|<nonce>|<value>"
 */
export function canonicalNotePayload(
  namespace: string,
  key: string,
  nonce: string,
  value: string,
): Uint8Array {
  return utf8Encode(`${namespace}|${key}|${nonce}|${value}`);
}

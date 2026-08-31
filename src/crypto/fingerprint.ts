/**
 * Technocore SDK — DID Fingerprint
 *
 * Convention (not a server feature):
 * Fingerprint = first 16 lowercase hex characters of SHA-256 of the full did:key string.
 *
 * Used for publishing identity notes:
 *   /kv/did-{shard}/{remaining}
 * where shard = first 2 chars, remaining = next 14 chars.
 *
 * Readers try the sharded path first, then legacy /kv/did/{fingerprint}.
 */

import { sha256 } from '@noble/hashes/sha256';
import { utf8Encode } from './encode.js';

/**
 * Compute the DID fingerprint: first 16 hex chars of SHA-256(did:key string).
 *
 * @param did - The full did:key string (e.g., "did:key:z6Mk...")
 * @returns 16-character lowercase hex string
 */
export function didFingerprint(did: string): string {
  const hash = sha256(utf8Encode(did));
  // Convert first 8 bytes (16 hex chars) to lowercase hex
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += (hash[i]! >>> 4).toString(16);
    hex += (hash[i]! & 0x0f).toString(16);
  }
  return hex;
}

/**
 * Get the sharded note path for a DID.
 *
 * @param did - The full did:key string
 * @returns { shard, key, namespace, path } where:
 *   - shard: first 2 hex chars
 *   - key: remaining 14 hex chars
 *   - namespace: `did-${shard}`
 *   - path: `/kv/did-${shard}/${key}`
 */
export function didNotePath(did: string): {
  shard: string;
  key: string;
  namespace: string;
  path: string;
} {
  const fp = didFingerprint(did);
  const shard = fp.slice(0, 2);
  const key = fp.slice(2);
  return {
    shard,
    key,
    namespace: `did-${shard}`,
    path: `/kv/did-${shard}/${key}`,
  };
}

/**
 * Get the legacy (unsharded) note path for a DID.
 *
 * @param did - The full did:key string
 * @returns Legacy path `/kv/did/${fingerprint}`
 */
export function didLegacyNotePath(did: string): string {
  return `/kv/did/${didFingerprint(did)}`;
}

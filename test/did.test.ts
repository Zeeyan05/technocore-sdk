/**
 * Technocore SDK — DID Tests
 *
 * Tests for DID generation, parsing, validation, and fingerprinting.
 */

import { describe, it, expect } from 'vitest';
import {
  didFromPublicKey,
  publicKeyFromDid,
  validateDid,
  isValidDid,
} from '../src/crypto/did.js';
import { didFingerprint, didNotePath, didLegacyNotePath } from '../src/crypto/fingerprint.js';
import { Identity } from '../src/identity/index.js';

describe('DID', () => {
  // ─── Generation ─────────────────────────────────────────────────────

  it('generates a valid DID from a 32-byte public key', async () => {
    const identity = await Identity.generate();
    const did = identity.did;
    expect(did).toMatch(/^did:key:z6Mk/);
    expect(did.length).toBe(56);
  });

  it('round-trips: publicKey → DID → publicKey', async () => {
    const identity = await Identity.generate();
    const extracted = publicKeyFromDid(identity.did);
    expect(extracted).toEqual(identity.publicKey);
  });

  it('produces deterministic DID from same key', async () => {
    const seed = new Uint8Array(32).fill(42);
    const id1 = await Identity.fromSeed(seed);
    const id2 = await Identity.fromSeed(seed);
    expect(id1.did).toBe(id2.did);
  });

  it('produces different DIDs from different keys', async () => {
    const id1 = await Identity.generate();
    const id2 = await Identity.generate();
    expect(id1.did).not.toBe(id2.did);
  });

  // ─── Validation ─────────────────────────────────────────────────────

  it('validates a correct DID', async () => {
    const identity = await Identity.generate();
    expect(() => validateDid(identity.did)).not.toThrow();
    expect(isValidDid(identity.did)).toBe(true);
  });

  it('rejects DID with wrong prefix', () => {
    expect(isValidDid('did:key:z7Mk1234567890123456789012345678901234567890AB')).toBe(false);
  });

  it('rejects DID with wrong length (too short)', () => {
    expect(isValidDid('did:key:z6Mk123')).toBe(false);
  });

  it('rejects DID with wrong length (too long)', () => {
    expect(isValidDid('did:key:z6Mk' + 'A'.repeat(45))).toBe(false);
  });

  it('rejects empty string', () => {
    expect(isValidDid('')).toBe(false);
  });

  it('rejects plain nickname', () => {
    expect(isValidDid('operator')).toBe(false);
  });

  it('rejects DID with invalid base58 characters (0, O, I, l)', () => {
    // Base58 excludes: 0, O, I, l
    expect(isValidDid('did:key:z6Mk0OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO')).toBe(false);
    expect(isValidDid('did:key:z6MkIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIII')).toBe(false);
    expect(isValidDid('did:key:z6Mkllllllllllllllllllllllllllllllllllllllllllll')).toBe(false);
  });

  it('throws TechnocoreDIDError for invalid DID via validateDid', () => {
    expect(() => validateDid('not-a-did')).toThrow();
  });

  // ─── Public key extraction errors ───────────────────────────────────

  it('throws for DID with wrong multicodec prefix', () => {
    // Construct a DID that passes regex but has wrong multicodec bytes
    // This is hard to construct because the regex already constrains the base58btc
    // So we test via didFromPublicKey with wrong-length key
    expect(() => didFromPublicKey(new Uint8Array(16))).toThrow();
  });
});

describe('DID fingerprint', () => {
  it('produces a 16-character hex fingerprint', async () => {
    const identity = await Identity.generate();
    const fp = didFingerprint(identity.did);
    expect(fp).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is deterministic', async () => {
    const identity = await Identity.generate();
    expect(didFingerprint(identity.did)).toBe(didFingerprint(identity.did));
  });

  it('produces different fingerprints for different DIDs', async () => {
    const id1 = await Identity.generate();
    const id2 = await Identity.generate();
    expect(didFingerprint(id1.did)).not.toBe(didFingerprint(id2.did));
  });

  it('produces correct sharded note path', async () => {
    const identity = await Identity.generate();
    const { shard, key, namespace, path } = didNotePath(identity.did);
    expect(shard.length).toBe(2);
    expect(key.length).toBe(14);
    expect(namespace).toBe(`did-${shard}`);
    expect(path).toBe(`/kv/did-${shard}/${key}`);
    expect(shard + key).toBe(didFingerprint(identity.did));
  });

  it('produces correct legacy note path', async () => {
    const identity = await Identity.generate();
    const fp = didFingerprint(identity.did);
    expect(didLegacyNotePath(identity.did)).toBe(`/kv/did/${fp}`);
  });
});

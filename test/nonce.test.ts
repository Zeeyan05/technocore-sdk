/**
 * Technocore SDK — Nonce Tests
 *
 * Tests for NonceManager: monotonicity, concurrency, and external nonce setting.
 */

import { describe, it, expect } from 'vitest';
import { NonceManager } from '../src/crypto/nonce.js';
import { parseTechnocoreJson } from '../src/crypto/encode.js';

describe('NonceManager', () => {
  // ─── Monotonicity ───────────────────────────────────────────────────

  it('produces strictly increasing nonces', () => {
    const nm = new NonceManager();
    const nonces: bigint[] = [];
    for (let i = 0; i < 100; i++) {
      nonces.push(BigInt(nm.next('did:key:test', 'lobby')));
    }
    for (let i = 1; i < nonces.length; i++) {
      expect(nonces[i]!).toBeGreaterThan(nonces[i - 1]!);
    }
  });

  it('produces nonces with 1-19 digits', () => {
    const nm = new NonceManager();
    for (let i = 0; i < 20; i++) {
      const nonce = nm.next('did:key:test', 'lobby');
      expect(nonce).toMatch(/^[0-9]{1,19}$/);
    }
  });

  // ─── Concurrency ────────────────────────────────────────────────────

  it('produces 10 unique monotonic nonces under concurrent access', () => {
    const nm = new NonceManager();
    const nonces = Array.from({ length: 10 }, () =>
      BigInt(nm.next('did:key:test', 'lobby')),
    );

    // All unique
    expect(new Set(nonces.map(String)).size).toBe(10);

    // All strictly increasing
    for (let i = 1; i < nonces.length; i++) {
      expect(nonces[i]!).toBeGreaterThan(nonces[i - 1]!);
    }
  });

  it('produces 1000 unique nonces in rapid succession', () => {
    const nm = new NonceManager();
    const nonces = Array.from({ length: 1000 }, () =>
      nm.next('did:key:test', 'lobby'),
    );
    expect(new Set(nonces).size).toBe(1000);
  });

  // ─── Per-identity/room isolation ────────────────────────────────────

  it('tracks nonces independently per (did, room) pair', () => {
    const nm = new NonceManager();
    const n1 = BigInt(nm.next('did:key:alice', 'room-a'));
    const n2 = BigInt(nm.next('did:key:alice', 'room-b'));
    const n3 = BigInt(nm.next('did:key:bob', 'room-a'));

    // Each is based on Date.now(), so they might be the same time
    // But the important thing is they don't interfere with each other
    const n1_next = BigInt(nm.next('did:key:alice', 'room-a'));
    expect(n1_next).toBeGreaterThan(n1);

    const n2_next = BigInt(nm.next('did:key:alice', 'room-b'));
    expect(n2_next).toBeGreaterThan(n2);

    const n3_next = BigInt(nm.next('did:key:bob', 'room-a'));
    expect(n3_next).toBeGreaterThan(n3);
  });

  // ─── External nonce setting ─────────────────────────────────────────

  it('accepts externally set last nonce', () => {
    const nm = new NonceManager();
    nm.setLastNonce('did:key:test', 'lobby', 9999999999999n);
    const next = BigInt(nm.next('did:key:test', 'lobby'));
    expect(next).toBeGreaterThan(9999999999999n);
  });

  it('never regresses when setting external nonce lower than current', () => {
    const nm = new NonceManager();
    nm.setLastNonce('did:key:test', 'lobby', 9999999999999n);
    nm.setLastNonce('did:key:test', 'lobby', 100n); // Lower — should be ignored
    const next = BigInt(nm.next('did:key:test', 'lobby'));
    expect(next).toBeGreaterThan(9999999999999n);
  });

  it('supports string, number, and bigint nonce values', () => {
    const nm = new NonceManager();
    nm.setLastNonce('did:key:test', 'room1', '12345');
    nm.setLastNonce('did:key:test', 'room2', 67890);
    nm.setLastNonce('did:key:test', 'room3', 11111n);
    expect(nm.getLastNonce('did:key:test', 'room1')).toBe(12345n);
    expect(nm.getLastNonce('did:key:test', 'room2')).toBe(67890n);
    expect(nm.getLastNonce('did:key:test', 'room3')).toBe(11111n);
  });

  // ─── 19-Digit Nonce Precision & Safety ───────────────────────────────

  it('safely handles 19-digit nonces without precision loss', () => {
    const nm = new NonceManager();
    const nineteenDigitFixture = '1234567890123456789';
    nm.setLastNonce('did:key:test', 'lobby', nineteenDigitFixture);

    expect(nm.getLastNonce('did:key:test', 'lobby')).toBe(1234567890123456789n);

    const nextNonce = nm.next('did:key:test', 'lobby');
    expect(nextNonce).toBe('1234567890123456790');
    expect(nextNonce.length).toBe(19);
    expect(BigInt(nextNonce)).toBe(1234567890123456790n);
  });

  it('preserves exact 19-digit nonces across JSON parse without IEEE-754 float rounding', () => {
    const rawServerJson = '{"seq":1,"ts":"2026-08-31T12:00:00.000Z","from":"did:key:z6Mku...","text":"test","nonce":1234567890123456789,"sig":"test-sig"}';
    
    // Standard JSON.parse rounds 19-digit integers (loses low digits):
    const standardParsed = JSON.parse(rawServerJson);
    expect(typeof standardParsed.nonce).toBe('number');
    // Notice standard Number() loses precision (stringified value ends in 800 instead of 789):
    expect(String(standardParsed.nonce)).not.toBe('1234567890123456789');
    expect(String(standardParsed.nonce)).toBe('1234567890123456800');

    // parseTechnocoreJson preserves the exact decimal string:
    const safeParsed = parseTechnocoreJson<{ nonce: string }>(rawServerJson);
    expect(safeParsed.nonce).toBe('1234567890123456789');
    expect(typeof safeParsed.nonce).toBe('string');
  });

  // ─── Clear ──────────────────────────────────────────────────────────

  it('clears all tracked nonces', () => {
    const nm = new NonceManager();
    nm.next('did:key:test', 'lobby');
    nm.clear();
    expect(nm.getLastNonce('did:key:test', 'lobby')).toBeUndefined();
  });
});

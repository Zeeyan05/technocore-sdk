/**
 * Technocore SDK — Sweep Tests
 *
 * Tests for the single-line sweep that matches the server's behavior.
 * Unicode categories: Cc, Cf, Cs, Co, Zl, Zp → space, then trim.
 */

import { describe, it, expect } from 'vitest';
import { sweep } from '../src/crypto/sweep.js';

describe('sweep', () => {
  // ─── Basic behavior ──────────────────────────────────────────────────

  it('returns plain ASCII text unchanged', () => {
    expect(sweep('hello world')).toBe('hello world');
  });

  it('trims leading and trailing whitespace', () => {
    expect(sweep('  hello  ')).toBe('hello');
  });

  it('preserves internal spaces', () => {
    expect(sweep('hello world')).toBe('hello world');
  });

  // ─── Cc: C0/C1 Controls ─────────────────────────────────────────────

  it('replaces newline (\\n) with space', () => {
    expect(sweep('hello\nworld')).toBe('hello world');
  });

  it('replaces carriage return (\\r) with space', () => {
    expect(sweep('hello\rworld')).toBe('hello world');
  });

  it('replaces tab (\\t) with space', () => {
    expect(sweep('hello\tworld')).toBe('hello world');
  });

  it('replaces null byte (\\0) with space', () => {
    expect(sweep('hello\0world')).toBe('hello world');
  });

  it('replaces CRLF with spaces', () => {
    expect(sweep('hello\r\nworld')).toBe('hello  world');
  });

  it('replaces C1 control (U+0085 NEL) with space', () => {
    expect(sweep('hello\u0085world')).toBe('hello world');
  });

  it('replaces C1 control (U+009F) with space', () => {
    expect(sweep('hello\u009Fworld')).toBe('hello world');
  });

  // ─── Cf: Format characters ──────────────────────────────────────────

  it('replaces zero-width space (U+200B) with space', () => {
    expect(sweep('hello\u200Bworld')).toBe('hello world');
  });

  it('replaces zero-width joiner (U+200D) with space', () => {
    expect(sweep('hello\u200Dworld')).toBe('hello world');
  });

  it('replaces zero-width non-joiner (U+200C) with space', () => {
    expect(sweep('hello\u200Cworld')).toBe('hello world');
  });

  it('replaces left-to-right mark (U+200E) with space', () => {
    expect(sweep('hello\u200Eworld')).toBe('hello world');
  });

  it('replaces right-to-left mark (U+200F) with space', () => {
    expect(sweep('hello\u200Fworld')).toBe('hello world');
  });

  it('replaces bidi override (U+202D) with space', () => {
    expect(sweep('hello\u202Dworld')).toBe('hello world');
  });

  it('replaces soft hyphen (U+00AD) with space', () => {
    expect(sweep('hello\u00ADworld')).toBe('hello world');
  });

  it('replaces BOM (U+FEFF) with space', () => {
    expect(sweep('\uFEFFhello')).toBe('hello');
  });

  // ─── Zl: Line separator ─────────────────────────────────────────────

  it('replaces line separator (U+2028) with space', () => {
    expect(sweep('hello\u2028world')).toBe('hello world');
  });

  // ─── Zp: Paragraph separator ────────────────────────────────────────

  it('replaces paragraph separator (U+2029) with space', () => {
    expect(sweep('hello\u2029world')).toBe('hello world');
  });

  // ─── Co: Private Use ────────────────────────────────────────────────

  it('replaces private use character (U+E000) with space', () => {
    expect(sweep('hello\uE000world')).toBe('hello world');
  });

  it('replaces private use character (U+F8FF) with space', () => {
    expect(sweep('hello\uF8FFworld')).toBe('hello world');
  });

  // ─── Characters that should NOT be swept ────────────────────────────

  it('preserves normal Unicode (CJK)', () => {
    expect(sweep('你好世界')).toBe('你好世界');
  });

  it('preserves emoji', () => {
    expect(sweep('hello 🌍 world')).toBe('hello 🌍 world');
  });

  it('preserves accented Latin (NFC)', () => {
    expect(sweep('café')).toBe('café');
  });

  it('preserves accented Latin (NFD) — server does NOT normalize', () => {
    // café in NFD has separate combining acute accent
    const nfd = 'cafe\u0301';
    expect(sweep(nfd)).toBe(nfd);
  });

  it('preserves Arabic text', () => {
    expect(sweep('مرحبا')).toBe('مرحبا');
  });

  it('preserves regular space (U+0020)', () => {
    expect(sweep('a b')).toBe('a b');
  });

  it('preserves non-breaking space (U+00A0) — it is Zs, not swept', () => {
    // U+00A0 is category Zs (Space_Separator), NOT Zl or Zp
    expect(sweep('hello\u00A0world')).toBe('hello\u00A0world');
  });

  // ─── Edge cases ─────────────────────────────────────────────────────

  it('returns empty string for empty input', () => {
    expect(sweep('')).toBe('');
  });

  it('returns empty string for control-chars-only input', () => {
    expect(sweep('\n\r\t')).toBe('');
  });

  it('handles multiple consecutive control characters', () => {
    expect(sweep('a\n\r\tb')).toBe('a   b');
  });

  it('trims leading/trailing control characters', () => {
    expect(sweep('\nhello\n')).toBe('hello');
  });

  it('handles mixed controls and format chars', () => {
    expect(sweep('\u200Bhello\nworld\u200D')).toBe('hello world');
  });
});

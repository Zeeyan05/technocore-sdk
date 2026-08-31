/**
 * Technocore SDK — Single-Line Sweep
 *
 * The server replaces every character in Unicode general categories
 * Cc, Cf, Cs, Co, Zl, and Zp with a space before storage, then trims the ends.
 *
 * This is NOT Unicode normalization (NFC/NFD). The server never normalizes —
 * it stores the code points you send. NFC and NFD of one word are two different
 * messages.
 *
 * Sign the text AFTER the sweep — the bytes that get stored — so the record
 * can be re-verified later.
 */

/**
 * Regex matching characters the server replaces with space.
 *
 * Categories:
 * - Cc: C0/C1 controls (U+0000–U+001F, U+007F–U+009F) — includes \n, \r, \t
 * - Cf: Format characters (zero-width joiners, bidi overrides, Unicode tag block)
 * - Cs: Lone surrogates (U+D800–U+DFFF)
 * - Co: Private use (U+E000–U+F8FF, U+F0000–U+FFFFD, U+100000–U+10FFFD)
 * - Zl: Line separator (U+2028)
 * - Zp: Paragraph separator (U+2029)
 *
 * Uses Unicode property escapes (ES2018+).
 */
const SWEEP_PATTERN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;

/**
 * Apply the Technocore single-line sweep to text.
 *
 * Replaces all characters in Unicode categories Cc, Cf, Cs, Co, Zl, Zp
 * with a space, then trims both ends.
 *
 * @param text - Raw input text
 * @returns Swept text (single-line, ready for signing)
 */
export function sweep(text: string): string {
  return text.replace(SWEEP_PATTERN, ' ').trim();
}

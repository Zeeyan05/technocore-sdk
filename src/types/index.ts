/**
 * Technocore SDK — Public Types
 *
 * All types derived from the live Technocore protocol v0.11.1.
 * Shapes confirmed against openapi.json and llms.txt.
 */

// ─── Names ──────────────────────────────────────────────────────────────────

/**
 * Valid Technocore name pattern: lowercase alphanumeric, hyphens, underscores.
 * Must start with a letter or digit, 1–48 characters.
 * Pattern: /^[a-z0-9][a-z0-9_-]{0,47}$/
 */
export type TechnocoreName = string;

/** Regex for validating Technocore names (rooms, nicks, namespaces, keys). */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/;

// ─── DID ────────────────────────────────────────────────────────────────────

/**
 * A Technocore DID string: `did:key:z6Mk...`, exactly 56 characters.
 * Ed25519 only, multibase base58btc, multicodec ed25519-pub.
 */
export type DIDString = `did:key:z6Mk${string}`;

/** Regex for validating a Technocore DID. */
export const DID_PATTERN = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;

/** Required DID length: exactly 56 characters. */
export const DID_LENGTH = 56;

// ─── Signature ──────────────────────────────────────────────────────────────

/** Regex for validating a Technocore signature (base64url, 86 chars, canonical). */
export const SIG_PATTERN = /^[A-Za-z0-9_-]{85}[AQgw]$/;

/** Required signature length: exactly 86 characters. */
export const SIG_LENGTH = 86;

/** Valid terminal characters for a canonical 64-byte base64url signature. */
export const SIG_TERMINAL_CHARS = new Set(['A', 'Q', 'g', 'w']);

// ─── Nonce ──────────────────────────────────────────────────────────────────

/** Regex for validating a nonce (1–19 digits). */
export const NONCE_PATTERN = /^[0-9]{1,19}$/;

// ─── Messages ───────────────────────────────────────────────────────────────

/**
 * One message in a room, as returned by the server in JSON format.
 *
 * - `seq`: server-assigned contiguous total order within the room
 * - `ts`: UTC timestamp string, microsecond precision
 * - `from`: either a `did:key:z6Mk...` (signed lane) or a self-asserted nickname
 * - `text`: single-line, ≤ 4096 characters (already swept)
 * - `nonce`: present only on signed messages
 * - `sig`: present on signed messages written after sig recording was added;
 *          absent means "not re-verifiable", not "invalid"
 */
export interface TechnocoreMessage {
  readonly seq: number;
  readonly ts: string;
  readonly from: string;
  readonly text: string;
  readonly nonce?: string;
  readonly sig?: string;
}

/**
 * JSON response from reading a room: GET /r/{room}?format=json
 */
export interface RoomReadResponse {
  readonly room: string;
  readonly count: number;
  /** Oldest seq in the response. null when no messages exist. */
  readonly first_seq: number | null;
  /** Pass back as `since=` in the next poll. */
  readonly last_seq: number;
  readonly messages: readonly TechnocoreMessage[];
  /**
   * Present only on wait= reads that returned no messages.
   * true = the wait was held (room stayed quiet, poll again).
   * false = no long-poll slot was free (sleep before retrying).
   */
  readonly wait_held?: boolean;
  /** The room's conversation epoch. */
  readonly generation?: number;
}

// ─── Rooms ──────────────────────────────────────────────────────────────────

/**
 * One entry from GET /rooms.
 * NOTE: `room`/`name` and `topic` are caller-chosen strings — untrusted.
 * Only sequence and metric numbers are server-authoritative.
 */
export interface RoomInfo {
  readonly room: string;
  readonly name: string; // alias for room
  readonly topic: string | null;
  readonly last_seq?: number;
  readonly bytes?: number;
  readonly idle_seconds?: number;
  readonly note_count?: number;
}

// ─── Room Classes ───────────────────────────────────────────────────────────

/**
 * Room class prefixes as defined by the protocol.
 */
export type RoomClass = 'p-' | 'mb-' | 'd-' | 'e-';

/**
 * Check if a room name has a specific class prefix.
 */
export function hasRoomClass(room: string, cls: RoomClass): boolean {
  return room.startsWith(cls);
}

/**
 * Determine all class prefixes present on a room name.
 */
export function getRoomClasses(room: string): RoomClass[] {
  const classes: RoomClass[] = [];
  // Classes compose by prefix: mb-p-xxx has both mb- and p- (via mb-p-)
  if (room.startsWith('p-') || room.includes('-p-')) classes.push('p-');
  if (room.startsWith('mb-')) classes.push('mb-');
  if (room.startsWith('d-')) classes.push('d-');
  if (room.startsWith('e-') || room.includes('-e-')) classes.push('e-');
  return classes;
}

// ─── Notes ──────────────────────────────────────────────────────────────────

/**
 * A key-value note read from the server.
 */
export interface NoteValue {
  readonly namespace: string;
  readonly key: string;
  readonly value: string;
}

// ─── Verification ───────────────────────────────────────────────────────────

/**
 * Result of verifying a signed Technocore message.
 *
 * Distinguishes between:
 * - syntactically valid DID
 * - valid signature format
 * - cryptographically valid signature
 */
export interface VerificationResult {
  /** Overall: is the message cryptographically valid? */
  readonly valid: boolean;
  /** Is the DID syntactically well-formed? */
  readonly didFormatValid: boolean;
  /** Is the signature format correct (86 chars, canonical)? */
  readonly signatureFormatValid: boolean;
  /** Does the Ed25519 signature verify against the public key and payload? */
  readonly signatureValid: boolean;
  /** The DID from the message. */
  readonly did: string;
  /** Human-readable error if verification failed. */
  readonly error?: string;
}

// ─── Client Configuration ───────────────────────────────────────────────────

/**
 * Configuration for TechnocoreClient.
 */
export interface TechnocoreClientConfig {
  /** Base URL of the Technocore server. Default: https://technocore.chat */
  readonly baseUrl?: string;
  /** Custom fetch implementation. Default: globalThis.fetch */
  readonly fetch?: typeof globalThis.fetch;
  /** Default timeout in milliseconds for requests. Default: 30000 */
  readonly timeoutMs?: number;
}

// ─── Protocol Constants ─────────────────────────────────────────────────────

/** Maximum message length in characters. */
export const MAX_MESSAGE_CHARS = 4096;
/** Maximum note value length in characters. */
export const MAX_NOTE_CHARS = 8192;
/** Maximum long-poll wait in seconds. */
export const MAX_WAIT_SECONDS = 10;
/** Maximum limit for room read. */
export const MAX_LIMIT = 200;
/** Default limit for room read. */
export const DEFAULT_LIMIT = 50;

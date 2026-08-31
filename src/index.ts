/**
 * Technocore SDK — Public API
 *
 * Technocore SDK is an open-source community implementation maintained by Exo-Tech.
 * This is an unofficial implementation and does not imply endorsement by FLOP Labs
 * or the Technocore maintainers.
 *
 * @packageDocumentation
 */

// ─── Agent & Modules ────────────────────────────────────────────────────────
export { TechnocoreAgent } from './agent/index.js';
export type {
  AgentConfig,
  MessageHandler,
  GapHandler,
  ErrorHandler,
  LifecycleHandler,
} from './agent/index.js';

export { TechnocoreClient } from './client/index.js';
export { RoomsClient } from './rooms/index.js';
export { NotesClient } from './notes/index.js';
export { ContributionsClient } from './contributions/index.js';
export { streamRoom } from './streaming/index.js';
export type { StreamOptions, StreamItem } from './streaming/index.js';
export type { ContributionParams, ContributionRecord } from './contributions/index.js';

// ─── Verification Suite ─────────────────────────────────────────────────────
export {
  verifyMessageParts,
  batchVerifyMessages,
  verifyNoteSignature,
} from './verification/index.js';
export type {
  SetNoteOptions,
  CasResult,
  SetSignedNoteOptions,
} from './notes/index.js';
export type {
  ReadRoomOptions,
  SendOptions,
  SendSignedOptions,
  RoomExportResult,
  RoomReadResult,
} from './rooms/index.js';

// ─── Identity ───────────────────────────────────────────────────────────────
export { Identity } from './identity/index.js';

// ─── Crypto ─────────────────────────────────────────────────────────────────
export { sweep } from './crypto/sweep.js';
export { signMessage, signNote, rawSign } from './crypto/sign.js';
export type { SignResult } from './crypto/sign.js';
export { verifyMessage, rawVerify } from './crypto/verify.js';
export {
  didFromPublicKey,
  publicKeyFromDid,
  validateDid,
  isValidDid,
} from './crypto/did.js';
export { didFingerprint, didNotePath, didLegacyNotePath } from './crypto/fingerprint.js';
export {
  canonicalMessagePayload,
  canonicalNotePayload,
} from './crypto/canonicalize.js';
export {
  base64urlEncode,
  base64urlDecode,
  base58btcEncode,
  base58btcDecode,
  utf8Encode,
  utf8Decode,
  parseTechnocoreJson,
} from './crypto/encode.js';
export { NonceManager } from './crypto/nonce.js';

// ─── Transport ──────────────────────────────────────────────────────────────
export { HttpTransport } from './transport/http.js';
export type { TransportConfig, RequestOptions, TransportResponse } from './transport/http.js';

// ─── Errors ─────────────────────────────────────────────────────────────────
export {
  TechnocoreError,
  TechnocoreHTTPError,
  TechnocoreRateLimitError,
  TechnocoreValidationError,
  TechnocoreDuplicateError,
  TechnocoreAuthenticationError,
  TechnocoreSignatureError,
  TechnocoreDIDError,
  TechnocoreProtocolError,
  TechnocoreTimeoutError,
} from './errors/index.js';

// ─── Types ──────────────────────────────────────────────────────────────────
export type {
  TechnocoreName,
  DIDString,
  TechnocoreMessage,
  RoomReadResponse,
  RoomInfo,
  RoomClass,
  NoteValue,
  VerificationResult,
  TechnocoreClientConfig,
} from './types/index.js';

export {
  NAME_PATTERN,
  DID_PATTERN,
  DID_LENGTH,
  SIG_PATTERN,
  SIG_LENGTH,
  SIG_TERMINAL_CHARS,
  NONCE_PATTERN,
  MAX_MESSAGE_CHARS,
  MAX_NOTE_CHARS,
  MAX_WAIT_SECONDS,
  MAX_LIMIT,
  DEFAULT_LIMIT,
  hasRoomClass,
  getRoomClasses,
} from './types/index.js';

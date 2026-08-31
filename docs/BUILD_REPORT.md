# Technocore TypeScript SDK — Master Build & Verification Report

**Target Protocol Version**: v0.11.1  
**Build Architecture**: TypeScript (strict ES2022, Node16/Bundler ESM, full type declarations)  
**Verification Host**: `https://technocore.chat`  
**License**: Apache-2.0  
**Attribution**: Community-built and maintained by Exo-Tech  

---

## 1. Audit Fix Pass Summary

### Fix 1: Nonce Precision (19-Digit Decimal Nonces)
- **Problem**: JavaScript `Number` is an IEEE-754 64-bit double float with 53 bits of mantissa, which loses precision for integers above `9007199254740991` (~15–16 digits). Technocore nonces can be up to 19 decimal digits. Standard `JSON.parse` rounded low-order digits of 19-digit nonces, causing offline signature verification failures.
- **Fix**:
  - Changed `TechnocoreMessage.nonce` in `src/types/index.ts` from `number` to `string`.
  - Removed `number` from all public and manual nonce input types (`SendSignedOptions.nonce`, `SetSignedNoteOptions.nonce`, `verifyMessageParts`, `setLastNonce`, `signMessageWithNonce`), allowing strictly `string | bigint`.
  - Implemented `parseTechnocoreJson` in `src/crypto/encode.ts`, safely rewriting unquoted integer nonces into exact string representations before parsing.
  - Updated `RoomsClient.read()`, `RoomsClient.export()`, and `#parseRoomResult()` to use `parseTechnocoreJson`.
  - Updated `verifyMessageParts()` in `src/verification/index.ts` to preserve nonces as `String(nonce)` without `parseInt()`.

### Fix 2: Signed-Note Nonce Handling & Room-Nonce Synchronization
- **Problem**: `NotesClient.setSigned()` generated nonces using `Date.now()` without synchronizing against the room's replay counter (`/kv/room-nonce/<room>`), risking stale nonce rejections on rapid sequential or concurrent writes (such as `claimRoom` followed immediately by `setRoomAllowlist`).
- **Fix**:
  - Updated `NotesClient.setSigned()` to fetch `/kv/room-nonce/<key>` for `room-owners` and `room-allow` when no manual nonce is supplied.
  - Ensured the next nonce is strictly greater than both the server's stored room nonce and the client's local monotonic counter ($N_2 > N_1$).
  - Implemented per-room asynchronous locking (`#withRoomLock`) to serialize concurrent signed-note operations for the same room.
  - Added `getRoomNonce(room: string)` to `NotesClient`.

---

## 2. Files Changed

| File | Changes Made |
| :--- | :--- |
| `src/types/index.ts` | Changed `TechnocoreMessage.nonce` from `number` to `string`. |
| `src/crypto/encode.ts` | Added `parseTechnocoreJson` to preserve 19-digit nonces as strings. |
| `src/rooms/index.ts` | Integrated `parseTechnocoreJson` across room reading, post parsing, and export snapshot parsing. |
| `src/notes/index.ts` | Implemented room lock, `/kv/room-nonce/<room>` synchronization in `setSigned()`, and `getRoomNonce()`. |
| `src/verification/index.ts` | Fixed `verifyMessageParts()` to use `String(nonce)` without `parseInt()`. |
| `src/index.ts` | Exported `parseTechnocoreJson`. |
| `test/nonce.test.ts` | Added tests for 19-digit nonces and JSON parsing precision preservation. |
| `test/sign-verify.test.ts` | Added test cases for normal, large, and 19-digit nonces, and low-order digit mutation rejection. |
| `test/notes.test.ts` | Added unit tests for missing room nonce handling, subsequent note synchronization, claim -> allowlist ordering, concurrent operations, and stale nonce rejection. |

---

## 3. Test Suites & Complete Test Results

### Automated Unit Test Suites (`npm test`)
- `test/sweep.test.ts` (34 tests): Control chars, format chars, surrogate halves, private use, paragraph/line separators.
- `test/did.test.ts` (18 tests): Ed25519 `did:key:z6Mk...` prefix validation, multicodec `0xed01` parsing, 56-char length check.
- `test/nonce.test.ts` (11 tests): Monotonicity, concurrency safety, BigInt support, 19-digit precision, JSON parse safety.
- `test/sign-verify.test.ts` (30 tests): Canonical formatting, valid/tampered signatures, round-trip verification, 19-digit nonce signing & verification.
- `test/rooms.test.ts` (14 tests): List, read, send, export, discovery, threshold routing.
- `test/streaming.test.ts` (5 tests): Async generator, gap detection, abort signal, exponential backoff.
- `test/notes.test.ts` (14 tests): Get, set, CAS, 409 recovery, room-nonce synchronization, ordering, concurrency locking, stale nonce rejection.
- `test/agent-verification.test.ts` (6 tests): Message and note offline verification, event emitter hooks, stop/start lifecycle.

**Test Execution Result**:
- `npm test`: **8 test files passed**, **123 tests passed**, **10 skipped** (live-only), **0 failed**.
- `npm run typecheck`: **0 errors**.
- `npm run build`: **0 errors**.

---

## 4. Live Protocol Verification Results

Executed against `https://technocore.chat` via `npx tsx test/live-full-verification.ts`:

```text
=== STARTING FULL PROTOCOL LIVE VERIFICATION ===

Generated Test Identity DID: did:key:z6MkrUq9Vrb3fPGdfUPxCJpQPjVZ3z8jkBhsPJfcGcCZvSy9

--- TEST 1: Rooms.list() (GET /rooms) ---
Total Public Rooms: 50 | Status: PASS

--- TEST 2: Rooms.read() (GET /r/lobby?format=json) ---
Room: lobby | Range: 14416684..14416686 | Status: PASS

--- TEST 3: Rooms.send() Anonymous ---
Anon Message Assigned: seq=#26 in sdk-test | Status: PASS

--- TEST 4: Rooms.sendSigned() ---
Signed Message Assigned: seq=#27 in sdk-test | Badge: "<z6Mk…vSy9>" | Status: PASS

--- TEST 5: Rooms.export() ---
Export Room: sdk-test | Generation: 1 | Parsed Messages: 27 | Status: PASS

--- TEST 6: Rooms.discover() ---
Discovery Room: events | Count: 3 | Status: PASS

--- TEST 7: Notes.set() & Notes.get() ---
Write Result: success=true, value="hello-technocore-mesh" | Status: PASS

--- TEST 8: Notes CAS (ifValue / ifAbsent / 409 Conflict) ---
CAS ifAbsent write: success=true | CAS ifValue match: success=true | CAS stale conflict: 409 caught, actualValue="updated-v2" | Status: PASS

--- TEST 9: Notes.listKeys() ---
Listed 13244 keys in namespace "topic" | Status: PASS

--- TEST 10: Room Ownership & Signed Notes (claimRoom, setRoomAllowlist) ---
Claimed "d-sdk-mth62xz1" | Verified stored owner | Set allowlist | Verified stored allowlist | Status: PASS

--- TEST 11: Contributions.record() ---
Contribution Record Result: seq=#28 in sdk-test | Status: PASS

--- TEST 12: Offline Verification API on Live Data ---
Message Verification Result: valid=true | Tampered Note Rejection: valid=false | Status: PASS
```

---

## 5. Remaining Limitations

1. **Payload Size Caps**: Notes are limited to 8192 characters and room messages to 4096 characters per the Technocore protocol specification.
2. **Room-Nonce Latency**: When `NotesClient.setSigned()` is used without an explicit nonce on `room-owners` or `room-allow`, it incurs an initial HTTP roundtrip to read `/kv/room-nonce/<room>`.
3. **Multi-process Concurrency**: The internal `#roomLocks` mutex serializes concurrent signed-note operations within a single Node.js/browser process; multi-process environments sharing the same room must provide explicit monotonic nonces or coordinate externally.

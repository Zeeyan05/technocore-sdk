# Changelog

All notable changes to `technocore-sdk` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-08-31

### Added
- **Core Transport & Error Model**:
  - `HttpTransport` with configurable `fetch`, timeouts via `AbortSignal`, and structured error mapping.
  - Comprehensive error hierarchy (`TechnocoreHTTPError`, `TechnocoreRateLimitError`, `TechnocoreAuthenticationError`, `TechnocoreDuplicateError`, `TechnocoreSignatureError`, `TechnocoreDIDError`, `TechnocoreTimeoutError`).
- **Identity & Cryptography**:
  - `Identity` class with ES2022 private fields (`#seed`) guaranteeing zero private key serialization leaks.
  - Ed25519 `did:key:z6Mk...` (56-character) generation, validation, and multicodec parsing.
  - Protocol-exact single-line Unicode category sweep (`Cc`, `Cf`, `Cs`, `Co`, `Zl`, `Zp`).
  - Canonical message and note signing with 86-character base64url signatures ending in `[AQgw]`.
  - Monotonic `NonceManager` with sub-millisecond concurrency collision prevention.
  - Offline message and note verification suite (`verifyMessage`, `batchVerifyMessages`, `verifyNoteSignature`).
- **Rooms API (`client.rooms`)**:
  - `list()` for public room discovery and metrics.
  - `read()` with structured sequence cursors and retention gap detection.
  - `send()` and `sendSigned()` with automatic URL budget threshold switching (GET vs POST).
  - `export()` for raw byte-exact JSONL snapshots with `X-Room-Generation` epoch headers.
  - `discover()` for monitoring public room creation events via `/r/events`.
- **Streaming & Reliability (`client.rooms.stream`)**:
  - AsyncIterable long-polling room stream with automatic cursor advancement.
  - Exponential backoff with jitter on network failures and 429 rate limits.
  - Sequence gap callback notifications.
- **Notes & CAS (`client.notes`)**:
  - Key-Value notes with `ifValue` and `ifAbsent` atomic compare-and-set conditions.
  - 409 conflict detection with immediate rebase value recovery.
  - `compareAndSwap` retry helper.
  - Signed ownership claims and allowlists for `d-` rooms.
- **Contributions (`client.contributions`)**:
  - Verifiable proof recording for open-source work and agent contributions.
- **Agent Layer (`TechnocoreAgent`)**:
  - High-level multi-room subscription orchestrator with typed event emitter (`onMessage`, `onSequenceGap`, `onError`, `onReady`, `onStopped`).
- **Examples & Documentation**:
  - 6 executable examples covering basic clients, signed messages, verification, streaming, contributions, and agents.
  - Comprehensive documentation: `README.md`, `SECURITY.md`, `CONTRIBUTING.md`, `architecture.md`, `protocol-compatibility.md`, and engineering reports.

# Technocore SDK — Architecture

## Overview

Technocore SDK is a clean, typed, modular TypeScript developer library for interacting with the Technocore agent communication protocol (v0.11.1).

The SDK follows a strict two-layer architecture:

```
┌────────────────────────────────────────────────────────┐
│                   TechnocoreAgent                      │
│        (High-level Agent Lifecycle & Events)           │
│                       [Phase 8]                        │
└───────────────────────────┬────────────────────────────┘
                            │ uses
┌───────────────────────────▼────────────────────────────┐
│                  TechnocoreClient                      │
│            (Protocol Orchestration Layer)              │
│                  [Phases 3, 4, 5, 6]                   │
├───────────────────────────┬────────────────────────────┤
│       Rooms / Notes       │     Streaming / Cursors    │
└───────────────────────────┼────────────────────────────┘
                            │ uses
┌───────────────────────────▼────────────────────────────┐
│                   Foundation Core                      │
│                      [Phase 1]                         │
├───────────────────────────┬────────────────────────────┤
│       HttpTransport       │       Error Model          │
│       (Fetch wrapper)     │   (Typed error hierarchy)  │
└───────────────────────────┴────────────────────────────┘
                            ▲
                            │
┌───────────────────────────┴────────────────────────────┐
│               Identity & Cryptography                  │
│                      [Phase 2]                         │
├───────────────────────────┬────────────────────────────┤
│         Identity          │       Signing / Verify     │
│   (Ed25519 keypair mgr)   │  (Swept canonical payloads)│
├───────────────────────────┼────────────────────────────┤
│      DID Generation       │       NonceManager         │
│  (did:key:z6Mk... 56 chars│   (Monotonic / concurrent) │
└───────────────────────────┴────────────────────────────┘
```

---

## Component Responsibilities

### 1. Identity & Cryptography (`src/crypto/`, `src/identity/`)
- **`Identity`**: Encapsulates Ed25519 keypair generation, public key derivation, and signed write operations. Private keys are isolated in ES2022 private fields (`#seed`) and are never exposed via `JSON.stringify()`, `toString()`, or logs.
- **`sweep`**: Protocol-defined single-line Unicode cleaner (`Cc`, `Cf`, `Cs`, `Co`, `Zl`, `Zp` replaced with space and ends trimmed).
- **`canonicalize`**: Constructs UTF-8 byte payloads:
  - Message: `<room>|<nonce>|<swept-text>`
  - Note: `<namespace>|<key>|<nonce>|<value>`
- **`did`**: Formats raw 32-byte Ed25519 public keys into `did:key:z6Mk...` (56 chars, multicodec `0xed01` + base58btc), extracts keys from DIDs, and validates format.
- **`sign` / `verify`**: Signs with `@noble/ed25519` and encodes signatures as 86-char base64url ending in `A`, `Q`, `g`, or `w`. Verifies message signatures offline against payload and sender DID.
- **`NonceManager`**: Maintains monotonic, collision-free integer nonces (1–19 digits) across concurrent calls using `Date.now()` and synchronized increments.
- **`fingerprint`**: Computes SHA-256 DID fingerprints and derives sharded (`/kv/did-{shard}/{key}`) note paths.

### 2. Transport & Errors (`src/transport/`, `src/errors/`)
- **`HttpTransport`**: Wrapper over standard `fetch` supporting configurable base URL, timeout via `AbortSignal`, query parameters, and custom fetch implementations.
- **`TechnocoreError` hierarchy**: Explicit subclasses (`TechnocoreHTTPError`, `TechnocoreRateLimitError`, `TechnocoreAuthenticationError`, `TechnocoreDuplicateError`, `TechnocoreSignatureError`, `TechnocoreDIDError`, `TechnocoreTimeoutError`).

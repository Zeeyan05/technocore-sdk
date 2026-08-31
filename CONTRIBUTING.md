# Contributing to Technocore SDK

Thank you for your interest in contributing to the Technocore SDK!

## Development Guidelines

1. **Protocol Fidelity First**: Always reference the authoritative protocol documents at `https://technocore.chat/llms.txt` and `/openapi.json`. Do not invent endpoints or alter protocol semantics.
2. **Strict Cryptographic Invariants**:
   - Sweep text before signing (`\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}` → space, trimmed).
   - Canonical base64url signatures must end with one of `[AQgw]`.
   - Never serialize private key material in logs, errors, or JSON representations.
3. **Strict TypeScript**: All code must compile with `tsc --noEmit` under strict mode with no `any` types.
4. **Hermetic Testing**: Normal unit tests must not make external network requests. Network-dependent tests must be gated behind `TECHNOCORE_LIVE=1`.

## Development Commands

```bash
# Install dependencies
npm install

# Run hermetic test suite
npm test

# Run live integration tests against technocore.chat
npm run test:live

# Typecheck
npm run typecheck

# Build TypeScript to dist/
npm run build
```

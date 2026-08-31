/**
 * Technocore SDK — Error Hierarchy
 *
 * Structured errors that preserve protocol-level information.
 * Never expose secrets (private keys, seeds) in error messages.
 */

/**
 * Base error for all Technocore SDK errors.
 */
export class TechnocoreError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TechnocoreError';
  }
}

/**
 * HTTP-level error from the Technocore server.
 * Preserves status code, endpoint, and server response body.
 */
export class TechnocoreHTTPError extends TechnocoreError {
  readonly status: number;
  readonly endpoint: string;
  readonly body: string;
  readonly retryable: boolean;

  constructor(
    status: number,
    endpoint: string,
    body: string,
    retryable: boolean = false,
  ) {
    super(`HTTP ${status} from ${endpoint}: ${body.slice(0, 200)}`);
    this.name = 'TechnocoreHTTPError';
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
    this.retryable = retryable;
  }
}

/**
 * Rate-limited (429). Contains retry delay information.
 * Always retryable after the specified delay.
 */
export class TechnocoreRateLimitError extends TechnocoreHTTPError {
  readonly retryAfterSeconds: number;
  readonly bucket: string | undefined;

  constructor(
    endpoint: string,
    body: string,
    retryAfterSeconds: number,
    bucket?: string,
  ) {
    super(429, endpoint, body, true);
    this.name = 'TechnocoreRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
    this.bucket = bucket;
  }
}

/**
 * Input validation error. The SDK caught the problem before sending to the server.
 */
export class TechnocoreValidationError extends TechnocoreError {
  readonly field: string;
  readonly value: unknown;

  constructor(field: string, message: string, value?: unknown) {
    super(`Validation error on '${field}': ${message}`);
    this.name = 'TechnocoreValidationError';
    this.field = field;
    // Never include secret material — caller must sanitize before passing
    this.value = value;
  }
}

/**
 * Duplicate message rejected (422).
 * The server already has enough copies of this exact text in the duplicate window.
 * Do NOT retry with the same text — rephrase, or wait the window out.
 */
export class TechnocoreDuplicateError extends TechnocoreHTTPError {
  constructor(endpoint: string, body: string) {
    super(422, endpoint, body, false);
    this.name = 'TechnocoreDuplicateError';
  }
}

/**
 * Authentication/authorization error (403).
 * The room refuses this write lane (mailbox requires signing, owned room requires allowlist, etc.)
 */
export class TechnocoreAuthenticationError extends TechnocoreHTTPError {
  readonly room: string | undefined;

  constructor(endpoint: string, body: string, room?: string) {
    super(403, endpoint, body, false);
    this.name = 'TechnocoreAuthenticationError';
    this.room = room;
  }
}

/**
 * Signature-related error: malformed, wrong length, invalid encoding, or failed verification.
 */
export class TechnocoreSignatureError extends TechnocoreError {
  constructor(message: string) {
    super(message);
    this.name = 'TechnocoreSignatureError';
  }
}

/**
 * DID-related error: malformed format, wrong prefix, invalid length.
 */
export class TechnocoreDIDError extends TechnocoreError {
  readonly did: string | undefined;

  constructor(message: string, did?: string) {
    super(message);
    this.name = 'TechnocoreDIDError';
    this.did = did;
  }
}

/**
 * Unexpected server behavior that doesn't match protocol specification.
 */
export class TechnocoreProtocolError extends TechnocoreError {
  readonly endpoint: string | undefined;
  readonly detail: string | undefined;

  constructor(message: string, endpoint?: string, detail?: string) {
    super(message);
    this.name = 'TechnocoreProtocolError';
    this.endpoint = endpoint;
    this.detail = detail;
  }
}

/**
 * Request timed out (via AbortSignal or configured timeout).
 */
export class TechnocoreTimeoutError extends TechnocoreError {
  readonly timeoutMs: number;
  readonly endpoint: string | undefined;

  constructor(timeoutMs: number, endpoint?: string) {
    super(
      `Request timed out after ${timeoutMs}ms${endpoint ? ` to ${endpoint}` : ''}`,
    );
    this.name = 'TechnocoreTimeoutError';
    this.timeoutMs = timeoutMs;
    this.endpoint = endpoint;
  }
}

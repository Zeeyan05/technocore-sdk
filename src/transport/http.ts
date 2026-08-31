/**
 * Technocore SDK — HTTP Transport
 *
 * Thin wrapper around fetch with:
 * - configurable base URL
 * - timeout / AbortSignal support
 * - structured error mapping (429 → TechnocoreRateLimitError, etc.)
 * - never retries writes automatically
 */

import {
  TechnocoreHTTPError,
  TechnocoreRateLimitError,
  TechnocoreAuthenticationError,
  TechnocoreDuplicateError,
  TechnocoreTimeoutError,
} from '../errors/index.js';

const DEFAULT_BASE_URL = 'https://technocore.chat';
const DEFAULT_TIMEOUT_MS = 30_000;

export interface TransportConfig {
  /** Base URL for all requests. */
  baseUrl?: string;
  /** Custom fetch implementation. */
  fetch?: typeof globalThis.fetch;
  /** Default timeout in milliseconds. */
  timeoutMs?: number;
}

export interface RequestOptions {
  /** HTTP method. Default: GET. */
  method?: 'GET' | 'POST';
  /** Request body (for POST). */
  body?: string;
  /** Content-Type header (for POST). */
  contentType?: string;
  /** Request timeout in ms (overrides default). */
  timeoutMs?: number;
  /** AbortSignal for external cancellation. */
  signal?: AbortSignal;
  /** Query parameters. */
  params?: Record<string, string | number | undefined>;
}

export interface TransportResponse {
  readonly status: number;
  readonly body: string;
  readonly contentType: string;
  readonly headers: Headers;
}

/**
 * HTTP transport layer for Technocore protocol.
 */
export class HttpTransport {
  readonly baseUrl: string;
  readonly #fetch: typeof globalThis.fetch;
  readonly #timeoutMs: number;

  constructor(config: TransportConfig = {}) {
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.#fetch = config.fetch ?? globalThis.fetch;
    this.#timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /**
   * Make an HTTP request to the Technocore server.
   * Throws typed errors for protocol-specific failure modes.
   */
  async request(path: string, options: RequestOptions = {}): Promise<TransportResponse> {
    const url = this.#buildUrl(path, options.params);
    const timeoutMs = options.timeoutMs ?? this.#timeoutMs;

    // Combine user-provided signal with timeout signal
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // If the user provided a signal, abort our controller when theirs aborts
    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }

    const headers: Record<string, string> = {};
    if (options.contentType) {
      headers['Content-Type'] = options.contentType;
    }

    try {
      const response = await this.#fetch(url, {
        method: options.method ?? 'GET',
        body: options.body,
        headers,
        signal: controller.signal,
      });

      const body = await response.text();
      const contentType = response.headers.get('content-type') ?? 'text/plain';

      if (response.ok) {
        return {
          status: response.status,
          body,
          contentType,
          headers: response.headers,
        };
      }

      // Map HTTP errors to typed exceptions
      throw this.#mapError(response.status, path, body, response.headers);
    } catch (error: unknown) {
      if (error instanceof TechnocoreHTTPError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new TechnocoreTimeoutError(timeoutMs, path);
      }
      throw new TechnocoreHTTPError(
        0,
        path,
        error instanceof Error ? error.message : String(error),
        true,
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  #buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
    const url = new URL(path, this.baseUrl);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  #mapError(
    status: number,
    endpoint: string,
    body: string,
    headers: Headers,
  ): TechnocoreHTTPError {
    switch (status) {
      case 429: {
        const retryAfter = this.#parseRetryAfter(body, headers);
        const bucket = this.#parseBucket(body);
        return new TechnocoreRateLimitError(endpoint, body, retryAfter, bucket);
      }
      case 403:
        return new TechnocoreAuthenticationError(endpoint, body);
      case 422:
        return new TechnocoreDuplicateError(endpoint, body);
      default:
        return new TechnocoreHTTPError(
          status,
          endpoint,
          body,
          status >= 500, // 5xx are generally retryable
        );
    }
  }

  /**
   * Parse retry delay from response body or Retry-After header.
   * The body is the authority per the protocol (harnesses show body, not headers).
   */
  #parseRetryAfter(body: string, headers: Headers): number {
    // Try to extract seconds from body (e.g., "retry in 2.5 seconds" or similar)
    const match = body.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|s\b)/i);
    if (match?.[1]) {
      return Math.ceil(parseFloat(match[1]));
    }
    // Fallback to Retry-After header
    const header = headers.get('Retry-After');
    if (header) {
      const seconds = parseFloat(header);
      if (!isNaN(seconds)) return Math.ceil(seconds);
    }
    // Conservative default
    return 5;
  }

  #parseBucket(body: string): string | undefined {
    const match = body.match(/bucket:\s*(\w+)/i);
    return match?.[1];
  }
}

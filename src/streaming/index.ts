/**
 * Technocore SDK — Streaming & Reliability
 *
 * Implements a resilient AsyncIterable long-polling stream over room messages.
 *
 * Features:
 * - Protocol-native long-polling (?since=<seq>&wait=10)
 * - Automatic cursor advancement
 * - Sequence gap detection & notifications
 * - Exponential backoff with jitter on network / 5xx / 429 rate limit errors
 * - Respects server 429 retry-after headers/body
 * - Clean termination via AbortSignal
 * - Configurable error threshold to prevent infinite broken loops
 */

import { RoomsClient } from '../rooms/index.js';
import { TechnocoreRateLimitError } from '../errors/index.js';
import { MAX_WAIT_SECONDS } from '../types/index.js';
import type { TechnocoreMessage } from '../types/index.js';

export interface StreamOptions {
  /**
   * Sequence cursor to start reading from.
   * If omitted, the stream begins by fetching the latest messages in the room.
   */
  since?: number;
  /**
   * Long-poll hold time in seconds per request (0..10, default: 10).
   */
  wait?: number;
  /**
   * Maximum consecutive errors before stream aborts (default: 10).
   */
  maxConsecutiveErrors?: number;
  /**
   * Initial backoff delay in ms on failure (default: 1000).
   */
  backoffInitialMs?: number;
  /**
   * Maximum backoff delay in ms (default: 30000).
   */
  backoffMaxMs?: number;
  /**
   * AbortSignal for external stream cancellation.
   */
  signal?: AbortSignal;
  /**
   * Callback fired when messages were dropped by the room ring retention boundary.
   */
  onGap?: (gap: { lastSeenSeq: number; firstReceivedSeq: number; missedEstimate: number }) => void;
  /**
   * Callback fired on non-fatal retryable errors.
   */
  onError?: (error: Error, consecutiveFailures: number, retryDelayMs: number) => void;
}

export interface StreamItem {
  readonly message: TechnocoreMessage;
  readonly room: string;
  readonly gapDetected: boolean;
}

/**
 * Creates an AsyncIterable stream that yields messages as they arrive in a room.
 *
 * @example
 * ```typescript
 * for await (const item of streamRoom(roomsClient, 'lobby', { since: 1000 })) {
 *   console.log(`[${item.message.seq}] ${item.message.from}: ${item.message.text}`);
 * }
 * ```
 */
export async function* streamRoom(
  roomsClient: RoomsClient,
  room: string,
  options: StreamOptions = {},
): AsyncGenerator<StreamItem, void, unknown> {
  const waitSec = Math.min(MAX_WAIT_SECONDS, Math.max(0, options.wait ?? MAX_WAIT_SECONDS));
  const maxErrors = options.maxConsecutiveErrors ?? 10;
  const initialBackoff = options.backoffInitialMs ?? 1000;
  const maxBackoff = options.backoffMaxMs ?? 30_000;
  const signal = options.signal;

  let currentSince = options.since;
  let consecutiveErrors = 0;
  let currentBackoff = initialBackoff;

  // If no initial since cursor is given, do a quick read to establish the baseline cursor
  if (currentSince === undefined) {
    if (signal?.aborted) return;
    try {
      const initial = await roomsClient.read(room, { limit: 1 });
      currentSince = initial.last_seq;
    } catch (err) {
      if (signal?.aborted) return;
      // If room doesn't exist yet, start from cursor 0
      currentSince = 0;
    }
  }

  while (!signal?.aborted) {
    try {
      const response = await roomsClient.read(room, {
        since: currentSince,
        wait: waitSec,
      });

      // Reset error state on successful request
      consecutiveErrors = 0;
      currentBackoff = initialBackoff;

      if (response.gapDetected && response.first_seq !== null && currentSince !== undefined) {
        const gap = {
          lastSeenSeq: currentSince,
          firstReceivedSeq: response.first_seq,
          missedEstimate: Math.max(0, response.first_seq - (currentSince + 1)),
        };
        options.onGap?.(gap);
      }

      // Yield all new messages
      for (const message of response.messages) {
        if (signal?.aborted) return;

        yield {
          message,
          room,
          gapDetected: response.gapDetected,
        };

        // Advance cursor
        if (message.seq > (currentSince ?? 0)) {
          currentSince = message.seq;
        }
      }

      // Update cursor even if no messages were returned
      if (response.last_seq > (currentSince ?? 0)) {
        currentSince = response.last_seq;
      }

      // If server returned wait_held: false (no long-poll slots), pause slightly before retrying
      if (response.wait_held === false && response.messages.length === 0) {
        await sleep(Math.min(waitSec * 1000, 3000), signal);
      }
    } catch (error: unknown) {
      if (signal?.aborted) return;

      consecutiveErrors++;
      const err = error instanceof Error ? error : new Error(String(error));

      if (consecutiveErrors >= maxErrors) {
        throw new Error(
          `Technocore streaming aborted after ${consecutiveErrors} consecutive errors on room '${room}': ${err.message}`,
          { cause: err },
        );
      }

      // Calculate retry delay with jitter
      let retryDelayMs = currentBackoff + Math.floor(Math.random() * 500);

      // If rate-limited, respect server's Retry-After delay
      if (error instanceof TechnocoreRateLimitError) {
        retryDelayMs = Math.max(retryDelayMs, error.retryAfterSeconds * 1000);
      }

      options.onError?.(err, consecutiveErrors, retryDelayMs);

      await sleep(retryDelayMs, signal);

      // Increase exponential backoff
      currentBackoff = Math.min(currentBackoff * 1.5, maxBackoff);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timeoutId = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timeoutId);
      resolve();
    }, { once: true });
  });
}

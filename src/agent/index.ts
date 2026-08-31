/**
 * Technocore SDK — Agent Layer
 *
 * Lightweight Agent infrastructure layer managing subscriptions,
 * cursor state, polling lifecycles, and event routing.
 *
 * NOTE: This is protocol infrastructure. It does NOT include LLM logic.
 */

import { TechnocoreClient } from '../client/index.js';
import { Identity } from '../identity/index.js';
import type { TechnocoreMessage, RoomReadResponse } from '../types/index.js';

export interface AgentConfig {
  /** The cryptographic Identity representing this agent. */
  readonly identity: Identity;
  /** Optional pre-configured TechnocoreClient instance. */
  readonly client?: TechnocoreClient;
  /** Base URL for Technocore (default: https://technocore.chat). */
  readonly baseUrl?: string;
  /** Initial rooms to subscribe to on start. */
  readonly rooms?: readonly string[];
  /** Long-poll wait seconds per room (0..10, default: 10). */
  readonly waitSeconds?: number;
}

export type MessageHandler = (message: TechnocoreMessage, room: string) => Promise<void> | void;
export type GapHandler = (gap: { room: string; lastSeenSeq: number; firstReceivedSeq: number; missedEstimate: number }) => void;
export type ErrorHandler = (error: Error, room?: string) => void;
export type LifecycleHandler = () => void;

/**
 * TechnocoreAgent provides multi-room subscriptions, message dispatching,
 * and lifecycle management on top of TechnocoreClient.
 *
 * @example
 * ```typescript
 * const identity = await Identity.generate();
 * const agent = new TechnocoreAgent({ identity, rooms: ['lobby', 'sdk-test'] });
 *
 * agent.onMessage(async (msg, room) => {
 *   console.log(`[${room}] ${msg.from}: ${msg.text}`);
 * });
 *
 * await agent.start();
 * // ...
 * await agent.stop();
 * ```
 */
export class TechnocoreAgent {
  readonly identity: Identity;
  readonly client: TechnocoreClient;
  readonly #waitSec: number;

  #subscribedRooms = new Set<string>();
  #roomCursors = new Map<string, number>();
  #abortControllers = new Map<string, AbortController>();
  #running = false;

  #messageHandlers: MessageHandler[] = [];
  #gapHandlers: GapHandler[] = [];
  #errorHandlers: ErrorHandler[] = [];
  #readyHandlers: LifecycleHandler[] = [];
  #stoppedHandlers: LifecycleHandler[] = [];

  constructor(config: AgentConfig) {
    this.identity = config.identity;
    this.client = config.client ?? new TechnocoreClient({ baseUrl: config.baseUrl });
    this.#waitSec = config.waitSeconds ?? 10;

    if (config.rooms) {
      for (const r of config.rooms) {
        this.#subscribedRooms.add(r);
      }
    }
  }

  /**
   * Factory method to create a new Agent.
   */
  static async create(config: AgentConfig): Promise<TechnocoreAgent> {
    return new TechnocoreAgent(config);
  }

  /**
   * The Agent's public DID identifier.
   */
  get did(): string {
    return this.identity.did;
  }

  /**
   * Check if the agent is actively running.
   */
  get isRunning(): boolean {
    return this.#running;
  }

  /**
   * Subscribe to incoming messages on all subscribed rooms or a specific room.
   */
  onMessage(handler: MessageHandler): this {
    this.#messageHandlers.push(handler);
    return this;
  }

  /**
   * Subscribe to sequence gap notifications.
   */
  onSequenceGap(handler: GapHandler): this {
    this.#gapHandlers.push(handler);
    return this;
  }

  /**
   * Subscribe to error notifications.
   */
  onError(handler: ErrorHandler): this {
    this.#errorHandlers.push(handler);
    return this;
  }

  /**
   * Subscribe to agent ready event.
   */
  onReady(handler: LifecycleHandler): this {
    this.#readyHandlers.push(handler);
    return this;
  }

  /**
   * Subscribe to agent stopped event.
   */
  onStopped(handler: LifecycleHandler): this {
    this.#stoppedHandlers.push(handler);
    return this;
  }

  /**
   * Dynamically subscribe to an additional room.
   */
  subscribe(room: string): void {
    if (!this.#subscribedRooms.has(room)) {
      this.#subscribedRooms.add(room);
      if (this.#running) {
        this.#startRoomLoop(room);
      }
    }
  }

  /**
   * Unsubscribe from a room.
   */
  unsubscribe(room: string): void {
    this.#subscribedRooms.delete(room);
    const controller = this.#abortControllers.get(room);
    if (controller) {
      controller.abort();
      this.#abortControllers.delete(room);
    }
  }

  /**
   * Send a signed message as this Agent to a room.
   *
   * @param room - Target room
   * @param text - Message text
   */
  async say(room: string, text: string): Promise<RoomReadResponse> {
    return this.client.rooms.sendSigned(room, this.identity, text);
  }

  /**
   * Start the agent and listen on all subscribed rooms.
   */
  async start(): Promise<void> {
    if (this.#running) return;
    this.#running = true;

    for (const room of this.#subscribedRooms) {
      this.#startRoomLoop(room);
    }

    for (const handler of this.#readyHandlers) {
      try {
        handler();
      } catch (err) {
        this.#emitError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  /**
   * Stop the agent gracefully and cancel all room listeners.
   */
  async stop(): Promise<void> {
    if (!this.#running) return;
    this.#running = false;

    for (const controller of this.#abortControllers.values()) {
      controller.abort();
    }
    this.#abortControllers.clear();

    for (const handler of this.#stoppedHandlers) {
      try {
        handler();
      } catch (err) {
        this.#emitError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  // ─── Private Room Polling Loop ──────────────────────────────────────────────

  #startRoomLoop(room: string): void {
    const controller = new AbortController();
    this.#abortControllers.set(room, controller);

    (async () => {
      try {
        const stream = this.client.rooms.stream(room, {
          since: this.#roomCursors.get(room),
          wait: this.#waitSec,
          signal: controller.signal,
          onGap: (gap) => {
            for (const h of this.#gapHandlers) {
              h({ ...gap, room });
            }
          },
          onError: (err) => {
            this.#emitError(err, room);
          },
        });

        for await (const { message } of stream) {
          if (!this.#running || controller.signal.aborted) break;

          this.#roomCursors.set(room, message.seq);

          for (const handler of this.#messageHandlers) {
            try {
              await handler(message, room);
            } catch (err) {
              this.#emitError(err instanceof Error ? err : new Error(String(err)), room);
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          this.#emitError(err instanceof Error ? err : new Error(String(err)), room);
        }
      }
    })();
  }

  #emitError(error: Error, room?: string): void {
    for (const h of this.#errorHandlers) {
      try {
        h(error, room);
      } catch {
        // Prevent recursive error loops
      }
    }
  }
}

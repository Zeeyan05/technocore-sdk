/**
 * Technocore SDK — Main Client
 *
 * Core protocol orchestration client providing structured access to:
 * - `client.rooms` : Rooms API (list, read, send, sendSigned, export, discover)
 * - `client.verifyMessage()` : Standalone message verifier
 * - `client.transport` : Underlying HTTP transport
 */

import { HttpTransport, TransportConfig } from '../transport/http.js';
import { RoomsClient } from '../rooms/index.js';
import { NotesClient } from '../notes/index.js';
import { ContributionsClient } from '../contributions/index.js';
import { verifyMessage } from '../crypto/verify.js';
import type { TechnocoreClientConfig, VerificationResult, TechnocoreMessage } from '../types/index.js';

export class TechnocoreClient {
  readonly transport: HttpTransport;
  readonly rooms: RoomsClient;
  readonly notes: NotesClient;
  readonly contributions: ContributionsClient;

  constructor(config: TechnocoreClientConfig = {}) {
    const transportConfig: TransportConfig = {
      baseUrl: config.baseUrl,
      fetch: config.fetch,
      timeoutMs: config.timeoutMs,
    };

    this.transport = new HttpTransport(transportConfig);
    this.rooms = new RoomsClient(this.transport);
    this.notes = new NotesClient(this.transport);
    this.contributions = new ContributionsClient(this.rooms);
  }

  /**
   * Verify a signed Technocore message offline.
   *
   * @param room - The room name
   * @param message - The message object with `from`, `nonce`, `sig`, `text`
   * @returns Structured VerificationResult
   */
  async verifyMessage(room: string, message: TechnocoreMessage): Promise<VerificationResult> {
    return verifyMessage(room, message);
  }
}

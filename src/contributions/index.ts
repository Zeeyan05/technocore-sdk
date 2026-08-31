/**
 * Technocore SDK — Contributions Module
 *
 * Facilitates the recording of attributable open-source / agent work on the Technocore mesh.
 *
 * NOTE: This module records verifiable contribution proofs on-chain/in-protocol.
 * It does not calculate rewards or make claims about token allocations.
 */

import { RoomsClient } from '../rooms/index.js';
import { Identity } from '../identity/index.js';
import { TechnocoreValidationError } from '../errors/index.js';

export interface ContributionParams {
  /** URL of the work, PR, commit, paper, or artifact. */
  readonly url: string;
  /** Topic or category of the contribution (e.g., 'code', 'research', 'docs'). */
  readonly topic?: string;
  /** Signing identity asserting the contribution. */
  readonly identity: Identity;
  /** Target room for contribution broadcasts (default: 'contributions'). */
  readonly room?: string;
}

export interface ContributionRecord {
  readonly did: string;
  readonly room: string;
  readonly sequence: number;
  readonly text: string;
  readonly signature: string;
  readonly nonce: string;
  readonly timestamp: string;
}

export class ContributionsClient {
  readonly #rooms: RoomsClient;

  constructor(rooms: RoomsClient) {
    this.#rooms = rooms;
  }

  /**
   * Record a signed, attributable contribution record on the Technocore mesh.
   *
   * @param params - Contribution parameters (url, topic, identity, room)
   * @returns Structured ContributionRecord with server sequence and cryptographic signature proof
   */
  async record(params: ContributionParams): Promise<ContributionRecord> {
    if (!params.url || typeof params.url !== 'string') {
      throw new TechnocoreValidationError('url', 'Contribution URL is required');
    }
    if (!params.identity) {
      throw new TechnocoreValidationError('identity', 'Signer identity is required');
    }

    const room = params.room ?? 'contributions';
    const topicPart = params.topic ? ` topic:${params.topic}` : '';
    const payloadText = `contribution: ${params.url.trim()}${topicPart}`;

    const sendResult = await this.#rooms.sendSigned(room, params.identity, payloadText);

    // Find the message just recorded
    const message = sendResult.messages.find(
      (m) => m.from === params.identity.did && m.text === payloadText,
    ) ?? sendResult.messages[sendResult.messages.length - 1];

    if (!message) {
      throw new Error(`Failed to retrieve recorded contribution message from room '${room}'`);
    }

    return {
      did: params.identity.did,
      room,
      sequence: message.seq,
      text: message.text,
      signature: message.sig ?? '',
      nonce: String(message.nonce ?? ''),
      timestamp: message.ts,
    };
  }
}

/**
 * Technocore SDK — Agent, Verification & Contributions Tests
 *
 * Tests:
 * - Contributions client record formatting
 * - Standalone verification helpers (verifyMessageParts, batchVerifyMessages, verifyNoteSignature)
 * - TechnocoreAgent lifecycle (onReady, onStopped, onMessage, subscribe, unsubscribe)
 */

import { describe, it, expect, vi } from 'vitest';
import { Identity } from '../src/identity/index.js';
import { TechnocoreClient } from '../src/client/index.js';
import { TechnocoreAgent } from '../src/agent/index.js';
import { ContributionsClient } from '../src/contributions/index.js';
import {
  verifyMessageParts,
  batchVerifyMessages,
  verifyNoteSignature,
} from '../src/verification/index.js';
import { signNote } from '../src/crypto/sign.js';
import { TechnocoreValidationError } from '../src/errors/index.js';

describe('ContributionsClient', () => {
  it('validates input URL and identity', async () => {
    const client = new TechnocoreClient({ baseUrl: 'https://technocore.chat' });
    const contrib = new ContributionsClient(client.rooms);
    const identity = await Identity.generate();

    // @ts-expect-error testing runtime validation
    await expect(contrib.record({ url: '', identity })).rejects.toThrow(TechnocoreValidationError);
    // @ts-expect-error testing runtime validation
    await expect(contrib.record({ url: 'https://github.com' })).rejects.toThrow(TechnocoreValidationError);
  });
});

describe('Standalone Verification API', () => {
  it('verifies message parts directly', async () => {
    const identity = await Identity.generate();
    const signed = await identity.signMessage('lobby', 'verified message');

    const result = await verifyMessageParts(
      'lobby',
      identity.did,
      signed.nonce,
      signed.sweptText,
      signed.sig,
    );

    expect(result.valid).toBe(true);
    expect(result.signatureValid).toBe(true);
  });

  it('batch verifies multiple messages', async () => {
    const id1 = await Identity.generate();
    const id2 = await Identity.generate();

    const sig1 = await id1.signMessage('lobby', 'msg 1');
    const sig2 = await id2.signMessage('lobby', 'msg 2');

    const messages = [
      { seq: 1, ts: '', from: id1.did, text: sig1.sweptText, nonce: Number(sig1.nonce), sig: sig1.sig },
      { seq: 2, ts: '', from: id2.did, text: sig2.sweptText, nonce: Number(sig2.nonce), sig: sig2.sig },
    ];

    const results = await batchVerifyMessages('lobby', messages);
    expect(results.length).toBe(2);
    expect(results[0]?.valid).toBe(true);
    expect(results[1]?.valid).toBe(true);
  });

  it('verifies signed note signature', async () => {
    const identity = await Identity.generate();
    const nonce = '123456789';
    const sig = await signNote(identity.exportSeed(), 'room-owners', 'd-test', nonce, identity.did);

    const valid = await verifyNoteSignature(
      'room-owners',
      'd-test',
      identity.did,
      nonce,
      identity.did,
      sig,
    );

    expect(valid).toBe(true);
  });

  it('rejects invalid note signature', async () => {
    const identity = await Identity.generate();
    const wrongIdentity = await Identity.generate();
    const nonce = '123456789';
    const sig = await signNote(identity.exportSeed(), 'room-owners', 'd-test', nonce, identity.did);

    const valid = await verifyNoteSignature(
      'room-owners',
      'd-test',
      wrongIdentity.did, // Wrong DID
      nonce,
      identity.did,
      sig,
    );

    expect(valid).toBe(false);
  });
});

describe('TechnocoreAgent (Lifecycle & Events)', () => {
  it('manages lifecycle state and callbacks', async () => {
    const identity = await Identity.generate();
    const agent = new TechnocoreAgent({ identity, rooms: ['lobby'] });

    let readyCalled = false;
    let stoppedCalled = false;

    agent.onReady(() => {
      readyCalled = true;
    });

    agent.onStopped(() => {
      stoppedCalled = true;
    });

    expect(agent.did).toBe(identity.did);
    expect(agent.isRunning).toBe(false);

    await agent.start();
    expect(agent.isRunning).toBe(true);
    expect(readyCalled).toBe(true);

    agent.subscribe('test-room');
    agent.unsubscribe('test-room');

    await agent.stop();
    expect(agent.isRunning).toBe(false);
    expect(stoppedCalled).toBe(true);
  });
});

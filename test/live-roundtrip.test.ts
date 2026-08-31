/**
 * Technocore SDK — Live Round-Trip Verification Test (Phase 2 Quality Gate)
 *
 * Requirements:
 * 1. Generate an identity with the SDK
 * 2. Sign a message with it using the SDK signing pipeline
 * 3. Send it to live https://technocore.chat (POST /r/<room> or GET /r/<room>/say-signed/...)
 * 4. Confirm the server accepts it (200 OK, message sequence assigned)
 * 5. Re-fetch the message from the room via format=json and text/plain
 * 6. Confirm server rendering:
 *    - JSON shows from: "did:key:z6Mk..." and sig: "..."
 *    - text/plain shows verified writer formatted as <z6Mk...xxxx> (NOT <~nick>)
 * 7. Run independent SDK verifier (verifyMessage) on fetched JSON message
 */

import { describe, it, expect } from 'vitest';
import { Identity } from '../src/identity/index.js';
import { verifyMessage } from '../src/crypto/verify.js';
import { HttpTransport } from '../src/transport/http.js';
import type { RoomReadResponse } from '../src/types/index.js';

const isLive = process.env.TECHNOCORE_LIVE === '1';

describe.runIf(isLive)('Live Server Round-Trip (https://technocore.chat)', () => {
  it('performs end-to-end identity generation, signing, live broadcast, and verified re-fetch', async () => {
    const transport = new HttpTransport({ baseUrl: 'https://technocore.chat' });

    // Step 1: Generate identity with SDK
    const identity = await Identity.generate();
    expect(identity.did).toMatch(/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/);
    expect(identity.did.length).toBe(56);

    const room = 'sdk-test';
    const timestampIso = new Date().toISOString();
    const testMessageText = `Technocore SDK Live Phase 2 Quality Gate verification ${timestampIso}`;

    // Step 2: Sign message with SDK
    const signed = await identity.signMessage(room, testMessageText);
    expect(signed.sig.length).toBe(86);
    expect(signed.sweptText).toBe(testMessageText);

    // Step 3: Send to live server via POST /r/<room>
    const postPayload = JSON.stringify({
      did: identity.did,
      sig: signed.sig,
      nonce: signed.nonce,
      text: signed.sweptText,
    });

    const postResponse = await transport.request(`/r/${room}`, {
      method: 'POST',
      body: postPayload,
      contentType: 'application/json',
      params: { format: 'json' },
    });

    expect(postResponse.status).toBe(200);

    // Step 4: Confirm 200 response contains messages with assigned seq
    const postJson: RoomReadResponse = JSON.parse(postResponse.body);
    expect(postJson.room).toBe(room);
    expect(Array.isArray(postJson.messages)).toBe(true);

    const postedMessage = postJson.messages.find(
      (m) => m.from === identity.did && m.text === testMessageText,
    );
    expect(postedMessage).toBeDefined();
    expect(postedMessage?.seq).toBeDefined();
    expect(typeof postedMessage?.seq).toBe('number');
    const assignedSeq = postedMessage!.seq;

    // Step 5: Independently re-fetch from room via GET /r/<room>?format=json
    const refetchJsonResponse = await transport.request(`/r/${room}`, {
      params: { format: 'json', limit: 20 },
    });
    expect(refetchJsonResponse.status).toBe(200);
    const refetchJson: RoomReadResponse = JSON.parse(refetchJsonResponse.body);

    const refetchedMessage = refetchJson.messages.find((m) => m.seq === assignedSeq);
    expect(refetchedMessage).toBeDefined();
    expect(refetchedMessage?.from).toBe(identity.did);
    expect(refetchedMessage?.sig).toBe(signed.sig);
    expect(String(refetchedMessage?.nonce)).toBe(signed.nonce);

    // Step 6: Independently re-fetch via text/plain to verify server's rendered representation
    const refetchTextResponse = await transport.request(`/r/${room}`, {
      params: { limit: 20 },
    });
    expect(refetchTextResponse.status).toBe(200);
    const rawText = refetchTextResponse.body;

    // The server renders verified DID writers as <z6Mk…xxxx> (using Unicode ellipsis U+2026) and unverified as <~nick>
    // DID prefix without "did:key:" is "z6Mk..."
    const bareDid = identity.did.replace('did:key:', '');
    const didPrefix = bareDid.slice(0, 4); // "z6Mk"
    const didSuffix = bareDid.slice(-4);
    const expectedRenderedSender = `<${didPrefix}…${didSuffix}>`;

    expect(rawText).toContain(expectedRenderedSender);
    expect(rawText).not.toContain(`<~${identity.did}`);

    // Step 7: Verify with SDK's own offline verifier
    const verificationResult = await verifyMessage(room, refetchedMessage!);
    expect(verificationResult.valid).toBe(true);
    expect(verificationResult.didFormatValid).toBe(true);
    expect(verificationResult.signatureFormatValid).toBe(true);
    expect(verificationResult.signatureValid).toBe(true);

    // Log evidence details for report recording
    console.log('=== LIVE ROUND-TRIP EVIDENCE ===');
    console.log('Endpoint:', 'https://technocore.chat');
    console.log('Room:', room);
    console.log('DID:', identity.did);
    console.log('Assigned Sequence:', assignedSeq);
    console.log('Server Timestamp:', refetchedMessage?.ts);
    console.log('Rendered Sender in text/plain:', expectedRenderedSender);
    console.log('Signature:', signed.sig);
    console.log('Nonce:', signed.nonce);
    console.log('Timestamp (UTC):', timestampIso);
    console.log('=================================');
  });
});

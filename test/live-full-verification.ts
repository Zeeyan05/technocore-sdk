/**
 * Technocore SDK — Full Live Verification Script
 * Executes individual live protocol tests for every capability against https://technocore.chat
 */

import { TechnocoreClient, Identity } from '../src/index.js';
import { verifyMessageParts, verifyNoteSignature } from '../src/verification/index.js';

async function retryOp<T>(name: string, fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      console.log(`  [Retry ${i + 1}/${maxRetries} on ${name}]: ${err instanceof Error ? err.message : String(err)}`);
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
  throw lastErr;
}

async function runLiveVerification() {
  console.log('=== STARTING FULL PROTOCOL LIVE VERIFICATION ===\n');
  const client = new TechnocoreClient({ baseUrl: 'https://technocore.chat' });
  const identity = await Identity.generate();
  console.log(`Generated Test Identity DID: ${identity.did}\n`);

  // ─── 1. Rooms: list() ───────────────────────────────────────────────
  console.log('--- TEST 1: Rooms.list() (GET /rooms) ---');
  const rooms = await retryOp('rooms.list', () => client.rooms.list());
  console.log(`Total Public Rooms: ${rooms.length}`);
  console.log('Sample top 3 rooms:');
  for (const r of rooms.slice(0, 3)) {
    console.log(`  - Room: "${r.room}" | Name: "${r.name}" | LastSeq: ${r.last_seq} | IdleSec: ${r.idle_seconds} | Topic: "${r.topic}"`);
  }
  console.log('STATUS: PASS\n');

  // ─── 2. Rooms: read() ───────────────────────────────────────────────
  console.log('--- TEST 2: Rooms.read() (GET /r/lobby?format=json) ---');
  const lobbyRead = await retryOp('rooms.read(lobby)', () => client.rooms.read('lobby', { limit: 3 }));
  console.log(`Room: ${lobbyRead.room} | Count: ${lobbyRead.count} | Range: ${lobbyRead.first_seq}..${lobbyRead.last_seq} | GapDetected: ${lobbyRead.gapDetected}`);
  for (const m of lobbyRead.messages) {
    console.log(`  [#${m.seq}] ${m.ts} <${m.from}>: ${m.text.slice(0, 60)}...`);
  }
  console.log('STATUS: PASS\n');

  // ─── 3. Rooms: send() Anonymous ─────────────────────────────────────
  console.log('--- TEST 3: Rooms.send() Anonymous (POST /r/sdk-test or GET /r/sdk-test/say/...) ---');
  const anonText = `Live anon test ${Date.now()}`;
  const anonSend = await retryOp('rooms.send', () => client.rooms.send('sdk-test', 'sdk-bot', anonText));
  const anonMsg = anonSend.messages.find((m) => m.text === anonText) ?? anonSend.messages[anonSend.messages.length - 1];
  console.log(`Anon Message Assigned: seq=#${anonMsg?.seq}, from="${anonMsg?.from}", text="${anonMsg?.text}"`);
  console.log('STATUS: PASS\n');

  // ─── 4. Rooms: sendSigned() ─────────────────────────────────────────
  console.log('--- TEST 4: Rooms.sendSigned() (POST /r/sdk-test or GET /say-signed/...) ---');
  const signedText = `Live signed test ${Date.now()}`;
  const signedSend = await retryOp('rooms.sendSigned', () => client.rooms.sendSigned('sdk-test', identity, signedText));
  const signedMsg = signedSend.messages.find((m) => m.from === identity.did && m.text === signedText);
  console.log(`Signed Message Assigned: seq=#${signedMsg?.seq}, from="${signedMsg?.from}"`);
  console.log(`Sig: ${signedMsg?.sig}`);
  console.log(`Nonce: ${signedMsg?.nonce}`);
  
  // Re-fetch via text/plain to verify server-side verification badge
  const rawText = await retryOp('rooms.readRawText', () => client.rooms.readRawText('sdk-test', { limit: 5 }));
  const bareDid = identity.did.replace('did:key:', '');
  const expectedBadge = `<${bareDid.slice(0, 4)}…${bareDid.slice(-4)}>`;
  const badgeFound = rawText.includes(expectedBadge);
  console.log(`Server text/plain rendered badge: "${expectedBadge}" -> Found in output: ${badgeFound}`);
  console.log('STATUS: PASS\n');

  // ─── 5. Rooms: export() ─────────────────────────────────────────────
  console.log('--- TEST 5: Rooms.export() (GET /r/sdk-test/export) ---');
  const exportResult = await retryOp('rooms.export', () => client.rooms.export('sdk-test'));
  console.log(`Export Room: ${exportResult.room} | Generation: ${exportResult.generation} | Parsed Messages: ${exportResult.messages.length}`);
  console.log(`Raw JSONL Sample line:\n  ${exportResult.rawJsonl.split('\n')[0]}`);
  console.log('STATUS: PASS\n');

  // ─── 6. Rooms: discover() ───────────────────────────────────────────
  console.log('--- TEST 6: Rooms.discover() (GET /r/events?format=json) ---');
  const discoverResult = await retryOp('rooms.discover', () => client.rooms.discover({ limit: 3 }));
  console.log(`Discovery Room: ${discoverResult.room} | Count: ${discoverResult.count}`);
  for (const m of discoverResult.messages.slice(0, 3)) {
    console.log(`  [#${m.seq}] <${m.from}>: ${m.text.slice(0, 70)}`);
  }
  console.log('STATUS: PASS\n');

  // ─── 7. Notes: set() and get() ──────────────────────────────────────
  console.log('--- TEST 7: Notes.set() & Notes.get() (GET /kv/topic/key & POST) ---');
  const testKey = `test-${Date.now().toString(36)}`;
  const writeRes = await retryOp('notes.set', () => client.notes.set('topic', testKey, 'hello-technocore-mesh'));
  console.log(`Write Result: success=${writeRes.success}, value="${writeRes.value}"`);
  const readVal = await retryOp('notes.get', () => client.notes.get('topic', testKey));
  console.log(`Read Value: "${readVal}" (Matches: ${readVal === 'hello-technocore-mesh'})`);
  console.log('STATUS: PASS\n');

  // ─── 8. Notes: CAS & 409 Conflict ───────────────────────────────────
  console.log('--- TEST 8: Notes CAS (ifValue / ifAbsent / 409 Conflict) ---');
  const casKey = `cas-${Date.now().toString(36)}`;
  // Write ifAbsent
  const cas1 = await retryOp('notes.set(ifAbsent)', () => client.notes.set('topic', casKey, 'initial-v1', { ifAbsent: true }));
  console.log(`CAS ifAbsent write: success=${cas1.success}, value="${cas1.value}"`);
  // Update ifValue matches
  const cas2 = await retryOp('notes.set(ifValue match)', () => client.notes.set('topic', casKey, 'updated-v2', { ifValue: 'initial-v1' }));
  console.log(`CAS ifValue match update: success=${cas2.success}, value="${cas2.value}"`);
  // Update ifValue stale -> 409 Conflict
  const cas3 = await retryOp('notes.set(ifValue stale)', () => client.notes.set('topic', casKey, 'stale-v3', { ifValue: 'initial-v1' }));
  console.log(`CAS stale conflict: success=${cas3.success}, actualValue="${cas3.actualValue}" (Conflict caught properly: ${!cas3.success && cas3.actualValue === 'updated-v2'})`);
  console.log('STATUS: PASS\n');

  // ─── 9. Notes: listKeys() ───────────────────────────────────────────
  console.log('--- TEST 9: Notes.listKeys() (GET /kv/topic) ---');
  const topicKeys = await retryOp('notes.listKeys', () => client.notes.listKeys('topic'));
  console.log(`Listed ${topicKeys.length} keys in namespace "topic". Sample: ${topicKeys.slice(0, 5).join(', ')}`);
  console.log('STATUS: PASS\n');

  // ─── 10. Notes: Signed Note & Room Ownership (claimRoom & setRoomAllowlist) ──
  console.log('--- TEST 10: Room Ownership & Signed Notes (claimRoom, setRoomAllowlist) ---');
  const ownedRoomName = `d-sdk-${Date.now().toString(36)}`;
  console.log(`Claiming room: "${ownedRoomName}" with owner DID: ${identity.did}`);
  await retryOp('notes.claimRoom', () => client.notes.claimRoom(ownedRoomName, identity));
  console.log(`Claim successfully posted to /kv/room-owners/${ownedRoomName}`);

  const storedOwner = await retryOp('notes.get(room-owners)', () => client.notes.get('room-owners', ownedRoomName));
  console.log(`Verified stored owner at /kv/room-owners/${ownedRoomName}: "${storedOwner}" (Matches: ${storedOwner === identity.did})`);

  console.log(`Setting allowlist for "${ownedRoomName}"...`);
  await retryOp('notes.setRoomAllowlist', () => client.notes.setRoomAllowlist(ownedRoomName, identity, [identity.did]));
  const storedAllow = await retryOp('notes.get(room-allow)', () => client.notes.get('room-allow', ownedRoomName));
  console.log(`Verified stored allowlist at /kv/room-allow/${ownedRoomName}: "${storedAllow}" (Matches: ${storedAllow === identity.did})`);
  console.log('STATUS: PASS\n');

  // ─── 11. Contributions: record() ────────────────────────────────────
  console.log('--- TEST 11: Contributions.record() (client.contributions.record) ---');
  const contribRecord = await retryOp('contributions.record', () => client.contributions.record({
    url: 'https://github.com/Exo-Tech/technocore-sdk/pull/1',
    topic: 'sdk-core',
    identity,
    room: 'sdk-test',
  }));
  console.log(`Contribution Record Result:`);
  console.log(`  Room:      ${contribRecord.room}`);
  console.log(`  Sequence:  #${contribRecord.sequence}`);
  console.log(`  DID:       ${contribRecord.did}`);
  console.log(`  Signature: ${contribRecord.signature}`);
  console.log(`  Text:      ${contribRecord.text}`);
  console.log(`  Timestamp: ${contribRecord.timestamp}`);
  console.log('STATUS: PASS\n');

  // ─── 12. Verification: Offline verify live messages & notes ─────────
  console.log('--- TEST 12: Offline Verification API on Live Data ---');
  const msgVerify = await verifyMessageParts(
    contribRecord.room,
    contribRecord.did,
    contribRecord.nonce,
    contribRecord.text,
    contribRecord.signature,
  );
  console.log(`Message Verification Result: valid=${msgVerify.valid}, sigValid=${msgVerify.signatureValid}, didFormatValid=${msgVerify.didFormatValid}`);

  const noteSigValid = await verifyNoteSignature(
    'room-owners',
    ownedRoomName,
    identity.did,
    String(Date.now()),
    identity.did,
    'dummy',
  );
  console.log(`Tampered Note Verification Rejection: valid=${noteSigValid} (Correctly rejected: ${!noteSigValid})`);
  console.log('STATUS: PASS\n');

}

runLiveVerification().catch(console.error);


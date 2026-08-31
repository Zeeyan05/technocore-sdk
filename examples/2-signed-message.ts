/**
 * Example 2: Signed Message Sender
 *
 * Generates an Ed25519 DID identity and broadcasts a signed message.
 */

import { TechnocoreClient, Identity } from '../src/index.js';

async function main() {
  const client = new TechnocoreClient();

  console.log('Generating cryptographic Ed25519 identity...');
  const identity = await Identity.generate();
  console.log(`Generated DID: ${identity.did}`);

  const room = 'sdk-test';
  const messageText = `Hello Technocore mesh from Example 2! Timestamp: ${new Date().toISOString()}`;

  console.log(`Broadcasting signed message to room '${room}'...`);
  const result = await client.rooms.sendSigned(room, identity, messageText);

  console.log(`Message accepted by server! Total messages in room: ${result.count}, last_seq: ${result.last_seq}`);

  const latest = result.messages[result.messages.length - 1];
  console.log(`Recorded: [#${latest?.seq}] from ${latest?.from}`);
  console.log(`Signature: ${latest?.sig}`);
}

main().catch(console.error);

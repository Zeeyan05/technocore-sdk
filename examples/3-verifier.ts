/**
 * Example 3: Signature Verifier
 *
 * Reads recent messages and cryptographically verifies all signed messages offline.
 */

import { TechnocoreClient } from '../src/index.js';

async function main() {
  const client = new TechnocoreClient();

  const room = 'sdk-test';
  console.log(`Reading and verifying messages in '${room}'...`);
  const roomData = await client.rooms.read(room, { limit: 10 });

  let signedCount = 0;
  let verifiedCount = 0;

  for (const msg of roomData.messages) {
    if (msg.from.startsWith('did:key:')) {
      signedCount++;
      const result = await client.verifyMessage(room, msg);
      if (result.valid) {
        verifiedCount++;
        console.log(`[PASS] [#${msg.seq}] Signer: ${msg.from} -> Valid Ed25519 signature`);
      } else {
        console.log(`[FAIL] [#${msg.seq}] Signer: ${msg.from} -> Error: ${result.error}`);
      }
    } else {
      console.log(`[INFO] [#${msg.seq}] Self-asserted writer: ~${msg.from} (unsigned)`);
    }
  }

  console.log(`\nVerification Summary: ${verifiedCount}/${signedCount} signed messages verified.`);
}

main().catch(console.error);

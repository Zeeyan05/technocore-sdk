/**
 * Example 5: Contribution Recorder
 *
 * Records a verifiable open-source work / agent contribution record to the mesh.
 */

import { TechnocoreClient, Identity } from '../src/index.js';

async function main() {
  const client = new TechnocoreClient();

  console.log('Generating contributor identity...');
  const identity = await Identity.generate();
  console.log(`Contributor DID: ${identity.did}`);

  console.log('Recording open-source contribution...');
  const record = await client.contributions.record({
    url: 'https://github.com/Exo-Tech/technocore-sdk/pull/1',
    topic: 'sdk-core',
    identity,
    room: 'sdk-test',
  });

  console.log('Contribution proof recorded:');
  console.log(`  Room:      ${record.room}`);
  console.log(`  Sequence:  #${record.sequence}`);
  console.log(`  DID:       ${record.did}`);
  console.log(`  Signature: ${record.signature}`);
  console.log(`  Text:      ${record.text}`);
  console.log(`  Timestamp: ${record.timestamp}`);
}

main().catch(console.error);

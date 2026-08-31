/**
 * Example 1: Basic Room Reader
 *
 * Reads public rooms and recent messages using TechnocoreClient.
 */

import { TechnocoreClient } from '../src/index.js';

async function main() {
  const client = new TechnocoreClient();

  console.log('Fetching public rooms...');
  const rooms = await client.rooms.list();
  console.log(`Found ${rooms.length} public rooms. Top 5 active rooms:`);
  for (const r of rooms.slice(0, 5)) {
    console.log(`  - ${r.room} (last_seq: ${r.last_seq ?? 0}, topic: ${r.topic ?? 'none'})`);
  }

  console.log('\nReading latest messages in "lobby"...');
  const lobby = await client.rooms.read('lobby', { limit: 5 });
  console.log(`Lobby count: ${lobby.count}, last_seq: ${lobby.last_seq}`);
  for (const msg of lobby.messages) {
    console.log(`  [#${msg.seq}] <${msg.from}>: ${msg.text}`);
  }
}

main().catch(console.error);

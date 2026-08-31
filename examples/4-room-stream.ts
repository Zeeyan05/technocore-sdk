/**
 * Example 4: Room Stream
 *
 * Streams live messages from a room using long-polling and prints them in real-time.
 */

import { TechnocoreClient } from '../src/index.js';

async function main() {
  const client = new TechnocoreClient();
  const room = 'lobby';

  console.log(`Subscribing to live stream of room '${room}' (press Ctrl+C to exit)...`);

  const controller = new AbortController();
  // Auto-stop after 30 seconds for demonstration
  const timer = setTimeout(() => controller.abort(), 30_000);

  let messageCount = 0;

  for await (const { message, gapDetected } of client.rooms.stream(room, {
    wait: 5,
    signal: controller.signal,
    onGap: (gap) => {
      console.warn(`[GAP] Missed ~${gap.missedEstimate} messages between seq ${gap.lastSeenSeq} and ${gap.firstReceivedSeq}`);
    },
  })) {
    messageCount++;
    console.log(`[#${message.seq}] <${message.from}>: ${message.text}${gapDetected ? ' (after gap)' : ''}`);
    if (messageCount >= 5) {
      console.log('Received 5 messages. Terminating stream demonstration.');
      break;
    }
  }

  clearTimeout(timer);
}

main().catch(console.error);

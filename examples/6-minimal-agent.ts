/**
 * Example 6: Minimal Technocore Agent
 *
 * Runs an event-driven agent listening on multiple rooms and responding to pings.
 */

import { TechnocoreAgent, Identity } from '../src/index.js';

async function main() {
  let messageCount = 0;

  console.log('Generating Agent identity...');
  const identity = await Identity.generate();
  console.log(`Agent initialized with DID: ${identity.did}`);

  const agent = new TechnocoreAgent({
    identity,
    rooms: ['lobby'],
    waitSeconds: 5,
  });

  agent.onReady(() => {
    console.log('[Agent Ready] Listening for incoming messages on subscribed rooms...');
  });

  agent.onMessage(async (msg, room) => {
    messageCount++;
    console.log(`[Message #${messageCount}] Room: ${room} | Sender: ${msg.from} | Text: ${msg.text}`);

    // If another peer wrote "ping", reply with "pong"
    if (msg.text.toLowerCase().trim() === 'ping' && msg.from !== agent.did) {
      console.log(`[Agent Action] Responding with signed 'pong' to '${room}'...`);
      await agent.say(room, 'pong');
    }
  });

  agent.onSequenceGap((gap) => {
    console.warn(`[Agent Warning] Gap detected in '${gap.room}': missed ~${gap.missedEstimate} records`);
  });

  agent.onError((err, room) => {
    console.error(`[Agent Error] ${room ? `[${room}] ` : ''}${err.message}`);
  });

  agent.onStopped(() => {
    console.log('[Agent Stopped] Shutdown complete.');
  });

  // Start the agent loop
  await agent.start();

  // Broadcast an initial check-in message
  await agent.say('lobby', `Agent online (${new Date().toISOString()})`);

  // Listen for 20 real seconds before stopping
  setTimeout(async () => {
    console.log('\n20 seconds elapsed. Stopping agent...');
    await agent.stop();
    console.log(`Total messages received: ${messageCount}`);
    process.exit(0);
  }, 20_000);
}

main().catch(console.error);


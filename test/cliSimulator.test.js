import test from 'node:test';
import assert from 'node:assert/strict';
import { createCliSimulator } from '../src/adapters/cliSimulator.js';

test('CLI simulator runs multi-user, multi-channel session and ice bath button flow', async () => {
  const lines = [];
  const sim = createCliSimulator({
    speedFactor: 3600, // 360s cook finishes in 100ms, 120s ice bath finishes in ~33ms
    useColor: false,
    writeLine: (line) => lines.push(line),
  });

  sim.processLine('/egg soft');
  sim.processLine('/user bob');
  sim.processLine('/egg hard');
  sim.processLine('/egg status');
  sim.processLine('/channel breakfast');
  sim.processLine('/egg medium');
  sim.processLine('/channel kitchen');
  sim.processLine('/user alice');

  const combinedBefore = lines.join('\n');
  assert.match(combinedBefore, /Soft egg timer started \(06:00\)/);
  assert.match(combinedBefore, /Hard egg timer started \(11:00\)/);
  assert.match(combinedBefore, /Other active timers in this channel \(1\)/);

  // Wait for alice's soft egg to finish cooking (100ms at 3600x).
  await new Promise((r) => setTimeout(r, 150));
  assert.match(lines.join('\n'), /Soft egg cooking complete!/);
  assert.match(lines.join('\n'), /Start 2:00 Ice Bath/);

  // Click button 1 to start the separate 2:00 ice bath.
  sim.processLine('/click 1');
  assert.match(lines.join('\n'), /Ice bath started \(02:00\)/);

  // Wait for ice bath completion (~33ms at 3600x).
  await new Promise((r) => setTimeout(r, 80));
  assert.match(lines.join('\n'), /Ice bath complete — egg, exactly\./);

  const quit = sim.processLine('/quit');
  assert.equal(quit.exit, true);
});

test('CLI simulator clears lastActions when switching user or channel', () => {
  const lines = [];
  const sim = createCliSimulator({
    useColor: false,
    writeLine: (line) => lines.push(line),
  });

  sim.processLine('/egg soft');
  sim.processLine('/user bob');
  sim.processLine('/egg hard');
  sim.processLine('/channel lounge');
  sim.processLine('/click 2');

  // Bob's timer in #kitchen must remain intact because switching channel cleared stale buttons.
  assert.ok(sim.engine.getStatus({ platform: 'cli', channelId: 'kitchen', userId: 'bob' }).own);
  assert.match(lines.join('\n'), /No matching button in the current user\/channel scope/);

  sim.processLine('/quit');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyAslNumber } from '../src/views/module_hand/utils/aslNumbers.js';

function makeHand({ thumbExtended, index, middle, ring, pinky, mirror = false, scale = 1 }) {
  const pts = new Array(21);
  const x = (val) => (mirror ? 1 - val * scale : val * scale);
  const y = (val) => val * scale;

  // Wrist & palm MCPs
  pts[0] = { x: x(0.5), y: y(0.85) };
  pts[1] = { x: x(0.42), y: y(0.76) };
  pts[2] = { x: x(0.38), y: y(0.68) };
  pts[5] = { x: x(0.40), y: y(0.55) };
  pts[9] = { x: x(0.48), y: y(0.53) };
  pts[13] = { x: x(0.56), y: y(0.55) };
  pts[17] = { x: x(0.63), y: y(0.58) };

  if (thumbExtended) {
    pts[3] = { x: x(0.28), y: y(0.60) };
    pts[4] = { x: x(0.18), y: y(0.53) };
  } else {
    // Tucked across palm toward middle/ring MCP
    pts[3] = { x: x(0.45), y: y(0.64) };
    pts[4] = { x: x(0.52), y: y(0.60) };
  }

  function setFinger(mcpIdx, baseX, baseY, extended) {
    if (extended) {
      pts[mcpIdx + 1] = { x: x(baseX), y: y(baseY - 0.12) };
      pts[mcpIdx + 2] = { x: x(baseX), y: y(baseY - 0.21) };
      pts[mcpIdx + 3] = { x: x(baseX), y: y(baseY - 0.29) };
    } else {
      pts[mcpIdx + 1] = { x: x(baseX), y: y(baseY - 0.05) };
      pts[mcpIdx + 2] = { x: x(baseX), y: y(baseY + 0.04) };
      pts[mcpIdx + 3] = { x: x(baseX), y: y(baseY + 0.08) };
    }
  }

  setFinger(5, 0.40, 0.55, index);
  setFinger(9, 0.48, 0.53, middle);
  setFinger(13, 0.56, 0.55, ring);
  setFinger(17, 0.63, 0.58, pinky);
  return pts;
}

test('classifyAslNumber recognizes static ASL numbers 1 through 5', () => {
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: false, index: true, middle: false, ring: false, pinky: false })), 1);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: false, index: true, middle: true, ring: false, pinky: false })), 2);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: true, index: true, middle: true, ring: false, pinky: false })), 3);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: false, index: true, middle: true, ring: true, pinky: true })), 4);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: true, index: true, middle: true, ring: true, pinky: true })), 5);
});

test('classifyAslNumber handles mirrored hands and rejects closed fists or invalid data', () => {
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: true, index: true, middle: true, ring: false, pinky: false, mirror: true, scale: 0.7 })), 3);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: false, index: true, middle: true, ring: true, pinky: true, mirror: true })), 4);
  assert.equal(classifyAslNumber(makeHand({ thumbExtended: false, index: false, middle: false, ring: false, pinky: false })), null);
  assert.equal(classifyAslNumber(null), null);
  assert.equal(classifyAslNumber([]), null);
});


import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BrowserGestureClassifier,
  classifyAslAlphabet,
  classifyAslFrame,
  classifyAslWord,
} from '../src/views/module_hand/utils/aslClassifier.js';
import { classifyAslDigit } from '../src/views/module_hand/utils/aslNumbers.js';

function createBaseHand({
  thumb = 'tucked',
  index = 'curled',
  middle = 'curled',
  ring = 'curled',
  pinky = 'curled',
  dx = 0,
  dy = 0,
  spreadIndexMiddle = 0.08,
  orientation = 'up',
} = {}) {
  const pts = new Array(21);

  const wrist = { x: 0.5 + dx, y: (orientation === 'down' ? 0.24 : 0.8) + dy };
  pts[0] = wrist;

  const shift = (x, y) => ({ x: x + dx, y: y + dy });

  pts[5] = shift(0.42, 0.54);
  pts[9] = shift(0.50, 0.52);
  pts[13] = shift(0.58, 0.54);
  pts[17] = shift(0.65, 0.57);

  pts[1] = shift(0.43, orientation === 'down' ? 0.34 : 0.72);
  pts[2] = shift(0.39, orientation === 'down' ? 0.43 : 0.65);

  if (thumb === 'extended') {
    pts[3] = shift(0.28, 0.57);
    pts[4] = shift(0.18, 0.50);
  } else if (thumb === 'a-side') {
    pts[3] = shift(0.37, 0.55);
    pts[4] = shift(0.37, 0.45);
  } else if (thumb === 'touch-index') {
    pts[3] = shift(0.40, 0.55);
    pts[4] = shift(0.42, 0.46);
  } else if (thumb === 'touch-middle') {
    pts[3] = shift(0.44, 0.55);
    pts[4] = shift(0.50, 0.46);
  } else if (thumb === 'touch-ring') {
    pts[3] = shift(0.48, 0.56);
    pts[4] = shift(0.57, 0.48);
  } else if (thumb === 'touch-pinky') {
    pts[3] = shift(0.52, 0.57);
    pts[4] = shift(0.64, 0.50);
  } else if (thumb === 'o-tip') {
    pts[3] = shift(0.37, 0.52);
    pts[4] = shift(0.42, 0.44);
  } else if (thumb === 'c-open') {
    pts[3] = shift(0.32, 0.60);
    pts[4] = shift(0.28, 0.55);
  } else if (thumb === 'k-bridge') {
    pts[3] = shift(0.43, 0.54);
    pts[4] = shift(0.46, 0.42);
  } else if (thumb === 't-slot') {
    pts[3] = shift(0.42, 0.56);
    pts[4] = shift(0.48, 0.50);
  } else if (thumb === 'n-slot') {
    pts[3] = shift(0.45, 0.57);
    pts[4] = shift(0.57, 0.52);
  } else if (thumb === 'm-slot') {
    pts[3] = shift(0.50, 0.58);
    pts[4] = shift(0.64, 0.54);
  } else if (thumb === 'e-low') {
    pts[3] = shift(0.45, 0.65);
    pts[4] = shift(0.52, 0.64);
  } else {
    // s-across / tucked
    pts[3] = shift(0.45, 0.60);
    pts[4] = shift(0.53, 0.58);
  }

  function placeFinger(mcpIdx, baseX, baseY, mode, xTipOffset = 0) {
    if (mode === 'extended') {
      if (orientation === 'sideways') {
        pts[mcpIdx + 1] = shift(baseX + 0.12, baseY);
        pts[mcpIdx + 2] = shift(baseX + 0.21, baseY);
        pts[mcpIdx + 3] = shift(baseX + 0.29, baseY);
      } else if (orientation === 'down') {
        pts[mcpIdx + 1] = shift(baseX, baseY + 0.12);
        pts[mcpIdx + 2] = shift(baseX, baseY + 0.21);
        pts[mcpIdx + 3] = shift(baseX, baseY + 0.29);
      } else {
        pts[mcpIdx + 1] = shift(baseX + xTipOffset * 0.3, baseY - 0.12);
        pts[mcpIdx + 2] = shift(baseX + xTipOffset * 0.7, baseY - 0.21);
        pts[mcpIdx + 3] = shift(baseX + xTipOffset, baseY - 0.29);
      }
    } else if (mode === 'hooked') {
      pts[mcpIdx + 1] = shift(baseX, baseY - 0.11);
      pts[mcpIdx + 2] = shift(baseX, baseY - 0.08);
      pts[mcpIdx + 3] = shift(baseX, baseY - 0.02);
    } else if (mode === 'curved') {
      pts[mcpIdx + 1] = shift(baseX - 0.01, baseY - 0.08);
      pts[mcpIdx + 2] = shift(baseX - 0.02, baseY - 0.12);
      pts[mcpIdx + 3] = shift(baseX - 0.02, baseY - 0.08);
    } else if (mode === 'touch') {
      pts[mcpIdx + 1] = shift(baseX, baseY - 0.07);
      pts[mcpIdx + 2] = shift(baseX, baseY - 0.05);
      pts[mcpIdx + 3] = shift(baseX, baseY - 0.04);
    } else {
      // curled toward wrist
      const dir = orientation === 'down' ? -1 : 1;
      pts[mcpIdx + 1] = shift(baseX, baseY - 0.04 * dir);
      pts[mcpIdx + 2] = shift(baseX, baseY + 0.04 * dir);
      pts[mcpIdx + 3] = shift(baseX, baseY + 0.08 * dir);
    }
  }

  const indexOffset = index === 'extended' && middle === 'extended' && spreadIndexMiddle < 0 ? 0.06 : 0;
  const middleOffset = index === 'extended' && middle === 'extended'
    ? (spreadIndexMiddle < 0 ? -0.06 : spreadIndexMiddle - 0.08)
    : 0;

  placeFinger(5, 0.42, 0.54, index, indexOffset);
  placeFinger(9, 0.50, 0.52, middle, middleOffset);
  placeFinger(13, 0.58, 0.54, ring);
  placeFinger(17, 0.65, 0.57, pinky);

  return pts;
}

test('classifyAslDigit recognizes all ASL digits 0 through 9', () => {
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'o-tip', index: 'curved', middle: 'curved', ring: 'curved', pinky: 'curved' })), 0);
  assert.equal(classifyAslDigit(createBaseHand({ index: 'extended' })), 1);
  assert.equal(classifyAslDigit(createBaseHand({ index: 'extended', middle: 'extended', spreadIndexMiddle: 0.14 })), 2);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'extended', index: 'extended', middle: 'extended' })), 3);
  assert.equal(classifyAslDigit(createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended' })), 4);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'extended', index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended' })), 5);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'touch-pinky', index: 'extended', middle: 'extended', ring: 'extended', pinky: 'touch' })), 6);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'touch-ring', index: 'extended', middle: 'extended', ring: 'touch', pinky: 'extended' })), 7);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'touch-middle', index: 'extended', middle: 'touch', ring: 'extended', pinky: 'extended' })), 8);
  assert.equal(classifyAslDigit(createBaseHand({ thumb: 'touch-index', index: 'touch', middle: 'extended', ring: 'extended', pinky: 'extended' })), 9);
});

test('classifyAslAlphabet recognizes static and dynamic ASL letters A through Z', () => {
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'a-side' })), 'A');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended' })), 'B');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'c-open', index: 'curved', middle: 'curved', ring: 'curved', pinky: 'curved' })), 'C');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended' })), 'D');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'e-low' })), 'E');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'touch-index', index: 'touch', middle: 'extended', ring: 'extended', pinky: 'extended' })), 'F');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', orientation: 'sideways' })), 'G');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', orientation: 'sideways' })), 'H');
  assert.equal(classifyAslAlphabet(createBaseHand({ pinky: 'extended' })), 'I');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'k-bridge', index: 'extended', middle: 'extended', spreadIndexMiddle: 0.14 })), 'K');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'extended', index: 'extended' })), 'L');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'm-slot' })), 'M');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'n-slot' })), 'N');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'o-tip', index: 'curved', middle: 'curved', ring: 'curved', pinky: 'curved' })), 'O');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', orientation: 'down' })), 'P');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', orientation: 'down' })), 'Q');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', spreadIndexMiddle: -0.06 })), 'R');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'tucked' })), 'S');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 't-slot' })), 'T');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', spreadIndexMiddle: 0.08 })), 'U');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', spreadIndexMiddle: 0.16 })), 'V');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended' })), 'W');
  assert.equal(classifyAslAlphabet(createBaseHand({ index: 'hooked' })), 'X');
  assert.equal(classifyAslAlphabet(createBaseHand({ thumb: 'extended', pinky: 'extended' })), 'Y');

  // Dynamic J (pinky hook downward + sideways)
  const jHistory = [
    { hands: [createBaseHand({ pinky: 'extended', dx: 0.0, dy: 0.0 })] },
    { hands: [createBaseHand({ pinky: 'extended', dx: 0.0, dy: 0.04 })] },
    { hands: [createBaseHand({ pinky: 'extended', dx: -0.02, dy: 0.08 })] },
    { hands: [createBaseHand({ pinky: 'extended', dx: -0.06, dy: 0.09 })] },
  ];
  assert.equal(classifyAslAlphabet(jHistory.at(-1).hands[0], jHistory), 'J');

  // Dynamic Z (index zig-zag)
  const zHistory = [
    { hands: [createBaseHand({ index: 'extended', dx: -0.06, dy: -0.05 })] },
    { hands: [createBaseHand({ index: 'extended', dx: 0.06, dy: -0.05 })] },
    { hands: [createBaseHand({ index: 'extended', dx: -0.06, dy: 0.05 })] },
    { hands: [createBaseHand({ index: 'extended', dx: 0.06, dy: 0.05 })] },
  ];
  assert.equal(classifyAslAlphabet(zHistory.at(-1).hands[0], zHistory), 'Z');
});

test('classifyAslWord classifies course vocabulary using motion and two-hand context', () => {
  const helloHistory = [
    { hands: [createBaseHand({ thumb: 'extended', index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: -0.02, dy: -0.22 })] },
    { hands: [createBaseHand({ thumb: 'extended', index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0.06, dy: -0.22 })] },
  ];
  assert.equal(classifyAslWord(helloHistory), 'hello');

  const thanksHistory = [
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0, dy: -0.25 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0, dy: -0.17 })] },
  ];
  assert.equal(classifyAslWord(thanksHistory), 'thanks');

  const pleaseHistory = [
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0.0, dy: 0.08 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0.06, dy: 0.12 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0.0, dy: 0.16 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: -0.05, dy: 0.12 })] },
  ];
  assert.equal(classifyAslWord(pleaseHistory), 'please');

  const sorryHistory = [
    { hands: [createBaseHand({ dx: 0.0, dy: 0.08 })] },
    { hands: [createBaseHand({ dx: 0.05, dy: 0.12 })] },
    { hands: [createBaseHand({ dx: 0.0, dy: 0.16 })] },
    { hands: [createBaseHand({ dx: -0.05, dy: 0.12 })] },
  ];
  assert.equal(classifyAslWord(sorryHistory), 'sorry');

  const byeHistory = [
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: -0.06, dy: -0.1 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0.06, dy: -0.1 })] },
    { hands: [createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: -0.06, dy: -0.1 })] },
  ];
  assert.equal(classifyAslWord(byeHistory), 'bye');

  const yesHistory = [
    { hands: [createBaseHand({ dx: 0, dy: -0.05 })] },
    { hands: [createBaseHand({ dx: 0, dy: 0.05 })] },
    { hands: [createBaseHand({ dx: 0, dy: -0.05 })] },
  ];
  assert.equal(classifyAslWord(yesHistory), 'yes');

  const noHistory = [
    { hands: [createBaseHand({ thumb: 'o-tip', index: 'touch', middle: 'touch' })] },
  ];
  assert.equal(classifyAslWord(noHistory), 'no');

  const understandHistory = [
    { hands: [createBaseHand({ index: 'curled', dy: -0.25 })] },
    { hands: [createBaseHand({ index: 'curled', dy: -0.25 })] },
    { hands: [createBaseHand({ index: 'curled', dy: -0.25 })] },
    { hands: [createBaseHand({ index: 'extended', dy: -0.25 })] },
  ];
  assert.equal(classifyAslWord(understandHistory), 'understand');

  const helpHistory = [
    {
      hands: [
        createBaseHand({ thumb: 'a-side', dx: 0, dy: 0.05 }),
        createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0, dy: 0.12 }),
      ],
    },
    {
      hands: [
        createBaseHand({ thumb: 'a-side', dx: 0, dy: -0.02 }),
        createBaseHand({ index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended', dx: 0, dy: 0.05 }),
      ],
    },
  ];
  assert.equal(classifyAslWord(helpHistory), 'help');
});

test('BrowserGestureClassifier trains, predicts, serializes, and clears custom samples', () => {
  const classifier = new BrowserGestureClassifier();
  const poseOne = createBaseHand({ index: 'extended' });
  const poseFive = createBaseHand({ thumb: 'extended', index: 'extended', middle: 'extended', ring: 'extended', pinky: 'extended' });
  const poseY = createBaseHand({ thumb: 'extended', pinky: 'extended' });

  for (let i = 0; i < 3; i++) {
    assert.equal(classifier.addSample('ONE', poseOne), true);
    assert.equal(classifier.addSample('FIVE', poseFive), true);
  }

  const predOne = classifyAslFrame({ mode: 'custom', landmarks: poseOne, customClassifier: classifier });
  assert.equal(predOne.label, 'ONE');
  assert.ok(predOne.confidence > 0.99);

  const predFive = classifier.predict(poseFive);
  assert.equal(predFive.label, 'FIVE');

  const unrelated = classifier.predict(poseY, { threshold: 0.96 });
  assert.equal(unrelated.label, null);

  const restored = BrowserGestureClassifier.deserialize(classifier.serialize());
  assert.deepEqual(restored.labelCounts(), { ONE: 3, FIVE: 3 });
  assert.equal(restored.predict(poseOne).label, 'ONE');

  restored.removeLabel('ONE');
  assert.deepEqual(restored.labelCounts(), { FIVE: 3 });
  restored.clear();
  assert.deepEqual(restored.labelCounts(), {});
});


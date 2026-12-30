import { Matrix4, Quaternion, Vector3 } from 'three';

// Exact adult bald-male upper-body anchor coordinates (in meters, standing facing +Z, matching signer-upperbody.glb)
const ANCHOR = {
  hips: [0.0, 0.9655, 0.0034],
  spine: [0.0, 1.1211, -0.0196],
  chest: [0.0, 1.3240, -0.0504],
  neck: [0.0, 1.5351, 0.0118],
  head: [0.0, 1.6343, 0.0476],
  headTarget: [0.0, 1.66, 0.70],
  leftShoulder: [0.2036, 1.4290, 0.0186],
  rightShoulder: [-0.2036, 1.4290, 0.0186],
};

const UPPER_ARM_LEN = 0.2603;
const FOREARM_LEN = 0.2744;
const MAX_ARM_REACH = UPPER_ARM_LEN + FOREARM_LEN - 0.018;

// Phalanx segment lengths in meters
const SEG_LEN = {
  thumb: [0.045, 0.031, 0.035, 0.024],
  index: [0.102, 0.032, 0.024, 0.019],
  middle: [0.100, 0.036, 0.028, 0.021],
  ring: [0.096, 0.032, 0.025, 0.019],
  pinky: [0.092, 0.024, 0.018, 0.015],
};

function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vScale(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vLen(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

function vNorm(v, fallback = [0, 1, 0]) {
  const len = vLen(v);
  if (len < 1e-6) return [...fallback];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function round3(n) {
  return Math.round(n * 10000) / 10000;
}

function roundVec(v) {
  return [round3(v[0]), round3(v[1]), round3(v[2])];
}

/**
 * Computes an anatomically accurate 3D elbow coordinate given shoulder and target wrist positions
 * using two-bone analytical IK with a pole hint vector.
 */
function solveArmCoords(shoulder, wristTarget, poleHint) {
  const diff = vSub(wristTarget, shoulder);
  const rawDist = vLen(diff);
  const dir = vNorm(diff, [0, -1, 0]);
  const minDist = 0.08;
  const dist = Math.min(MAX_ARM_REACH, Math.max(minDist, rawDist));
  const clampedWrist = vAdd(shoulder, vScale(dir, dist));

  const cosAngle = Math.max(
    -0.98,
    Math.min(0.98, (UPPER_ARM_LEN ** 2 + dist ** 2 - FOREARM_LEN ** 2) / (2 * UPPER_ARM_LEN * dist)),
  );
  const along = UPPER_ARM_LEN * cosAngle;
  const perp = Math.sqrt(Math.max(0, UPPER_ARM_LEN ** 2 - along ** 2));

  // Orthonormal pole direction perpendicular to shoulder->wrist ray
  const proj = vScale(dir, vDot(poleHint, dir));
  const bendDir = vNorm(vSub(poleHint, proj), [poleHint[0] || 0, -0.5, 0.3]);

  const elbow = vAdd(
    shoulder,
    vAdd(vScale(dir, along), vScale(bendDir, perp)),
  );
  return { elbow: roundVec(elbow), wrist: roundVec(clampedWrist) };
}

/**
 * Presets describing finger flex [mcp, pip, dip] and lateral spread (radians).
 */
const HANDSHAPES = {
  REST: { thumb: [0.22, 0.25, 0.2, 0.25], index: [0.28, 0.35, 0.25, 0.04], middle: [0.3, 0.38, 0.28, 0], ring: [0.34, 0.4, 0.3, -0.04], pinky: [0.38, 0.44, 0.32, -0.08] },
  OPEN: { thumb: [0.05, 0.08, 0.05, 0.65], index: [0.04, 0.04, 0.03, 0.16], middle: [0.04, 0.04, 0.03, 0.04], ring: [0.05, 0.05, 0.04, -0.08], pinky: [0.06, 0.06, 0.04, -0.2] },
  FLAT: { thumb: [0.65, 0.45, 0.3, -0.22], index: [0.03, 0.03, 0.02, 0.02], middle: [0.03, 0.03, 0.02, 0], ring: [0.04, 0.03, 0.02, -0.02], pinky: [0.05, 0.04, 0.03, -0.04] },
  FIST_S: { thumb: [0.75, 0.8, 0.65, -0.35], index: [1.35, 1.55, 1.05, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  FIST_A: { thumb: [0.15, 0.2, 0.1, 0.28], index: [1.35, 1.55, 1.05, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  FIST_E: { thumb: [0.82, 0.85, 0.7, -0.4], index: [1.15, 1.4, 0.95, 0], middle: [1.18, 1.4, 0.95, 0], ring: [1.18, 1.4, 0.95, 0], pinky: [1.18, 1.4, 0.95, 0] },
  THUMBS_UP: { thumb: [0.0, 0.05, 0.03, 0.85], index: [1.35, 1.55, 1.05, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  INDEX_1: { thumb: [0.68, 0.72, 0.5, -0.25], index: [0.02, 0.03, 0.02, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  HOOK_X: { thumb: [0.68, 0.72, 0.5, -0.25], index: [0.3, 1.25, 0.95, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  TWO_V: { thumb: [0.7, 0.75, 0.5, -0.25], index: [0.02, 0.03, 0.02, 0.22], middle: [0.02, 0.03, 0.02, -0.2], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  U_FLAT: { thumb: [0.7, 0.75, 0.5, -0.25], index: [0.02, 0.03, 0.02, 0.02], middle: [0.02, 0.03, 0.02, -0.02], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  R_CROSS: { thumb: [0.7, 0.75, 0.5, -0.25], index: [0.08, 0.08, 0.04, -0.14], middle: [0.16, 0.12, 0.06, 0.14], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  K_BRIDGE: { thumb: [0.22, 0.3, 0.15, 0.35], index: [0.02, 0.03, 0.02, 0.22], middle: [0.22, 0.08, 0.04, -0.15], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  THREE_3: { thumb: [0.04, 0.06, 0.04, 0.78], index: [0.02, 0.03, 0.02, 0.2], middle: [0.02, 0.03, 0.02, -0.16], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  FOUR_4: { thumb: [0.78, 0.78, 0.6, -0.32], index: [0.03, 0.03, 0.02, 0.14], middle: [0.03, 0.03, 0.02, 0.04], ring: [0.03, 0.03, 0.02, -0.06], pinky: [0.04, 0.04, 0.03, -0.16] },
  SIX_W: { thumb: [0.68, 0.65, 0.4, -0.25], index: [0.02, 0.03, 0.02, 0.2], middle: [0.02, 0.03, 0.02, 0], ring: [0.02, 0.03, 0.02, -0.2], pinky: [1.15, 1.25, 0.9, 0] },
  SEVEN_7: { thumb: [0.65, 0.62, 0.4, -0.2], index: [0.03, 0.03, 0.02, 0.16], middle: [0.03, 0.03, 0.02, 0.02], ring: [1.12, 1.25, 0.9, 0], pinky: [0.04, 0.04, 0.03, -0.14] },
  EIGHT_8: { thumb: [0.65, 0.62, 0.4, -0.15], index: [0.03, 0.03, 0.02, 0.16], middle: [1.12, 1.25, 0.9, 0], ring: [0.03, 0.03, 0.02, -0.06], pinky: [0.04, 0.04, 0.03, -0.14] },
  NINE_F: { thumb: [0.55, 0.55, 0.4, 0.06], index: [0.95, 1.05, 0.75, 0], middle: [0.03, 0.03, 0.02, 0.14], ring: [0.03, 0.03, 0.02, 0], pinky: [0.04, 0.04, 0.03, -0.14] },
  ZERO_O: { thumb: [0.46, 0.52, 0.4, 0.18], index: [0.68, 0.92, 0.75, 0], middle: [0.7, 0.95, 0.75, 0], ring: [0.72, 0.95, 0.75, 0], pinky: [0.74, 0.95, 0.75, 0] },
  CURVED_C: { thumb: [0.22, 0.28, 0.22, 0.52], index: [0.4, 0.58, 0.45, 0.05], middle: [0.42, 0.6, 0.45, 0.02], ring: [0.44, 0.6, 0.45, -0.02], pinky: [0.46, 0.62, 0.45, -0.05] },
  PINKY_I: { thumb: [0.7, 0.72, 0.5, -0.25], index: [1.35, 1.55, 1.05, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [0.03, 0.04, 0.02, -0.1] },
  L_SHAPE: { thumb: [0.02, 0.04, 0.02, 0.88], index: [0.02, 0.03, 0.02, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  Y_SHAKA: { thumb: [0.02, 0.04, 0.02, 0.88], index: [1.35, 1.55, 1.05, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [0.02, 0.04, 0.02, -0.22] },
  ILY: { thumb: [0.02, 0.04, 0.02, 0.86], index: [0.02, 0.03, 0.02, 0.14], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [0.02, 0.04, 0.02, -0.18] },
  G_SIDE: { thumb: [0.16, 0.15, 0.1, 0.52], index: [0.04, 0.04, 0.02, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  PINCH_OPEN: { thumb: [0.28, 0.3, 0.2, 0.34], index: [0.28, 0.34, 0.25, 0.02], middle: [0.3, 0.36, 0.25, -0.02], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  PINCH_CLOSED: { thumb: [0.52, 0.55, 0.35, 0.14], index: [0.85, 0.95, 0.65, 0.02], middle: [0.85, 0.95, 0.65, -0.02], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
  T_FIST: { thumb: [0.38, 0.35, 0.2, 0.08], index: [1.28, 1.48, 0.95, 0], middle: [1.38, 1.55, 1.05, 0], ring: [1.38, 1.55, 1.05, 0], pinky: [1.38, 1.55, 1.05, 0] },
};

/**
 * Generates an explicit 21-point world-space 3D hand coordinate array matching MediaPipe hand topology:
 * [0]=Wrist, [1..4]=Thumb, [5..8]=Index, [9..12]=Middle, [13..16]=Ring, [17..20]=Pinky.
 *
 * @param {object} opts
 * @param {'left'|'right'} opts.side - Character side ('left' = +X anatomical left, 'right' = -X anatomical right)
 * @param {number[]} opts.wrist - World [x, y, z] position of wrist
 * @param {number[]} opts.fingerDir - Unit/target direction pointing from wrist to fingertips
 * @param {number[]} opts.palmNormal - Unit direction pointing outward from palm center
 * @param {object} [opts.handshape] - Finger flexion/spread preset from HANDSHAPES
 */
function buildHandCoords({ side, wrist, fingerDir, palmNormal, handshape = HANDSHAPES.REST }) {
  const fwd = vNorm(fingerDir, [0, 1, 0]);
  const nrmRaw = vSub(palmNormal, vScale(fwd, vDot(palmNormal, fwd)));
  const nrm = vNorm(nrmRaw, [0, 0, 1]);
  // Right hand (+radial toward thumb = fwd x nrm for anatomical right hand where palm = nrm, fwd = fingers)
  // Wait: verify handedness!
  // On Right Hand (character right side, palm facing +Z, fingers pointing +Y): thumb is on +X (viewer's right, anatomical radial side) -> cross([0,1,0], [0,0,1]) = [+1, 0, 0]!
  // On Left Hand (character left side, palm facing +Z, fingers pointing +Y): thumb is on -X (inner radial side) -> -cross([0,1,0], [0,0,1]) = [-1, 0, 0]!
  const radialSign = side === 'right' ? 1 : -1;
  const radial = vNorm(vScale(vCross(fwd, nrm), radialSign), [radialSign, 0, 0]);

  const points = new Array(21);
  points[0] = roundVec(wrist);

  const rotateInPlane = (baseVec, perpVec, angle) =>
    vNorm(vAdd(vScale(baseVec, Math.cos(angle)), vScale(perpVec, Math.sin(angle))));

  const fingerSpecs = [
    { name: 'index', startIdx: 5, radialBias: 0.25 },
    { name: 'middle', startIdx: 9, radialBias: 0.02 },
    { name: 'ring', startIdx: 13, radialBias: -0.22 },
    { name: 'pinky', startIdx: 17, radialBias: -0.44 },
  ];

  for (const spec of fingerSpecs) {
    const [mcpCurl, pipCurl, dipCurl, spread] = handshape[spec.name] || HANDSHAPES.REST[spec.name];
    const lens = SEG_LEN[spec.name];

    // MCP knuckle on distal palm edge
    const metacarpalDir = vNorm(vAdd(fwd, vScale(radial, spec.radialBias)));
    const mcp = vAdd(wrist, vScale(metacarpalDir, lens[0]));
    points[spec.startIdx] = roundVec(mcp);

    // Base finger plane direction (include spread toward radial thumb edge)
    const spreadFwd = rotateInPlane(fwd, radial, spread);

    const d1 = rotateInPlane(spreadFwd, nrm, mcpCurl);
    const pip = vAdd(mcp, vScale(d1, lens[1]));
    points[spec.startIdx + 1] = roundVec(pip);

    // Each hinge bends relative to its parent. Reusing the palm normal
    // as a target for every segment leaves a closed fist pointing straight.
    const d2 = rotateInPlane(spreadFwd, nrm, mcpCurl + pipCurl);
    const dip = vAdd(pip, vScale(d2, lens[2]));
    points[spec.startIdx + 2] = roundVec(dip);

    const d3 = rotateInPlane(spreadFwd, nrm, mcpCurl + pipCurl + dipCurl);
    const tip = vAdd(dip, vScale(d3, lens[3]));
    points[spec.startIdx + 3] = roundVec(tip);
  }

  // Thumb anchored radially closer to wrist, swinging both radially and toward palm normal
  const [t1Curl, t2Curl, t3Curl, tSpread] = handshape.thumb || HANDSHAPES.REST.thumb;
  const tLens = SEG_LEN.thumb;
  const thumbAxisOut = vNorm(vAdd(vScale(radial, 0.72), vScale(nrm, 0.35)));
  const cmcDir = vNorm(vAdd(vScale(fwd, 0.45), vScale(thumbAxisOut, 0.85)));
  const cmc = vAdd(wrist, vScale(cmcDir, tLens[0]));
  points[1] = roundVec(cmc);

  const thumbBaseDir = rotateInPlane(vNorm(vAdd(vScale(fwd, 0.65), vScale(radial, 0.42))), radial, tSpread * 0.45);
  const thumbFlexTarget = vNorm(vAdd(vScale(nrm, 0.72), vScale(radial, -0.68)));

  const td1 = rotateInPlane(thumbBaseDir, thumbFlexTarget, t1Curl);
  const tMcp = vAdd(cmc, vScale(td1, tLens[1]));
  points[2] = roundVec(tMcp);

  const td2 = rotateInPlane(td1, thumbFlexTarget, t2Curl);
  const tIp = vAdd(tMcp, vScale(td2, tLens[2]));
  points[3] = roundVec(tIp);

  const td3 = rotateInPlane(td2, thumbFlexTarget, t3Curl);
  const tTip = vAdd(tIp, vScale(td3, tLens[3]));
  points[4] = roundVec(tTip);

  return points;
}

/**
 * Builds an explicit 3D upper-body coordinate pose (hips, spine, chest, neck, head,
 * shoulders, elbows, 21-point leftHand, 21-point rightHand, and optional facial NMM expressions).
 */
function buildCoordPose({
  spineLean = [0, 0, 0],
  headOffset = [0, 0, 0],
  headTarget = ANCHOR.headTarget,
  face = {},
  left = null,
  right = null,
} = {}) {
  const hips = roundVec(ANCHOR.hips);
  const spine = roundVec(vAdd(ANCHOR.spine, vScale(spineLean, 0.35)));
  const chest = roundVec(vAdd(ANCHOR.chest, vScale(spineLean, 0.85)));
  const neck = roundVec(vAdd(ANCHOR.neck, spineLean));
  const head = roundVec(vAdd(vAdd(ANCHOR.head, spineLean), headOffset));

  const leftShoulder = roundVec(vAdd(ANCHOR.leftShoulder, vScale(spineLean, 0.85)));
  const rightShoulder = roundVec(vAdd(ANCHOR.rightShoulder, vScale(spineLean, 0.85)));

  const leftCfg = left ?? {
    wrist: [0.245, 0.95, 0.025],
    fingerDir: [-0.035, -0.99, 0.12],
    palmNormal: [-1, 0, 0.08],
    poleHint: [0.18, -0.5, -0.9],
    handshape: HANDSHAPES.REST,
  };
  const rightCfg = right ?? {
    wrist: [-0.245, 0.95, 0.025],
    fingerDir: [0.035, -0.99, 0.12],
    palmNormal: [1, 0, 0.08],
    poleHint: [-0.18, -0.5, -0.9],
    handshape: HANDSHAPES.REST,
  };

  const leftArm = solveArmCoords(leftShoulder, leftCfg.wrist, leftCfg.poleHint ?? [0.6, -0.5, -0.15]);
  const rightArm = solveArmCoords(rightShoulder, rightCfg.wrist, rightCfg.poleHint ?? [-0.6, -0.5, -0.15]);

  const leftHand = buildHandCoords({
    side: 'left',
    wrist: leftArm.wrist,
    fingerDir: leftCfg.fingerDir ?? [0, 1, 0],
    palmNormal: leftCfg.palmNormal ?? [0, 0, 1],
    handshape: leftCfg.handshape ?? HANDSHAPES.REST,
  });

  const rightHand = buildHandCoords({
    side: 'right',
    wrist: rightArm.wrist,
    fingerDir: rightCfg.fingerDir ?? [0, 1, 0],
    palmNormal: rightCfg.palmNormal ?? [0, 0, 1],
    handshape: rightCfg.handshape ?? HANDSHAPES.REST,
  });

  return {
    upperBody: {
      hips,
      spine,
      chest,
      neck,
      head,
      headTarget: roundVec(headTarget),
      leftShoulder,
      leftElbow: leftArm.elbow,
      rightShoulder,
      rightElbow: rightArm.elbow,
      leftHand,
      rightHand,
    },
    face: {
      browInnerUp: face.browInnerUp ?? 0,
      browDown: face.browDown ?? 0,
      smile: face.smile ?? 0.12,
      blink: face.blink ?? 0,
    },
  };
}

export const REST_POSE = buildCoordPose();

// Helper builders for common camera-facing signing space right hand vs mirrored left hand
function rightPresent(wrist, handshape, extra = {}) {
  return buildCoordPose({
    ...extra,
    right: {
      wrist,
      fingerDir: extra.fingerDir ?? [0.04, 0.96, 0.24],
      palmNormal: extra.palmNormal ?? [0.05, 0.05, 0.99],
      poleHint: extra.poleHint ?? [-0.42, -0.68, -0.28],
      handshape,
    },
  });
}

function staticRightClip(id, label, handshape, {
  wrist = [-0.215, 1.41, 0.235],
  fingerDir = [0.02, 0.97, 0.22],
  palmNormal = [0.06, 0.06, 0.99],
  poleHint = [-0.55, -0.68, -0.2],
  face = {},
  durationMs = 500,
} = {}) {
  return {
    id,
    label,
    keyframes: [
      {
        durationMs,
        pose: rightPresent(wrist, handshape, { fingerDir, palmNormal, poleHint, face }),
      },
    ],
  };
}

// =========================================================================
//  COURSE VOCABULARY CLIPS (10 ASL word signs using explicit 3D coordinates)
// =========================================================================
const COURSE_WORD_CLIPS = {
  hello: {
    id: 'hello',
    label: { 'zh-CN': '你好', en: 'Hello' },
    keyframes: [
      {
        durationMs: 360,
        pose: rightPresent([-0.195, 1.615, 0.17], HANDSHAPES.FLAT, {
          fingerDir: [0.62, 0.7, -0.32],
          palmNormal: [0.15, 0.1, 0.98],
          headTarget: [-0.08, 1.66, 0.65],
          face: { smile: 0.42 },
        }),
      },
      {
        durationMs: 420,
        pose: rightPresent([-0.32, 1.60, 0.31], HANDSHAPES.OPEN, {
          fingerDir: [-0.32, 0.85, 0.42],
          palmNormal: [0.1, -0.05, 0.99],
          headTarget: [0.0, 1.66, 0.70],
          face: { smile: 0.48 },
        }),
      },
    ],
  },
  thanks: {
    id: 'thanks',
    label: { 'zh-CN': '谢谢', en: 'Thank you' },
    keyframes: [
      {
        durationMs: 340,
        pose: rightPresent([-0.015, 1.435, 0.218], HANDSHAPES.FLAT, {
          fingerDir: [0.0, 0.85, -0.52],
          palmNormal: [0.0, 0.35, -0.94],
          headOffset: [0, -0.01, 0.02],
          face: { smile: 0.45 },
        }),
      },
      {
        durationMs: 420,
        pose: rightPresent([-0.06, 1.38, 0.36], HANDSHAPES.FLAT, {
          fingerDir: [0.0, 0.25, 0.96],
          palmNormal: [0.0, 0.94, -0.34],
          face: { smile: 0.4 },
        }),
      },
    ],
  },
  please: {
    id: 'please',
    label: { 'zh-CN': '请', en: 'Please' },
    keyframes: [
      { durationMs: 250, pose: rightPresent([-0.03, 1.34, 0.15], HANDSHAPES.FLAT, { fingerDir: [0.85, 0.35, 0.1], palmNormal: [0.1, 0.0, -0.99], face: { smile: 0.28 } }) },
      { durationMs: 240, pose: rightPresent([0.04, 1.31, 0.15], HANDSHAPES.FLAT, { fingerDir: [0.85, 0.3, 0.1], palmNormal: [0.1, 0.0, -0.99], face: { smile: 0.28 } }) },
      { durationMs: 240, pose: rightPresent([0.01, 1.24, 0.16], HANDSHAPES.FLAT, { fingerDir: [0.85, 0.35, 0.1], palmNormal: [0.1, 0.0, -0.99], face: { smile: 0.28 } }) },
      { durationMs: 240, pose: rightPresent([-0.04, 1.30, 0.15], HANDSHAPES.FLAT, { fingerDir: [0.85, 0.35, 0.1], palmNormal: [0.1, 0.0, -0.99], face: { smile: 0.28 } }) },
    ],
  },
  sorry: {
    id: 'sorry',
    label: { 'zh-CN': '对不起', en: 'Sorry' },
    keyframes: [
      { durationMs: 260, pose: rightPresent([-0.03, 1.33, 0.15], HANDSHAPES.FIST_S, { fingerDir: [0.7, 0.55, 0.1], palmNormal: [0.0, 0.1, -0.99], headOffset: [0, -0.02, 0.02], face: { browInnerUp: 0.35, smile: 0 } }) },
      { durationMs: 240, pose: rightPresent([0.04, 1.29, 0.16], HANDSHAPES.FIST_S, { fingerDir: [0.7, 0.55, 0.1], palmNormal: [0.0, 0.1, -0.99], headOffset: [0, -0.02, 0.02], face: { browInnerUp: 0.35, smile: 0 } }) },
      { durationMs: 240, pose: rightPresent([-0.01, 1.23, 0.16], HANDSHAPES.FIST_S, { fingerDir: [0.7, 0.55, 0.1], palmNormal: [0.0, 0.1, -0.99], headOffset: [0, -0.02, 0.02], face: { browInnerUp: 0.35, smile: 0 } }) },
      { durationMs: 240, pose: rightPresent([-0.04, 1.30, 0.15], HANDSHAPES.FIST_S, { fingerDir: [0.7, 0.55, 0.1], palmNormal: [0.0, 0.1, -0.99], headOffset: [0, -0.02, 0.02], face: { browInnerUp: 0.35, smile: 0 } }) },
    ],
  },
  bye: {
    id: 'bye',
    label: { 'zh-CN': '再见', en: 'Goodbye' },
    keyframes: [
      { durationMs: 230, pose: rightPresent([-0.30, 1.46, 0.28], HANDSHAPES.OPEN, { fingerDir: [-0.25, 0.94, 0.22], palmNormal: [0.15, 0.0, 0.98], face: { smile: 0.45 } }) },
      { durationMs: 220, pose: rightPresent([-0.19, 1.47, 0.28], HANDSHAPES.FLAT, { fingerDir: [0.2, 0.94, 0.24], palmNormal: [0.0, 0.0, 0.99], face: { smile: 0.45 } }) },
      { durationMs: 220, pose: rightPresent([-0.30, 1.46, 0.28], HANDSHAPES.OPEN, { fingerDir: [-0.25, 0.94, 0.22], palmNormal: [0.15, 0.0, 0.98], face: { smile: 0.45 } }) },
      { durationMs: 220, pose: rightPresent([-0.19, 1.47, 0.28], HANDSHAPES.FLAT, { fingerDir: [0.2, 0.94, 0.24], palmNormal: [0.0, 0.0, 0.99], face: { smile: 0.45 } }) },
    ],
  },
  help: {
    id: 'help',
    label: { 'zh-CN': '帮助', en: 'Help' },
    keyframes: [
      {
        durationMs: 320,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.15, 0.28], fingerDir: [-0.85, 0.12, 0.48], palmNormal: [0.0, 0.98, 0.15], poleHint: [0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.02, 1.21, 0.29], fingerDir: [0.45, 0.45, 0.75], palmNormal: [0.85, 0.0, -0.35], poleHint: [-0.55, -0.65, -0.15], handshape: HANDSHAPES.THUMBS_UP },
        }),
      },
      {
        durationMs: 380,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.29, 0.29], fingerDir: [-0.85, 0.15, 0.48], palmNormal: [0.0, 0.98, 0.15], poleHint: [0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.02, 1.35, 0.30], fingerDir: [0.45, 0.45, 0.75], palmNormal: [0.85, 0.0, -0.35], poleHint: [-0.55, -0.65, -0.15], handshape: HANDSHAPES.THUMBS_UP },
        }),
      },
    ],
  },
  again: {
    id: 'again',
    label: { 'zh-CN': '再说一次', en: 'Again' },
    keyframes: [
      {
        durationMs: 280,
        pose: buildCoordPose({
          left: { wrist: [0.07, 1.20, 0.28], fingerDir: [-0.75, 0.12, 0.62], palmNormal: [0.0, 0.95, 0.28], poleHint: [0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.14, 1.33, 0.32], fingerDir: [0.45, 0.75, 0.45], palmNormal: [0.75, -0.35, 0.5], poleHint: [-0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
        }),
      },
      {
        durationMs: 340,
        pose: buildCoordPose({
          left: { wrist: [0.07, 1.20, 0.28], fingerDir: [-0.75, 0.12, 0.62], palmNormal: [0.0, 0.95, 0.28], poleHint: [0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
          right: { wrist: [0.01, 1.25, 0.29], fingerDir: [0.8, 0.15, 0.55], palmNormal: [0.0, 0.92, -0.38], poleHint: [-0.55, -0.65, -0.15], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  yes: {
    id: 'yes',
    label: { 'zh-CN': '是', en: 'Yes' },
    keyframes: [
      { durationMs: 220, pose: rightPresent([-0.20, 1.36, 0.28], HANDSHAPES.FIST_S, { fingerDir: [0.0, 0.88, 0.45], palmNormal: [0.0, -0.35, 0.94], headOffset: [0, 0.01, 0], face: { smile: 0.3 } }) },
      { durationMs: 220, pose: rightPresent([-0.20, 1.29, 0.32], HANDSHAPES.FIST_S, { fingerDir: [0.0, 0.25, 0.96], palmNormal: [0.0, -0.94, 0.35], headOffset: [0, -0.02, 0.03], face: { smile: 0.32 } }) },
      { durationMs: 220, pose: rightPresent([-0.20, 1.36, 0.28], HANDSHAPES.FIST_S, { fingerDir: [0.0, 0.88, 0.45], palmNormal: [0.0, -0.35, 0.94], headOffset: [0, 0.01, 0], face: { smile: 0.3 } }) },
    ],
  },
  no: {
    id: 'no',
    label: { 'zh-CN': '不', en: 'No' },
    keyframes: [
      { durationMs: 240, pose: rightPresent([-0.19, 1.36, 0.31], HANDSHAPES.PINCH_OPEN, { fingerDir: [0.05, 0.65, 0.75], palmNormal: [0.1, 0.25, 0.96], headTarget: [0.06, 1.56, 0.65], face: { browDown: 0.25, smile: 0 } }) },
      { durationMs: 280, pose: rightPresent([-0.19, 1.36, 0.31], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.05, 0.65, 0.75], palmNormal: [0.1, 0.25, 0.96], headTarget: [-0.06, 1.56, 0.65], face: { browDown: 0.25, smile: 0 } }) },
    ],
  },
  understand: {
    id: 'understand',
    label: { 'zh-CN': '明白', en: 'Understand' },
    keyframes: [
      { durationMs: 240, pose: rightPresent([-0.12, 1.63, 0.18], HANDSHAPES.FIST_S, { fingerDir: [0.0, 0.85, 0.5], palmNormal: [-0.2, 0.1, -0.97], headTarget: [-0.05, 1.66, 0.65], face: { browInnerUp: 0.28 } }) },
      { durationMs: 320, pose: rightPresent([-0.13, 1.64, 0.18], HANDSHAPES.INDEX_1, { fingerDir: [0.0, 0.98, 0.12], palmNormal: [0.0, 0.0, -0.99], headOffset: [0, -0.01, 0.02], face: { smile: 0.38 } }) },
    ],
  },
};

// =========================================================================
//  EXTENDED CONVERSATIONAL ASL VOCABULARY (30 additional daily words)
// =========================================================================
// Target the thumb tip rather than moving the wrist directly to the face.
function familyClip(id, label, height) {
  const orientation = {fingerDir: [-0.44, 0.90, 0.03], palmNormal: [0.12, 0.10, 0.98]};
  const thumb = buildHandCoords({side:'right', wrist:[0,0,0], ...orientation, handshape:HANDSHAPES.OPEN})[4];
  const keyframes = [0.03,0,0.028,0].map((gap,i) => {
    const wrist = vSub([-0.015, height, 0.164 + gap], thumb);
    return {durationMs:i ? 185 : 290, pose:rightPresent(wrist,HANDSHAPES.OPEN,orientation)};
  });
  return {id, label, keyframes};
}

const EXTRA_WORD_CLIPS = {
  mother: familyClip('mother', {'zh-CN':'妈妈',en:'Mother'},1.537),
  father: familyClip('father', {'zh-CN':'爸爸',en:'Father'},1.685),
  milk: {
    id:'milk',label:{'zh-CN':'牛奶',en:'Milk'},
    keyframes:[HANDSHAPES.CURVED_C,HANDSHAPES.FIST_S,HANDSHAPES.CURVED_C,HANDSHAPES.FIST_S]
      .map((shape,i) => ({durationMs:230,pose:rightPresent([-0.15,1.34 + 0.008*(i%2),0.32],shape,
        {fingerDir:[0.18,0.94,0.29],palmNormal:[0.98,-0.08,-0.1]})})),
  },
  good: {
    id: 'good',
    label: { 'zh-CN': '好', en: 'Good' },
    keyframes: [
      { durationMs: 280, pose: rightPresent([-0.015, 1.435, 0.218], HANDSHAPES.FLAT, { fingerDir: [0.0, 0.85, -0.52], palmNormal: [0.0, 0.35, -0.94], face: { smile: 0.45 } }) },
      {
        durationMs: 340,
        pose: buildCoordPose({
          face: { smile: 0.45 },
          left: { wrist: [0.08, 1.22, 0.28], fingerDir: [-0.55, 0.15, 0.8], palmNormal: [0.0, 0.95, 0.3], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.03, 1.28, 0.30], fingerDir: [0.4, 0.2, 0.88], palmNormal: [0.0, 0.95, -0.25], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  bad: {
    id: 'bad',
    label: { 'zh-CN': '坏', en: 'Bad' },
    keyframes: [
      { durationMs: 260, pose: rightPresent([-0.015, 1.435, 0.218], HANDSHAPES.FLAT, { fingerDir: [0.0, 0.85, -0.52], palmNormal: [0.0, 0.35, -0.94], face: { browDown: 0.35, smile: 0 } }) },
      { durationMs: 320, pose: rightPresent([-0.08, 1.28, 0.33], HANDSHAPES.FLAT, { fingerDir: [0.0, 0.1, 0.99], palmNormal: [0.0, -0.96, 0.2], face: { browDown: 0.35, smile: 0 } }) },
    ],
  },
  love: {
    id: 'love',
    label: { 'zh-CN': '爱', en: 'Love' },
    keyframes: [
      {
        durationMs: 440,
        pose: buildCoordPose({
          spineLean: [0, 0, 0.015],
          face: { smile: 0.5 },
          left: { wrist: [-0.03, 1.30, 0.16], fingerDir: [-0.82, 0.45, 0.15], palmNormal: [0.0, 0.1, -0.99], handshape: HANDSHAPES.FIST_S },
          right: { wrist: [0.04, 1.28, 0.17], fingerDir: [0.82, 0.45, 0.15], palmNormal: [0.0, 0.1, -0.99], handshape: HANDSHAPES.FIST_S },
        }),
      },
    ],
  },
  like: {
    id: 'like',
    label: { 'zh-CN': '喜欢', en: 'Like' },
    keyframes: [
      { durationMs: 260, pose: rightPresent([-0.02, 1.32, 0.15], HANDSHAPES.OPEN, { fingerDir: [0.7, 0.55, 0.2], palmNormal: [0.0, 0.1, -0.99], face: { smile: 0.4 } }) },
      { durationMs: 300, pose: rightPresent([-0.05, 1.31, 0.33], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.4, 0.3, 0.85], palmNormal: [0.1, 0.1, -0.98], face: { smile: 0.45 } }) },
    ],
  },
  want: {
    id: 'want',
    label: { 'zh-CN': '想要', en: 'Want' },
    keyframes: [
      {
        durationMs: 300,
        pose: buildCoordPose({
          left: { wrist: [0.14, 1.24, 0.34], fingerDir: [0.0, 0.1, 0.99], palmNormal: [0.0, 0.98, -0.15], handshape: HANDSHAPES.CURVED_C },
          right: { wrist: [-0.14, 1.24, 0.34], fingerDir: [0.0, 0.1, 0.99], palmNormal: [0.0, 0.98, -0.15], handshape: HANDSHAPES.CURVED_C },
        }),
      },
      {
        durationMs: 320,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.24, 0.21], fingerDir: [0.0, 0.15, 0.98], palmNormal: [0.0, 0.98, -0.15], handshape: HANDSHAPES.FIST_E },
          right: { wrist: [-0.12, 1.24, 0.21], fingerDir: [0.0, 0.15, 0.98], palmNormal: [0.0, 0.98, -0.15], handshape: HANDSHAPES.FIST_E },
        }),
      },
    ],
  },
  need: {
    id: 'need',
    label: { 'zh-CN': '需要', en: 'Need' },
    keyframes: [
      { durationMs: 250, pose: rightPresent([-0.16, 1.34, 0.30], HANDSHAPES.HOOK_X, { fingerDir: [0.0, 0.85, 0.5], palmNormal: [0.0, 0.0, 0.99] }) },
      { durationMs: 260, pose: rightPresent([-0.16, 1.23, 0.30], HANDSHAPES.HOOK_X, { fingerDir: [0.0, 0.45, 0.88], palmNormal: [0.0, -0.5, 0.86] }) },
    ],
  },
  know: {
    id: 'know',
    label: { 'zh-CN': '知道', en: 'Know' },
    keyframes: [
      { durationMs: 250, pose: rightPresent([-0.11, 1.63, 0.18], HANDSHAPES.FLAT, { fingerDir: [0.15, 0.92, -0.35], palmNormal: [-0.25, 0.2, -0.94] }) },
      { durationMs: 240, pose: rightPresent([-0.13, 1.61, 0.20], HANDSHAPES.FLAT, { fingerDir: [0.15, 0.92, -0.35], palmNormal: [-0.25, 0.2, -0.94] }) },
    ],
  },
  think: {
    id: 'think',
    label: { 'zh-CN': '思考', en: 'Think' },
    keyframes: [
      { durationMs: 340, pose: rightPresent([-0.09, 1.63, 0.18], HANDSHAPES.INDEX_1, { fingerDir: [0.25, 0.85, -0.42], palmNormal: [-0.3, 0.0, -0.95], face: { browDown: 0.2 } }) },
    ],
  },
  learn: {
    id: 'learn',
    label: { 'zh-CN': '学习', en: 'Learn' },
    keyframes: [
      {
        durationMs: 280,
        pose: buildCoordPose({
          left: { wrist: [0.06, 1.22, 0.28], fingerDir: [-0.75, 0.1, 0.65], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [0.02, 1.32, 0.28], fingerDir: [0.0, -0.5, 0.85], palmNormal: [0.0, -0.92, 0.35], handshape: HANDSHAPES.OPEN },
        }),
      },
      {
        durationMs: 320,
        pose: buildCoordPose({
          left: { wrist: [0.06, 1.22, 0.28], fingerDir: [-0.75, 0.1, 0.65], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.08, 1.54, 0.16], fingerDir: [0.2, 0.8, -0.55], palmNormal: [0.0, -0.4, -0.9], handshape: HANDSHAPES.PINCH_CLOSED },
        }),
      },
    ],
  },
  study: {
    id: 'study',
    label: { 'zh-CN': '研读', en: 'Study' },
    keyframes: [
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.06, 1.20, 0.29], fingerDir: [-0.75, 0.15, 0.64], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.05, 1.33, 0.27], fingerDir: [0.4, 0.35, 0.84], palmNormal: [0.1, 0.2, 0.96], handshape: HANDSHAPES.OPEN },
        }),
      },
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.06, 1.20, 0.29], fingerDir: [-0.75, 0.15, 0.64], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.03, 1.30, 0.28], fingerDir: [0.45, 0.25, 0.84], palmNormal: [0.1, 0.15, 0.97], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  book: {
    id: 'book',
    label: { 'zh-CN': '书', en: 'Book' },
    keyframes: [
      {
        durationMs: 260,
        pose: buildCoordPose({
          left: { wrist: [0.02, 1.23, 0.30], fingerDir: [0.0, 0.25, 0.96], palmNormal: [-0.96, 0.15, 0.2], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.02, 1.23, 0.30], fingerDir: [0.0, 0.25, 0.96], palmNormal: [0.96, 0.15, 0.2], handshape: HANDSHAPES.FLAT },
        }),
      },
      {
        durationMs: 320,
        pose: buildCoordPose({
          left: { wrist: [0.05, 1.22, 0.30], fingerDir: [0.15, 0.15, 0.97], palmNormal: [-0.15, 0.95, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.05, 1.22, 0.30], fingerDir: [-0.15, 0.15, 0.97], palmNormal: [0.15, 0.95, 0.25], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  school: {
    id: 'school',
    label: { 'zh-CN': '学校', en: 'School' },
    keyframes: [
      {
        durationMs: 220,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.21, 0.30], fingerDir: [-0.75, 0.1, 0.65], palmNormal: [0.0, 0.96, 0.22], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.03, 1.32, 0.29], fingerDir: [0.75, 0.1, 0.65], palmNormal: [0.0, -0.96, 0.22], handshape: HANDSHAPES.FLAT },
        }),
      },
      {
        durationMs: 200,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.21, 0.30], fingerDir: [-0.75, 0.1, 0.65], palmNormal: [0.0, 0.96, 0.22], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.01, 1.25, 0.30], fingerDir: [0.75, 0.1, 0.65], palmNormal: [0.0, -0.96, 0.22], handshape: HANDSHAPES.FLAT },
        }),
      },
      {
        durationMs: 200,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.21, 0.30], fingerDir: [-0.75, 0.1, 0.65], palmNormal: [0.0, 0.96, 0.22], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.03, 1.32, 0.29], fingerDir: [0.75, 0.1, 0.65], palmNormal: [0.0, -0.96, 0.22], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  friend: {
    id: 'friend',
    label: { 'zh-CN': '朋友', en: 'Friend' },
    keyframes: [
      {
        durationMs: 260,
        pose: buildCoordPose({
          face: { smile: 0.38 },
          left: { wrist: [0.05, 1.24, 0.29], fingerDir: [-0.7, 0.45, 0.55], palmNormal: [0.0, 0.92, 0.35], handshape: HANDSHAPES.HOOK_X },
          right: { wrist: [-0.05, 1.28, 0.29], fingerDir: [0.7, -0.35, 0.6], palmNormal: [0.0, -0.92, 0.35], handshape: HANDSHAPES.HOOK_X },
        }),
      },
      {
        durationMs: 260,
        pose: buildCoordPose({
          face: { smile: 0.38 },
          left: { wrist: [0.05, 1.28, 0.29], fingerDir: [-0.7, -0.35, 0.6], palmNormal: [0.0, -0.92, 0.35], handshape: HANDSHAPES.HOOK_X },
          right: { wrist: [-0.05, 1.24, 0.29], fingerDir: [0.7, 0.45, 0.55], palmNormal: [0.0, 0.92, 0.35], handshape: HANDSHAPES.HOOK_X },
        }),
      },
    ],
  },
  water: {
    id: 'water',
    label: { 'zh-CN': '水', en: 'Water' },
    keyframes: [
      { durationMs: 230, pose: rightPresent([-0.04, 1.54, 0.20], HANDSHAPES.SIX_W, { fingerDir: [0.0, 0.95, 0.28], palmNormal: [-0.95, 0.0, -0.25] }) },
      { durationMs: 220, pose: rightPresent([-0.03, 1.53, 0.18], HANDSHAPES.SIX_W, { fingerDir: [0.0, 0.95, 0.28], palmNormal: [-0.95, 0.0, -0.25] }) },
    ],
  },
  eat: {
    id: 'eat',
    label: { 'zh-CN': '吃', en: 'Eat' },
    keyframes: [
      { durationMs: 230, pose: rightPresent([-0.02, 1.52, 0.20], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.0, 0.85, -0.52], palmNormal: [0.0, 0.4, -0.9] }) },
      { durationMs: 220, pose: rightPresent([-0.03, 1.47, 0.25], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.0, 0.78, -0.62], palmNormal: [0.0, 0.4, -0.9] }) },
    ],
  },
  drink: {
    id: 'drink',
    label: { 'zh-CN': '喝', en: 'Drink' },
    keyframes: [
      { durationMs: 240, pose: rightPresent([-0.03, 1.46, 0.23], HANDSHAPES.CURVED_C, { fingerDir: [0.0, 0.65, 0.75], palmNormal: [0.95, 0.0, 0.25] }) },
      { durationMs: 280, pose: rightPresent([-0.03, 1.52, 0.21], HANDSHAPES.CURVED_C, { fingerDir: [0.0, 0.85, -0.45], palmNormal: [0.95, 0.0, -0.15], headOffset: [0, 0.01, -0.01] }) },
    ],
  },
  home: {
    id: 'home',
    label: { 'zh-CN': '家', en: 'Home' },
    keyframes: [
      { durationMs: 250, pose: rightPresent([-0.06, 1.55, 0.19], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.1, 0.88, -0.42], palmNormal: [-0.85, 0.1, -0.45] }) },
      { durationMs: 270, pose: rightPresent([-0.11, 1.59, 0.18], HANDSHAPES.PINCH_CLOSED, { fingerDir: [0.1, 0.88, -0.42], palmNormal: [-0.85, 0.1, -0.45] }) },
    ],
  },
  work: {
    id: 'work',
    label: { 'zh-CN': '工作', en: 'Work' },
    keyframes: [
      {
        durationMs: 220,
        pose: buildCoordPose({
          left: { wrist: [0.03, 1.19, 0.29], fingerDir: [-0.75, 0.15, 0.64], palmNormal: [0.0, -0.9, 0.35], handshape: HANDSHAPES.FIST_S },
          right: { wrist: [-0.03, 1.29, 0.28], fingerDir: [0.75, 0.15, 0.64], palmNormal: [0.0, -0.9, 0.35], handshape: HANDSHAPES.FIST_S },
        }),
      },
      {
        durationMs: 220,
        pose: buildCoordPose({
          left: { wrist: [0.03, 1.19, 0.29], fingerDir: [-0.75, 0.15, 0.64], palmNormal: [0.0, -0.9, 0.35], handshape: HANDSHAPES.FIST_S },
          right: { wrist: [0.01, 1.24, 0.29], fingerDir: [0.75, 0.15, 0.64], palmNormal: [0.0, -0.9, 0.35], handshape: HANDSHAPES.FIST_S },
        }),
      },
    ],
  },
  time: {
    id: 'time',
    label: { 'zh-CN': '时间', en: 'Time' },
    keyframes: [
      {
        durationMs: 280,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.20, 0.28], fingerDir: [-0.8, 0.1, 0.58], palmNormal: [0.0, -0.94, 0.3], handshape: HANDSHAPES.FIST_S },
          right: { wrist: [-0.02, 1.27, 0.27], fingerDir: [0.75, -0.45, 0.45], palmNormal: [0.0, -0.8, 0.55], handshape: HANDSHAPES.INDEX_1 },
        }),
      },
    ],
  },
  today: {
    id: 'today',
    label: { 'zh-CN': '今天', en: 'Today' },
    keyframes: [
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.13, 1.27, 0.29], fingerDir: [0.0, 0.1, 0.99], palmNormal: [0.0, 0.96, -0.25], handshape: HANDSHAPES.Y_SHAKA },
          right: { wrist: [-0.13, 1.27, 0.29], fingerDir: [0.0, 0.1, 0.99], palmNormal: [0.0, 0.96, -0.25], handshape: HANDSHAPES.Y_SHAKA },
        }),
      },
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.13, 1.21, 0.31], fingerDir: [0.0, 0.05, 0.99], palmNormal: [0.0, 0.96, -0.25], handshape: HANDSHAPES.Y_SHAKA },
          right: { wrist: [-0.13, 1.21, 0.31], fingerDir: [0.0, 0.05, 0.99], palmNormal: [0.0, 0.96, -0.25], handshape: HANDSHAPES.Y_SHAKA },
        }),
      },
    ],
  },
  tomorrow: {
    id: 'tomorrow',
    label: { 'zh-CN': '明天', en: 'Tomorrow' },
    keyframes: [
      { durationMs: 250, pose: rightPresent([-0.08, 1.50, 0.16], HANDSHAPES.FIST_A, { fingerDir: [0.0, 0.92, 0.38], palmNormal: [-0.95, 0.0, -0.25] }) },
      { durationMs: 300, pose: rightPresent([-0.09, 1.48, 0.30], HANDSHAPES.FIST_A, { fingerDir: [0.0, 0.45, 0.89], palmNormal: [-0.95, 0.0, 0.25] }) },
    ],
  },
  stop: {
    id: 'stop',
    label: { 'zh-CN': '停止', en: 'Stop' },
    keyframes: [
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.20, 0.30], fingerDir: [-0.75, 0.1, 0.64], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.03, 1.32, 0.28], fingerDir: [0.1, 0.35, 0.93], palmNormal: [-0.94, 0.0, 0.3], handshape: HANDSHAPES.FLAT },
        }),
      },
      {
        durationMs: 260,
        pose: buildCoordPose({
          left: { wrist: [0.04, 1.20, 0.30], fingerDir: [-0.75, 0.1, 0.64], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.01, 1.25, 0.30], fingerDir: [0.1, 0.15, 0.98], palmNormal: [-0.94, 0.0, 0.3], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  more: {
    id: 'more',
    label: { 'zh-CN': '更多', en: 'More' },
    keyframes: [
      {
        durationMs: 260,
        pose: buildCoordPose({
          left: { wrist: [0.10, 1.25, 0.30], fingerDir: [-0.65, 0.35, 0.66], palmNormal: [-0.75, 0.1, 0.64], handshape: HANDSHAPES.PINCH_CLOSED },
          right: { wrist: [-0.10, 1.25, 0.30], fingerDir: [0.65, 0.35, 0.66], palmNormal: [0.75, 0.1, 0.64], handshape: HANDSHAPES.PINCH_CLOSED },
        }),
      },
      {
        durationMs: 260,
        pose: buildCoordPose({
          left: { wrist: [0.02, 1.25, 0.31], fingerDir: [-0.65, 0.35, 0.66], palmNormal: [-0.75, 0.1, 0.64], handshape: HANDSHAPES.PINCH_CLOSED },
          right: { wrist: [-0.02, 1.25, 0.31], fingerDir: [0.65, 0.35, 0.66], palmNormal: [0.75, 0.1, 0.64], handshape: HANDSHAPES.PINCH_CLOSED },
        }),
      },
    ],
  },
  wait: {
    id: 'wait',
    label: { 'zh-CN': '等一下', en: 'Wait' },
    keyframes: [
      {
        durationMs: 360,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.26, 0.30], fingerDir: [-0.45, 0.55, 0.7], palmNormal: [0.1, 0.85, -0.5], handshape: HANDSHAPES.OPEN },
          right: { wrist: [-0.12, 1.26, 0.30], fingerDir: [0.45, 0.55, 0.7], palmNormal: [-0.1, 0.85, -0.5], handshape: HANDSHAPES.OPEN },
        }),
      },
    ],
  },
  go: {
    id: 'go',
    label: { 'zh-CN': '去', en: 'Go' },
    keyframes: [
      {
        durationMs: 250,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.28, 0.25], fingerDir: [0.0, 0.8, 0.58], palmNormal: [-0.85, 0.0, 0.5], handshape: HANDSHAPES.INDEX_1 },
          right: { wrist: [-0.12, 1.28, 0.25], fingerDir: [0.0, 0.8, 0.58], palmNormal: [0.85, 0.0, 0.5], handshape: HANDSHAPES.INDEX_1 },
        }),
      },
      {
        durationMs: 280,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.26, 0.38], fingerDir: [0.0, 0.15, 0.98], palmNormal: [-0.85, 0.0, 0.5], handshape: HANDSHAPES.INDEX_1 },
          right: { wrist: [-0.12, 1.26, 0.38], fingerDir: [0.0, 0.15, 0.98], palmNormal: [0.85, 0.0, 0.5], handshape: HANDSHAPES.INDEX_1 },
        }),
      },
    ],
  },
  come: {
    id: 'come',
    label: { 'zh-CN': '来', en: 'Come' },
    keyframes: [
      {
        durationMs: 250,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.27, 0.36], fingerDir: [0.0, 0.2, 0.97], palmNormal: [-0.85, 0.1, -0.5], handshape: HANDSHAPES.INDEX_1 },
          right: { wrist: [-0.12, 1.27, 0.36], fingerDir: [0.0, 0.2, 0.97], palmNormal: [0.85, 0.1, -0.5], handshape: HANDSHAPES.INDEX_1 },
        }),
      },
      {
        durationMs: 280,
        pose: buildCoordPose({
          left: { wrist: [0.12, 1.30, 0.23], fingerDir: [0.0, 0.85, 0.5], palmNormal: [-0.85, 0.0, -0.5], handshape: HANDSHAPES.INDEX_1 },
          right: { wrist: [-0.12, 1.30, 0.23], fingerDir: [0.0, 0.85, 0.5], palmNormal: [0.85, 0.0, -0.5], handshape: HANDSHAPES.INDEX_1 },
        }),
      },
    ],
  },
  who: {
    id: 'who',
    label: { 'zh-CN': '谁', en: 'Who' },
    keyframes: [
      { durationMs: 360, pose: rightPresent([-0.03, 1.49, 0.18], HANDSHAPES.INDEX_1, { fingerDir: [0.0, 0.94, 0.34], palmNormal: [0.0, 0.1, -0.99], face: { browDown: 0.45, smile: 0 } }) },
    ],
  },
  what: {
    id: 'what',
    label: { 'zh-CN': '什么', en: 'What' },
    keyframes: [
      {
        durationMs: 260,
        pose: buildCoordPose({
          face: { browDown: 0.45, smile: 0 },
          left: { wrist: [0.16, 1.24, 0.31], fingerDir: [0.25, 0.1, 0.95], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.OPEN },
          right: { wrist: [-0.16, 1.24, 0.31], fingerDir: [-0.25, 0.1, 0.95], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.OPEN },
        }),
      },
      {
        durationMs: 240,
        pose: buildCoordPose({
          face: { browDown: 0.45, smile: 0 },
          left: { wrist: [0.22, 1.25, 0.31], fingerDir: [0.45, 0.1, 0.88], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.OPEN },
          right: { wrist: [-0.22, 1.25, 0.31], fingerDir: [-0.45, 0.1, 0.88], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.OPEN },
        }),
      },
    ],
  },
  where: {
    id: 'where',
    label: { 'zh-CN': '哪里', en: 'Where' },
    keyframes: [
      { durationMs: 220, pose: rightPresent([-0.24, 1.38, 0.30], HANDSHAPES.INDEX_1, { fingerDir: [-0.15, 0.95, 0.22], palmNormal: [0.0, 0.0, 0.99], face: { browDown: 0.45, smile: 0 } }) },
      { durationMs: 220, pose: rightPresent([-0.14, 1.38, 0.30], HANDSHAPES.INDEX_1, { fingerDir: [0.15, 0.95, 0.22], palmNormal: [0.0, 0.0, 0.99], face: { browDown: 0.45, smile: 0 } }) },
    ],
  },
  why: {
    id: 'why',
    label: { 'zh-CN': '为什么', en: 'Why' },
    keyframes: [
      { durationMs: 240, pose: rightPresent([-0.08, 1.56, 0.14], HANDSHAPES.OPEN, { fingerDir: [0.1, 0.92, -0.35], palmNormal: [0.0, 0.1, -0.99], face: { browDown: 0.45, smile: 0 } }) },
      { durationMs: 280, pose: rightPresent([-0.16, 1.48, 0.28], HANDSHAPES.Y_SHAKA, { fingerDir: [0.0, 0.7, 0.7], palmNormal: [0.0, 0.15, 0.98], face: { browDown: 0.45, smile: 0 } }) },
    ],
  },
  how: {
    id: 'how',
    label: { 'zh-CN': '怎么', en: 'How' },
    keyframes: [
      {
        durationMs: 260,
        pose: buildCoordPose({
          face: { browDown: 0.45, smile: 0 },
          left: { wrist: [0.04, 1.24, 0.28], fingerDir: [-0.85, 0.1, 0.5], palmNormal: [0.0, -0.85, -0.5], handshape: HANDSHAPES.CURVED_C },
          right: { wrist: [-0.04, 1.24, 0.28], fingerDir: [0.85, 0.1, 0.5], palmNormal: [0.0, -0.85, -0.5], handshape: HANDSHAPES.CURVED_C },
        }),
      },
      {
        durationMs: 280,
        pose: buildCoordPose({
          face: { browDown: 0.45, smile: 0 },
          left: { wrist: [0.05, 1.25, 0.30], fingerDir: [0.0, 0.15, 0.98], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
          right: { wrist: [-0.05, 1.25, 0.30], fingerDir: [0.0, 0.15, 0.98], palmNormal: [0.0, 0.96, 0.25], handshape: HANDSHAPES.FLAT },
        }),
      },
    ],
  },
  you: {
    id: 'you',
    label: { 'zh-CN': '你', en: 'You' },
    keyframes: [
      { durationMs: 320, pose: rightPresent([-0.14, 1.32, 0.34], HANDSHAPES.INDEX_1, { fingerDir: [0.04, 0.12, 0.99], palmNormal: [0.95, 0.0, 0.2], headTarget: [0.0, 1.56, 0.7] }) },
    ],
  },
  me: {
    id: 'me',
    label: { 'zh-CN': '我', en: 'Me' },
    keyframes: [
      { durationMs: 320, pose: rightPresent([-0.15, 1.31, 0.235], HANDSHAPES.INDEX_1, { fingerDir: [0.78, 0.25, -0.58], palmNormal: [0.1, -0.5, -0.85], poleHint: [-1, -0.25, 0.3] }) },
    ],
  },
  name: {
    id: 'name',
    label: { 'zh-CN': '名字', en: 'Name' },
    keyframes: [
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.05, 1.24, 0.30], fingerDir: [-0.7, 0.1, 0.7], palmNormal: [0.85, 0.2, 0.45], handshape: HANDSHAPES.U_FLAT },
          right: { wrist: [-0.05, 1.31, 0.29], fingerDir: [0.7, 0.1, 0.7], palmNormal: [-0.85, 0.2, 0.45], handshape: HANDSHAPES.U_FLAT },
        }),
      },
      {
        durationMs: 240,
        pose: buildCoordPose({
          left: { wrist: [0.05, 1.24, 0.30], fingerDir: [-0.7, 0.1, 0.7], palmNormal: [0.85, 0.2, 0.45], handshape: HANDSHAPES.U_FLAT },
          right: { wrist: [-0.02, 1.27, 0.30], fingerDir: [0.7, 0.1, 0.7], palmNormal: [-0.85, 0.2, 0.45], handshape: HANDSHAPES.U_FLAT },
        }),
      },
    ],
  },
};

// =========================================================================
//  DIGITS 0-9 & LETTERS A-Z (using explicit 3D hand + arm coordinate sets)
// =========================================================================
const DIGIT_CLIPS = {
  0: staticRightClip('0', '0', HANDSHAPES.ZERO_O, { palmNormal: [0.75, 0.05, 0.65] }),
  1: staticRightClip('1', '1', HANDSHAPES.INDEX_1),
  2: staticRightClip('2', '2', HANDSHAPES.TWO_V),
  3: staticRightClip('3', '3', HANDSHAPES.THREE_3),
  4: staticRightClip('4', '4', HANDSHAPES.FOUR_4),
  5: staticRightClip('5', '5', HANDSHAPES.OPEN),
  6: staticRightClip('6', '6', HANDSHAPES.SIX_W),
  7: staticRightClip('7', '7', HANDSHAPES.SEVEN_7),
  8: staticRightClip('8', '8', HANDSHAPES.EIGHT_8),
  9: staticRightClip('9', '9', HANDSHAPES.NINE_F),
};

const LETTER_CLIPS = {
  A: staticRightClip('A', 'A', HANDSHAPES.FIST_A),
  B: staticRightClip('B', 'B', HANDSHAPES.FLAT),
  C: staticRightClip('C', 'C', HANDSHAPES.CURVED_C, { palmNormal: [0.75, 0.0, 0.65] }),
  D: staticRightClip('D', 'D', HANDSHAPES.INDEX_1),
  E: staticRightClip('E', 'E', HANDSHAPES.FIST_E),
  F: staticRightClip('F', 'F', HANDSHAPES.NINE_F),
  G: staticRightClip('G', 'G', HANDSHAPES.G_SIDE, { fingerDir: [0.95, 0.08, 0.28], palmNormal: [0.0, 0.15, -0.98] }),
  H: staticRightClip('H', 'H', HANDSHAPES.U_FLAT, { fingerDir: [0.95, 0.08, 0.28], palmNormal: [0.0, 0.15, -0.98] }),
  I: staticRightClip('I', 'I', HANDSHAPES.PINKY_I),
  J: {
    id: 'J',
    label: 'J',
    keyframes: [
      { durationMs: 220, pose: rightPresent([-0.24, 1.40, 0.30], HANDSHAPES.PINKY_I, { fingerDir: [0.0, 0.96, 0.22], palmNormal: [0.0, 0.0, 0.99] }) },
      { durationMs: 240, pose: rightPresent([-0.19, 1.31, 0.32], HANDSHAPES.PINKY_I, { fingerDir: [0.45, 0.72, 0.52], palmNormal: [-0.2, 0.2, 0.95] }) },
      { durationMs: 240, pose: rightPresent([-0.10, 1.36, 0.30], HANDSHAPES.PINKY_I, { fingerDir: [0.78, 0.38, 0.48], palmNormal: [-0.65, 0.1, 0.75] }) },
    ],
  },
  K: staticRightClip('K', 'K', HANDSHAPES.K_BRIDGE),
  L: staticRightClip('L', 'L', HANDSHAPES.L_SHAPE),
  M: staticRightClip('M', 'M', HANDSHAPES.FIST_E, { fingerDir: [0.0, 0.88, 0.45], palmNormal: [0.0, 0.1, 0.99] }),
  N: staticRightClip('N', 'N', HANDSHAPES.FIST_S, { fingerDir: [0.0, 0.88, 0.45], palmNormal: [0.0, 0.1, 0.99] }),
  O: staticRightClip('O', 'O', HANDSHAPES.ZERO_O, { palmNormal: [0.75, 0.05, 0.65] }),
  P: staticRightClip('P', 'P', HANDSHAPES.K_BRIDGE, { wrist: [-0.21, 1.21, 0.34], fingerDir: [0.08, -0.86, 0.5], palmNormal: [-0.25, -0.45, 0.85] }),
  Q: staticRightClip('Q', 'Q', HANDSHAPES.G_SIDE, { wrist: [-0.21, 1.21, 0.34], fingerDir: [0.08, -0.9, 0.42], palmNormal: [-0.2, -0.35, 0.91] }),
  R: staticRightClip('R', 'R', HANDSHAPES.R_CROSS),
  S: staticRightClip('S', 'S', HANDSHAPES.FIST_S),
  T: staticRightClip('T', 'T', HANDSHAPES.T_FIST),
  U: staticRightClip('U', 'U', HANDSHAPES.U_FLAT),
  V: staticRightClip('V', 'V', HANDSHAPES.TWO_V),
  W: staticRightClip('W', 'W', HANDSHAPES.SIX_W),
  X: staticRightClip('X', 'X', HANDSHAPES.HOOK_X, { palmNormal: [0.7, 0.1, 0.7] }),
  Y: staticRightClip('Y', 'Y', HANDSHAPES.Y_SHAKA),
  Z: {
    id: 'Z',
    label: 'Z',
    keyframes: [
      { durationMs: 220, pose: rightPresent([-0.25, 1.42, 0.30], HANDSHAPES.INDEX_1) },
      { durationMs: 220, pose: rightPresent([-0.10, 1.42, 0.30], HANDSHAPES.INDEX_1) },
      { durationMs: 220, pose: rightPresent([-0.25, 1.28, 0.32], HANDSHAPES.INDEX_1) },
      { durationMs: 220, pose: rightPresent([-0.10, 1.28, 0.32], HANDSHAPES.INDEX_1) },
    ],
  },
};

const WORD_ALIASES = {
  mom:'mother', mum:'mother', dad:'father',
  one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', zero: '0',
  hi: 'hello', hey: 'hello',
  thank: 'thanks', thx: 'thanks',
  pls: 'please',
  apologize: 'sorry', pardon: 'sorry',
  goodbye: 'bye',
  assist: 'help',
  repeat: 'again',
  yeah: 'yes', yep: 'yes', ok: 'yes', okay: 'yes',
  nope: 'no', not: 'no',
  understood: 'understand', gotcha: 'understand',
  i: 'me', my: 'me', myself: 'me',
  your: 'you', yourself: 'you',
  happy: 'good', fine: 'good', great: 'good',
  terrible: 'bad', awful: 'bad',
  welcome: 'hello',
  ily: 'love',
};

export const SIGN_CLIPS = {
  ...COURSE_WORD_CLIPS,
  ...EXTRA_WORD_CLIPS,
  ...DIGIT_CLIPS,
  ...LETTER_CLIPS,
};

export function resolveSignClip(key) {
  if (!key) return null;
  const raw = String(key).trim();
  const lower = raw.toLowerCase();
  const upper = raw.toUpperCase();
  if (SIGN_CLIPS[lower]) return SIGN_CLIPS[lower];
  if (SIGN_CLIPS[upper]) return SIGN_CLIPS[upper];
  const alias = WORD_ALIASES[lower];
  if (alias && SIGN_CLIPS[alias]) return SIGN_CLIPS[alias];
  return null;
}

export function interpolateVec(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

// Rotate the palm as one unit. Blending opposite fingertip positions in world
// space would shrink or invert the hand as it turns over.
function palmRotation(points) {
  const index = new Vector3(...points[5]);
  const pinky = new Vector3(...points[17]);
  const up = index.clone().lerp(pinky, 0.5).sub(new Vector3(...points[0])).normalize();
  const normal = index.sub(pinky).cross(up).normalize();
  const across = up.clone().cross(normal);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, up, normal));
}

const lateralAxis = new Vector3(1, 0, 0);

// A curled fingertip can sweep past 180 degrees. Unwrap the angle on
// the palm side so a closing finger never takes a shortcut through the back.
function curlAngle(segment, palmSide) {
  const angle = Math.atan2(segment.z * palmSide, segment.y);
  return angle < -Math.PI / 2 ? angle + 2 * Math.PI : angle;
}

function interpolateHandCoords(handA, handB, t, palmSide) {
  const start = new Vector3(...handA[0]);
  const end = new Vector3(...handB[0]);
  const wrist = start.clone().lerp(end, t);
  // Raise the hand forward of the abdomen instead of sliding through it.
  const lift = Math.min(1, Math.abs(end.y - start.y) / 0.42);
  wrist.z += 4 * t * (1 - t) * lift * 0.115;

  const from = palmRotation(handA);
  const to = palmRotation(handB);
  // Factor out the upward swing before interpolating the remaining palm
  // rotation. The fingers then travel forwards on the way up, not backwards
  // through the elbow when a sign faces the signer.
  const swing = Math.sign(end.y - start.y) * lift * -2.3;
  const localEnd = to.clone().premultiply(new Quaternion().setFromAxisAngle(lateralAxis, -swing));
  const orientation = from.clone().slerp(localEnd, t)
    .premultiply(new Quaternion().setFromAxisAngle(lateralAxis, swing * t));
  from.invert();
  to.invert();
  const out = [wrist.toArray()];
  for (let i = 1; i < 21; i++) {
    const parent = i % 4 === 1 ? 0 : i - 1;
    const a = new Vector3(...vSub(handA[i], handA[parent])).applyQuaternion(from);
    const b = new Vector3(...vSub(handB[i], handB[parent])).applyQuaternion(to);
    const length = a.length() * (1 - t) + b.length() * t;
    if (i > 5 && parent !== 0) {
      const curl = curlAngle(a, palmSide) * (1 - t) + curlAngle(b, palmSide) * t;
      const lateral = a.x * (1 - t) + b.x * t;
      const radius = Math.sqrt(Math.max(0, length ** 2 - lateral ** 2));
      a.set(lateral, radius * Math.cos(curl), palmSide * radius * Math.sin(curl));
    } else {
      a.lerp(b, t).setLength(length);
    }
    const direction = a.applyQuaternion(orientation);
    out.push(vAdd(out[parent], direction.toArray()));
  }
  return out;
}

export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Ease longer transfers forward by at most 28 mm for clearance over the chest.
// Move every landmark by the same amount to preserve finger and palm lengths.
function transferHand(a,b,t,side,travel) {
  const points = interpolateHandCoords(a,b,t,side);
  if (!travel) return points;
  const lift = Math.min(0.028, Math.max(0, vLen(vSub(a[0],b[0])) - 0.16) * 0.09);
  const arc = lift * (4*t*(1-t)) ** 2;
  return points.map(([x,y,z]) => [x,y,z+arc]);
}

export function interpolatePose(a, b, rawT, travel = false) {
  if (a === b || rawT <= 0) return a;
  if (rawT >= 1) return b;
  // Minimum-jerk start and stop on transfers. Preserve internal sign timing.
  const t = travel ? rawT ** 3 * (10 + rawT * (6 * rawT - 15)) : rawT * rawT * (3 - 2 * rawT);
  const ubA = a.upperBody;
  const ubB = b.upperBody;
  const fA = a.face ?? {};
  const fB = b.face ?? {};

  return {
    upperBody: {
      hips: interpolateVec(ubA.hips, ubB.hips, t),
      spine: interpolateVec(ubA.spine, ubB.spine, t),
      chest: interpolateVec(ubA.chest, ubB.chest, t),
      neck: interpolateVec(ubA.neck, ubB.neck, t),
      head: interpolateVec(ubA.head, ubB.head, t),
      headTarget: interpolateVec(ubA.headTarget, ubB.headTarget, t),
      leftShoulder: interpolateVec(ubA.leftShoulder, ubB.leftShoulder, t),
      leftElbow: interpolateVec(ubA.leftElbow, ubB.leftElbow, t),
      rightShoulder: interpolateVec(ubA.rightShoulder, ubB.rightShoulder, t),
      rightElbow: interpolateVec(ubA.rightElbow, ubB.rightElbow, t),
      leftHand: transferHand(ubA.leftHand, ubB.leftHand, t, -1, travel),
      rightHand: transferHand(ubA.rightHand, ubB.rightHand, t, 1, travel),
    },
    face: {
      browInnerUp: (fA.browInnerUp ?? 0) + ((fB.browInnerUp ?? 0) - (fA.browInnerUp ?? 0)) * t,
      browDown: (fA.browDown ?? 0) + ((fB.browDown ?? 0) - (fA.browDown ?? 0)) * t,
      smile: (fA.smile ?? 0) + ((fB.smile ?? 0) - (fA.smile ?? 0)) * t,
      blink: (fA.blink ?? 0) + ((fB.blink ?? 0) - (fA.blink ?? 0)) * t,
    },
  };
}

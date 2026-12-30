export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

// MediaPipe Pose upper-body skeleton connections (head, shoulders, elbows, wrists, torso frame)
export const POSE_UPPER_CONNECTIONS = [
  [11, 12], // shoulders
  [11, 13], [13, 15], // left arm
  [12, 14], [14, 16], // right arm
  [11, 23], [12, 24], [23, 24], // upper torso -> hips
  [7, 0], [0, 8], // ears <-> nose
  [9, 10], // mouth line
];

export function validPoseLandmarks(poseLandmarks) {
  if (!Array.isArray(poseLandmarks) || poseLandmarks.length < 17) return false;
  for (const idx of [0, 11, 12, 13, 14, 15, 16]) {
    const pt = poseLandmarks[idx];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  }
  return Math.hypot(poseLandmarks[11].x - poseLandmarks[12].x, poseLandmarks[11].y - poseLandmarks[12].y) >= 0.04;
}

/**
 * Extracts real-time anatomical signing space anchors (forehead, chin, chest, shoulders)
 * and normalized FaceMesh eyebrow/head cues from MediaPipe Holistic pose + face landmarks.
 */
export function extractUpperBodyAnchor(poseLandmarks, faceLandmarks = null) {
  if (!validPoseLandmarks(poseLandmarks)) return null;
  const nose = poseLandmarks[0];
  const mouthL = poseLandmarks[9];
  const mouthR = poseLandmarks[10];
  const shL = poseLandmarks[11];
  const shR = poseLandmarks[12];
  const elL = poseLandmarks[13];
  const elR = poseLandmarks[14];
  const wrL = poseLandmarks[15];
  const wrR = poseLandmarks[16];

  const centerX = (shL.x + shR.x) * 0.5;
  const shoulderY = (shL.y + shR.y) * 0.5;
  const shoulderWidth = Math.max(0.08, Math.hypot(shL.x - shR.x, shL.y - shR.y));

  let chinY = nose.y + shoulderWidth * 0.22;
  let foreheadY = nose.y - shoulderWidth * 0.25;
  let browRaise = 0;
  let browFurrow = 0;

  if (mouthL && mouthR && Number.isFinite(mouthL.y) && Number.isFinite(mouthR.y)) {
    const mouthY = (mouthL.y + mouthR.y) * 0.5;
    chinY = mouthY + Math.max(0.02, mouthY - nose.y) * 0.85;
    foreheadY = nose.y - Math.max(0.03, shoulderY - nose.y) * 0.42;
  }

  if (Array.isArray(faceLandmarks) && faceLandmarks.length >= 400) {
    const fTop = faceLandmarks[10];
    const fChin = faceLandmarks[152];
    const lEyeTop = faceLandmarks[159];
    const lBrowMid = faceLandmarks[105];
    const lBrowIn = faceLandmarks[107];
    const rEyeTop = faceLandmarks[386];
    const rBrowMid = faceLandmarks[334];
    const rBrowIn = faceLandmarks[336];

    if (fTop && fChin && Number.isFinite(fChin.y - fTop.y)) {
      const faceH = Math.max(0.04, fChin.y - fTop.y);
      foreheadY = fTop.y + faceH * 0.16;
      chinY = fChin.y;
      if (lEyeTop && lBrowMid && rEyeTop && rBrowMid) {
        const gap = ((lEyeTop.y - lBrowMid.y) + (rEyeTop.y - rBrowMid.y)) * 0.5 / faceH;
        browRaise = Math.max(0, Math.min(1, (gap - 0.068) / 0.032));
        browFurrow = Math.max(0, Math.min(1, (0.046 - gap) / 0.018));
      }
      if (lBrowIn && rBrowIn && browFurrow === 0) {
        const innerDist = Math.abs(lBrowIn.x - rBrowIn.x) / faceH;
        if (innerDist < 0.12) browFurrow = Math.min(1, (0.12 - innerDist) / 0.04);
      }
    }
  }

  return {
    centerX,
    shoulderY,
    shoulderWidth,
    scale: Math.max(0.14, shoulderWidth * 0.85),
    foreheadY,
    chinY,
    chestY: shoulderY + shoulderWidth * 0.42,
    nose,
    leftShoulder: shL,
    rightShoulder: shR,
    leftElbow: elL,
    rightElbow: elR,
    leftWrist: wrL,
    rightWrist: wrR,
    browRaise,
    browFurrow,
  };
}

/**
 * Extracts a 12-D shoulder-centered, scale-invariant upper-body posture feature vector
 * (left/right elbows, left/right wrists 3D, nose-relative head offset).
 */
export function extractUpperBodyFeatures(poseLandmarks) {
  const anchor = extractUpperBodyAnchor(poseLandmarks);
  if (!anchor) return new Array(12).fill(0);

  const normPt = (pt) => [
    Math.max(-2.5, Math.min(2.5, (pt.x - anchor.centerX) / anchor.shoulderWidth)),
    Math.max(-2.5, Math.min(2.5, (pt.y - anchor.shoulderY) / anchor.shoulderWidth)),
  ];
  const [exL, eyL] = normPt(anchor.leftElbow);
  const [exR, eyR] = normPt(anchor.rightElbow);
  const [wxL, wyL] = normPt(anchor.leftWrist);
  const [wxR, wyR] = normPt(anchor.rightWrist);
  const wzL = Math.max(-2, Math.min(2, ((anchor.leftWrist.z ?? 0) - ((anchor.leftShoulder.z ?? 0) + (anchor.rightShoulder.z ?? 0)) * 0.5) / anchor.shoulderWidth));
  const wzR = Math.max(-2, Math.min(2, ((anchor.rightWrist.z ?? 0) - ((anchor.leftShoulder.z ?? 0) + (anchor.rightShoulder.z ?? 0)) * 0.5) / anchor.shoulderWidth));
  const [nx, ny] = normPt(anchor.nose);

  return [exL, eyL, exR, eyR, wxL, wyL, wzL, wxR, wyR, wzR, nx, ny];
}

export function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function dist3D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

function normalizeVec3(x, y, z, fallback = [0, 0, -1]) {
  const m = Math.hypot(x, y, z);
  if (m < 1e-6) return { x: fallback[0], y: fallback[1], z: fallback[2] };
  return { x: x / m, y: y / m, z: z / m };
}

/**
 * Extracts 3D palm orientation (palm normal, pointing vector, discrete facing direction)
 * using 3D hand coordinates (x, y, z). Note MediaPipe camera space uses +X right, +Y down, -Z toward camera.
 */
export function extract3DPalmFrame(landmarks, handedness = 'Right') {
  if (!validLandmarks(landmarks)) return null;
  const wrist = landmarks[0];
  const idxMcp = landmarks[5];
  const midMcp = landmarks[9];
  const pnkMcp = landmarks[17];

  const fwd = normalizeVec3(
    midMcp.x - wrist.x,
    midMcp.y - wrist.y,
    (midMcp.z ?? 0) - (wrist.z ?? 0),
    [0, -1, 0],
  );
  const across = normalizeVec3(
    pnkMcp.x - idxMcp.x,
    pnkMcp.y - idxMcp.y,
    (pnkMcp.z ?? 0) - (idxMcp.z ?? 0),
    [1, 0, 0],
  );

  let nx = fwd.y * across.z - fwd.z * across.y;
  let ny = fwd.z * across.x - fwd.x * across.z;
  let nz = fwd.x * across.y - fwd.y * across.x;
  if (handedness === 'Left') {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const palmNormal = normalizeVec3(nx, ny, nz, [0, 0, -1]);

  let facing = 'camera';
  const ax = Math.abs(palmNormal.x);
  const ay = Math.abs(palmNormal.y);
  const az = Math.abs(palmNormal.z);
  if (az >= ax && az >= ay) {
    facing = palmNormal.z <= 0 ? 'camera' : 'signer';
  } else if (ay >= ax && ay >= az) {
    facing = palmNormal.y <= 0 ? 'up' : 'down';
  } else {
    facing = 'sideways';
  }

  return {
    wrist: { x: wrist.x, y: wrist.y, z: wrist.z ?? 0 },
    forwardDir: fwd,
    acrossDir: across,
    palmNormal,
    facing,
  };
}

/**
 * Classifies signing space location relative to an optional face/shoulder anchor
 * (or adaptive normalized webcam bounds if no face anchor is supplied).
 */
export function classifySigningLocation(landmarks, anchor = null) {
  if (!validLandmarks(landmarks)) return 'neutral';
  const cx = landmarks[9].x;
  const cy = landmarks[9].y;

  if (anchor && Number.isFinite(anchor.chinY) && Number.isFinite(anchor.shoulderY)) {
    const faceSpan = Math.max(0.08, anchor.chinY - (anchor.foreheadY ?? anchor.chinY - 0.16));
    if (cy <= anchor.chinY - faceSpan * 0.45) return 'forehead';
    if (cy <= anchor.chinY + faceSpan * 0.35) return 'chin_face';
    if (cy <= anchor.shoulderY + faceSpan * 1.15 && Math.abs(cx - (anchor.centerX ?? 0.5)) < 0.28) return 'chest';
    return 'neutral';
  }

  if (cy < 0.34) return 'forehead';
  if (cy < 0.49) return 'chin_face';
  if (cy >= 0.49 && cy <= 0.72 && Math.abs(cx - 0.5) < 0.24) return 'chest';
  return 'neutral';
}

export function jointCosine(a, b, c) {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 0;
  return (v1x * v2x + v1y * v2y) / (m1 * m2);
}

export function validLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return false;
  for (let i = 0; i < 21; i++) {
    const pt = landmarks[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  }
  return dist2D(landmarks[0], landmarks[9]) >= 1e-4 && dist2D(landmarks[5], landmarks[17]) >= 1e-4;
}

export function isFingerExtended(landmarks, mcpIdx, pipIdx, tipIdx) {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  return (
    dist2D(wrist, tip) > dist2D(wrist, pip) * 1.08 &&
    dist2D(mcp, tip) > dist2D(mcp, pip) * 1.15 &&
    jointCosine(mcp, pip, tip) > 0.25
  );
}

export function isFingerCurled(landmarks, mcpIdx, pipIdx, tipIdx) {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  return dist2D(wrist, tip) < dist2D(wrist, pip) * 1.05 || dist2D(mcp, tip) < dist2D(mcp, pip) * 1.05;
}

export function isThumbExtended(landmarks, palmWidth) {
  const mcp = landmarks[2];
  const ip = landmarks[3];
  const tip = landmarks[4];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];

  return (
    dist2D(tip, indexMcp) > palmWidth * 0.55 &&
    dist2D(tip, pinkyMcp) > palmWidth * 1.12 &&
    dist2D(mcp, tip) > dist2D(mcp, ip) * 1.35 &&
    jointCosine(mcp, ip, tip) > 0.35
  );
}

export function isThumbTucked(landmarks, palmWidth) {
  const tip = landmarks[4];
  const pinkyMcp = landmarks[17];
  const middleMcp = landmarks[9];
  return dist2D(tip, pinkyMcp) < palmWidth * 1.05 || dist2D(tip, middleMcp) < palmWidth * 0.72;
}

export function analyzeHandState(landmarks) {
  if (!validLandmarks(landmarks)) return null;
  const palmScale = dist2D(landmarks[0], landmarks[9]);
  const palmWidth = dist2D(landmarks[5], landmarks[17]);

  const indexExt = isFingerExtended(landmarks, 5, 6, 8);
  const middleExt = isFingerExtended(landmarks, 9, 10, 12);
  const ringExt = isFingerExtended(landmarks, 13, 14, 16);
  const pinkyExt = isFingerExtended(landmarks, 17, 18, 20);

  const indexCurled = isFingerCurled(landmarks, 5, 6, 8);
  const middleCurled = isFingerCurled(landmarks, 9, 10, 12);
  const ringCurled = isFingerCurled(landmarks, 13, 14, 16);
  const pinkyCurled = isFingerCurled(landmarks, 17, 18, 20);

  const thumbExt = isThumbExtended(landmarks, palmWidth);
  const thumbTucked = isThumbTucked(landmarks, palmWidth);

  const touchThumb = (tipIdx, factor = 0.5) => dist2D(landmarks[4], landmarks[tipIdx]) < palmWidth * factor;

  return {
    palmScale,
    palmWidth,
    indexExt,
    middleExt,
    ringExt,
    pinkyExt,
    indexCurled,
    middleCurled,
    ringCurled,
    pinkyCurled,
    thumbExt,
    thumbTucked,
    touchThumb,
  };
}

/**
 * Extracts a 28-dimensional translation- and scale-invariant feature vector
 * for lightweight browser-side prototype / k-NN classification.
 */
export function extractHandFeatures(landmarks) {
  if (!validLandmarks(landmarks)) return null;
  const wrist = landmarks[0];
  const palmScale = dist2D(wrist, landmarks[9]);

  const tipIndices = [4, 8, 12, 16, 20];
  const pipIndices = [3, 6, 10, 14, 18];
  const mcpIndices = [2, 5, 9, 13, 17];
  const features = [];

  for (let i = 0; i < 5; i++) {
    features.push(dist2D(wrist, landmarks[tipIndices[i]]) / palmScale);
  }
  for (let i = 0; i < 5; i++) {
    features.push(dist2D(landmarks[mcpIndices[i]], landmarks[tipIndices[i]]) / palmScale);
  }
  for (let i = 0; i < 5; i++) {
    features.push(jointCosine(landmarks[mcpIndices[i]], landmarks[pipIndices[i]], landmarks[tipIndices[i]]));
  }

  features.push(dist2D(landmarks[4], landmarks[8]) / palmScale);
  features.push(dist2D(landmarks[8], landmarks[12]) / palmScale);
  features.push(dist2D(landmarks[12], landmarks[16]) / palmScale);
  features.push(dist2D(landmarks[16], landmarks[20]) / palmScale);

  for (const targetIdx of [5, 9, 12, 13, 16, 17, 20]) {
    features.push(dist2D(landmarks[4], landmarks[targetIdx]) / palmScale);
  }

  features.push(Math.abs(landmarks[9].x - wrist.x) / palmScale);
  features.push((landmarks[9].y - wrist.y) / palmScale);
  return features;
}

/**
 * Extracts a 50-D 3D spatio-temporal frame vector combining:
 * - 28-D static handshape invariants
 * - 3D palm normal [nx, ny, nz]
 * - 3D pointing vector [fx, fy, fz]
 * - Normalized signing space coordinates [relX, relY]
 * - Two-hand coordination cues [twoHanded, interHandDistNorm]
 * - 12-D upper-body pose kinematics (elbows, wrists 3D, head relative to shoulders)
 */
export function extractSignFrameFeatures(hands, { anchor = null, poseLandmarks = null, handedness = 'Right' } = {}) {
  const list = Array.isArray(hands) ? hands : (hands ? [hands] : []);
  if (!list.length || !validLandmarks(list[0])) return null;
  const primary = list[0];
  const resolvedAnchor = anchor ?? extractUpperBodyAnchor(poseLandmarks);
  const base28 = extractHandFeatures(primary);
  const palmFrame = extract3DPalmFrame(primary, handedness);
  if (!base28 || !palmFrame) return null;

  const anchorX = resolvedAnchor?.centerX ?? 0.5;
  const anchorY = resolvedAnchor?.shoulderY ?? 0.55;
  const anchorScale = Math.max(0.12, resolvedAnchor?.scale ?? 0.35);
  const relX = (primary[9].x - anchorX) / anchorScale;
  const relY = (primary[9].y - anchorY) / anchorScale;

  const twoHanded = list.length >= 2 && validLandmarks(list[1]) ? 1 : 0;
  const interHandDist = twoHanded
    ? dist3D(primary[9], list[1][9]) / Math.max(1e-4, dist2D(primary[0], primary[9]))
    : 2.5;

  const upperBody12 = extractUpperBodyFeatures(poseLandmarks);

  return [
    ...base28,
    palmFrame.palmNormal.x,
    palmFrame.palmNormal.y,
    palmFrame.palmNormal.z,
    palmFrame.forwardDir.x,
    palmFrame.forwardDir.y,
    palmFrame.forwardDir.z,
    Math.max(-2, Math.min(2, relX)),
    Math.max(-2, Math.min(2, relY)),
    twoHanded,
    Math.min(4, interHandDist) / 4,
    ...upperBody12,
  ];
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 1e-8 ? dot / denom : 0;
}

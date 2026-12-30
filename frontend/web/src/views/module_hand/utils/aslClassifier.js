import { classifyAslDigit } from './aslNumbers.js';
import {
  analyzeHandState,
  classifySigningLocation,
  cosineSimilarity,
  dist2D,
  extract3DPalmFrame,
  extractHandFeatures,
  extractUpperBodyAnchor,
  jointCosine,
  validLandmarks,
} from './handFeatures.js';

function motionStats(history, pointIndex = 0) {
  if (!Array.isArray(history) || history.length < 2) {
    return { dx: 0, dy: 0, pathLength: 0, spanX: 0, spanY: 0, reversalsX: 0, reversalsY: 0 };
  }
  const points = history.map((frame) => frame.hands?.[0]?.[pointIndex]).filter(Boolean);
  if (points.length < 2) {
    return { dx: 0, dy: 0, pathLength: 0, spanX: 0, spanY: 0, reversalsX: 0, reversalsY: 0 };
  }

  let pathLength = 0;
  let minX = points[0].x;
  let maxX = points[0].x;
  let minY = points[0].y;
  let maxY = points[0].y;
  let prevDirX = 0;
  let prevDirY = 0;
  let reversalsX = 0;
  let reversalsY = 0;

  for (let i = 1; i < points.length; i++) {
    const stepX = points[i].x - points[i - 1].x;
    const stepY = points[i].y - points[i - 1].y;
    pathLength += Math.hypot(stepX, stepY);
    minX = Math.min(minX, points[i].x);
    maxX = Math.max(maxX, points[i].x);
    minY = Math.min(minY, points[i].y);
    maxY = Math.max(maxY, points[i].y);

    if (Math.abs(stepX) > 0.012) {
      const dir = Math.sign(stepX);
      if (prevDirX !== 0 && dir !== prevDirX) reversalsX++;
      prevDirX = dir;
    }
    if (Math.abs(stepY) > 0.012) {
      const dir = Math.sign(stepY);
      if (prevDirY !== 0 && dir !== prevDirY) reversalsY++;
      prevDirY = dir;
    }
  }

  const first = points[0];
  const last = points[points.length - 1];
  return {
    dx: last.x - first.x,
    dy: last.y - first.y,
    pathLength,
    spanX: maxX - minX,
    spanY: maxY - minY,
    reversalsX,
    reversalsY,
  };
}

function thumbSpanProjection(landmarks) {
  const vx = landmarks[17].x - landmarks[5].x;
  const vy = landmarks[17].y - landmarks[5].y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-8) return 0;
  return ((landmarks[4].x - landmarks[5].x) * vx + (landmarks[4].y - landmarks[5].y) * vy) / lenSq;
}

/**
 * Classifies ASL fingerspelling letters A-Z from 21 hand landmarks
 * (plus optional recent frame history for dynamic letters J and Z).
 */
export function classifyAslAlphabet(landmarks, history = []) {
  const state = analyzeHandState(landmarks);
  if (!state) return null;

  const {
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
  } = state;

  // Dynamic letters J and Z when motion history is supplied
  if (history.length >= 4) {
    if (pinkyExt && indexCurled && middleCurled && ringCurled && !thumbExt) {
      const pinkyMotion = motionStats(history, 20);
      if (pinkyMotion.dy > 0.06 && Math.abs(pinkyMotion.dx) > 0.035) {
        return 'J';
      }
    }
    if (indexExt && middleCurled && ringCurled && pinkyCurled && !thumbExt) {
      const indexMotion = motionStats(history, 8);
      if (indexMotion.reversalsX >= 1 && indexMotion.pathLength > 0.18 && indexMotion.spanX > 0.06) {
        return 'Z';
      }
    }
  }

  // Four-finger & three-finger handshapes
  if (indexExt && middleExt && ringExt && pinkyExt) {
    return 'B';
  }
  if (!indexExt && middleExt && ringExt && pinkyExt && touchThumb(8, 0.55)) {
    return 'F';
  }
  if (indexExt && middleExt && ringExt && pinkyCurled) {
    return 'W';
  }

  // Thumb + single finger
  if (thumbExt && indexExt && middleCurled && ringCurled && pinkyCurled) {
    return 'L';
  }
  if (thumbExt && pinkyExt && indexCurled && middleCurled && ringCurled) {
    return 'Y';
  }

  // Single pinky extended
  if (!thumbExt && indexCurled && middleCurled && ringCurled && pinkyExt) {
    return 'I';
  }

  const indexDx = landmarks[8].x - landmarks[5].x;
  const indexDy = landmarks[8].y - landmarks[5].y;
  const pointingDown = indexDy > palmScale * 0.45 && Math.abs(indexDy) > Math.abs(indexDx);
  const pointingSideways = Math.abs(indexDx) > Math.abs(indexDy) * 1.15 && Math.abs(indexDx) > palmScale * 0.45;

  // Single index extended (D, G, Q)
  if (indexExt && middleCurled && ringCurled && pinkyCurled) {
    if (pointingDown) return 'Q';
    if (pointingSideways) return 'G';
    return 'D';
  }

  // Index + middle extended (H, P, R, K, U, V)
  if (indexExt && middleExt && ringCurled && pinkyCurled) {
    if (pointingDown) return 'P';
    if (pointingSideways) return 'H';

    const tipGap = dist2D(landmarks[8], landmarks[12]);
    const pipGap = dist2D(landmarks[6], landmarks[10]);
    const mcpOrder = landmarks[5].x - landmarks[9].x;
    const tipOrder = landmarks[8].x - landmarks[12].x;
    const crossed = (mcpOrder * tipOrder < 0 && tipGap < palmWidth * 0.45) || tipGap < pipGap * 0.55;
    if (crossed) return 'R';

    const thumbAtBridge = dist2D(landmarks[4], landmarks[6]) < palmWidth * 0.68 ||
      (dist2D(landmarks[4], landmarks[9]) < palmWidth * 0.72 && landmarks[4].y < landmarks[5].y);
    if (thumbAtBridge && tipGap >= palmWidth * 0.35) {
      return 'K';
    }
    return tipGap < palmWidth * 0.55 ? 'U' : 'V';
  }

  // Hooked index X
  if (!indexExt && middleCurled && ringCurled && pinkyCurled) {
    const indexPipRaised = dist2D(landmarks[0], landmarks[6]) > dist2D(landmarks[0], landmarks[5]) * 1.18;
    const indexHooked = dist2D(landmarks[0], landmarks[8]) < dist2D(landmarks[0], landmarks[6]) * 1.04 &&
      jointCosine(landmarks[5], landmarks[6], landmarks[8]) < 0.25;
    const othersLow = dist2D(landmarks[0], landmarks[10]) < dist2D(landmarks[0], landmarks[6]) * 0.92;
    if (indexPipRaised && indexHooked && othersLow) {
      return 'X';
    }
  }

  // Curved C vs O (fingers arc above MCPs rather than curled below MCPs into a fist)
  if (!indexExt && !middleExt && !ringExt && !pinkyExt && landmarks[8].y < landmarks[5].y) {
    const thumbIndexGap = dist2D(landmarks[4], landmarks[8]);
    const thumbMiddleGap = dist2D(landmarks[4], landmarks[12]);
    const minLoopGap = Math.min(thumbIndexGap, thumbMiddleGap);
    const indexTipReach = dist2D(landmarks[5], landmarks[8]);

    if (minLoopGap < palmWidth * 0.4 && indexTipReach > palmScale * 0.24) {
      return 'O';
    }

    if (
      minLoopGap >= palmWidth * 0.4 &&
      thumbIndexGap <= palmWidth * 1.75 &&
      dist2D(landmarks[0], landmarks[8]) > palmScale * 0.95 &&
      jointCosine(landmarks[5], landmarks[6], landmarks[8]) > -0.35
    ) {
      return 'C';
    }
  }

  // Closed-fist family: A, T, N, M, S, E
  if (indexCurled && middleCurled && ringCurled && pinkyCurled) {
    const proj = thumbSpanProjection(landmarks);
    const thumbTipY = landmarks[4].y;
    const indexMcpY = landmarks[5].y;
    const indexPipY = landmarks[6].y;

    // A: thumb resting upright beside index MCP
    if (proj < 0.16 && thumbTipY < landmarks[0].y - palmScale * 0.45 && dist2D(landmarks[4], landmarks[5]) < palmWidth * 0.8) {
      return 'A';
    }

    // E: fingertips curled low resting near low tucked thumb
    if (thumbTipY > Math.max(indexMcpY, indexPipY) + palmScale * 0.22 && dist2D(landmarks[4], landmarks[12]) < palmWidth * 0.72) {
      return 'E';
    }

    // T, N, M: thumb tucked between/under fingers along index -> pinky span
    const slotMinY = Math.min(indexMcpY, indexPipY) - palmScale * 0.14;
    const slotMaxY = Math.max(indexMcpY, indexPipY) + palmScale * 0.14;
    if (thumbTipY >= slotMinY && thumbTipY <= slotMaxY) {
      if (proj >= 0.82) return 'M';
      if (proj >= 0.52) return 'N';
      if (proj >= 0.18 && dist2D(landmarks[4], landmarks[6]) < palmWidth * 0.58) return 'T';
    }

    // S: thumb wrapped across curled fingers
    if (thumbTucked || dist2D(landmarks[4], landmarks[10]) < palmWidth * 0.68) {
      return 'S';
    }
    return 'A';
  }

  return null;
}

/**
 * Classifies ASL vocabulary signs using multi-frame handshapes, 3D palm orientation,
 * body-relative signing space anchored to upper-body pose landmarks, and arm kinematics.
 */
export function classifyAslWord(history) {
  if (!Array.isArray(history) || history.length === 0) return null;
  const latest = history[history.length - 1];
  const hands = latest?.hands ?? [];
  const poseLandmarks = latest?.poseLandmarks ?? null;
  const faceLandmarks = latest?.faceLandmarks ?? null;
  const anchor = latest?.anchor ?? extractUpperBodyAnchor(poseLandmarks, faceLandmarks);

  // Arm-level upper-body signs even when crossed fists/hands partially overlap chest
  if (anchor && hands.length >= 2 && validLandmarks(hands[0]) && validLandmarks(hands[1])) {
    const wrDist = Math.hypot(anchor.leftWrist.x - anchor.rightWrist.x, anchor.leftWrist.y - anchor.rightWrist.y);
    const crossChestL = Math.abs(anchor.leftWrist.y - anchor.chestY) < anchor.shoulderWidth * 0.55;
    const crossChestR = Math.abs(anchor.rightWrist.y - anchor.chestY) < anchor.shoulderWidth * 0.55;
    if (crossChestL && crossChestR && wrDist < anchor.shoulderWidth * 0.72) {
      const s0 = analyzeHandState(hands[0]);
      const s1 = analyzeHandState(hands[1]);
      if (s0?.indexCurled && s0?.middleCurled && s1?.indexCurled && s1?.middleCurled) {
        return 'love';
      }
    }
  }

  if (hands.length === 0 || !validLandmarks(hands[0])) return null;

  const primary = hands[0];
  const state = analyzeHandState(primary);
  if (!state) return null;

  const allFourOpen = state.indexExt && state.middleExt && state.ringExt && state.pinkyExt;
  const allFourCurled = state.indexCurled && state.middleCurled && state.ringCurled && state.pinkyCurled;
  const wristMotion = motionStats(history, 0);
  const handCenterY = primary[9].y;
  const handedness = latest?.handedness?.[0] ?? 'Right';
  const location = classifySigningLocation(primary, anchor);
  const palmFrame = extract3DPalmFrame(primary, handedness);

  // Two-handed course & expanded ASL signs: help, again, love, work, school, more
  if (hands.length >= 2 && validLandmarks(hands[1])) {
    const second = hands[1];
    const secondState = analyzeHandState(second);
    if (secondState) {
      const palmGap = Math.min(dist2D(primary[0], second[9]), dist2D(second[0], primary[9]));
      const interPalmDist = dist2D(primary[9], second[9]);
      const tipToPalmGap = Math.min(
        dist2D(primary[8], second[9]),
        dist2D(primary[12], second[9]),
        dist2D(second[8], primary[9]),
        dist2D(second[12], primary[9]),
      );
      const secondAllOpen =
        secondState.indexExt && secondState.middleExt && secondState.ringExt && secondState.pinkyExt;
      const secondAllCurled =
        secondState.indexCurled && secondState.middleCurled && secondState.ringCurled && secondState.pinkyCurled;

      const oneFistOneOpen =
        ((allFourCurled && (secondState.indexExt && secondState.middleExt && secondState.ringExt)) ||
          ((secondState.indexCurled && secondState.middleCurled && secondState.ringCurled) && allFourOpen));

      if (oneFistOneOpen && palmGap < 0.35 && wristMotion.dy < -0.03) {
        return 'help';
      }
      if (tipToPalmGap < 0.18 && wristMotion.pathLength > 0.04) {
        return 'again';
      }
      if (allFourCurled && secondAllCurled) {
        if (wristMotion.spanY > 0.035 && interPalmDist < 0.28) return 'work';
        if (handCenterY >= 0.44 && interPalmDist < 0.24) return 'love';
      }
      if (allFourOpen && secondAllOpen) {
        if (wristMotion.reversalsY >= 1 && wristMotion.spanY > 0.04 && interPalmDist < 0.25) return 'school';
        if (palmGap < 0.24 && wristMotion.dy > 0.03) return 'stop';
        if (palmFrame?.facing === 'up' && wristMotion.spanX < 0.06 && interPalmDist > 0.18) return 'wait';
      }
      if (!allFourOpen && !allFourCurled && !secondAllOpen && !secondAllCurled && dist2D(primary[8], second[8]) < 0.12) {
        return 'more';
      }
    }
  }

  // Yes: fist nodding predominantly up and down
  if (
    allFourCurled &&
    wristMotion.spanY > wristMotion.spanX * 1.4 &&
    (wristMotion.reversalsY >= 2 || (wristMotion.spanY > 0.08 && wristMotion.reversalsY >= 1))
  ) {
    return 'yes';
  }

  // Sorry: fist circling on chest (lower frame)
  if (allFourCurled && handCenterY >= 0.48 && wristMotion.pathLength > 0.12 && wristMotion.spanX > 0.04 && wristMotion.spanY > 0.04) {
    return 'sorry';
  }

  // Static pinch-tap: no (index + middle hinged forward above MCPs to tap thumb, ring & pinky curled)
  if (
    !state.indexExt &&
    !state.middleExt &&
    state.ringCurled &&
    state.pinkyCurled &&
    primary[8].y <= primary[5].y &&
    primary[12].y <= primary[9].y &&
    state.touchThumb(8, 0.56) &&
    state.touchThumb(12, 0.66)
  ) {
    return 'no';
  }

  // Understand vs Think vs You/Me (single index finger + body-anchored signing location + 3D depth)
  if (state.indexExt && state.middleCurled && state.ringCurled && state.pinkyCurled) {
    if ((location === 'forehead' || location === 'chin_face' || handCenterY < 0.58) && history.length >= 4) {
      const earlyState = analyzeHandState(history[0].hands?.[0]);
      if (earlyState && !earlyState.indexExt) {
        return 'understand';
      }
    }
    if (location === 'forehead' && wristMotion.pathLength < 0.08) {
      return 'think';
    }
    if ((primary[8].z ?? 0) < (primary[5].z ?? 0) - state.palmScale * 0.35 && location === 'neutral') {
      return 'you';
    }
    if (location === 'chest' && ((primary[8].z ?? 0) > (primary[5].z ?? 0) + state.palmScale * 0.14 || anchor)) {
      return 'me';
    }
  }

  // Please / Sorry / Good / Know anchored by upper-body chest/chin/forehead zones
  if (allFourCurled && location === 'chest' && wristMotion.pathLength > 0.12 && wristMotion.spanX > 0.04 && wristMotion.spanY > 0.04) {
    return 'sorry';
  }
  if (allFourOpen && location === 'chest' && wristMotion.pathLength > 0.12 && wristMotion.spanX > 0.04 && wristMotion.spanY > 0.04) {
    return 'please';
  }

  // Bye: open hand waving horizontally
  if (
    allFourOpen &&
    wristMotion.spanX > wristMotion.spanY * 1.5 &&
    (wristMotion.reversalsX >= 2 || (wristMotion.spanX > 0.1 && wristMotion.reversalsX >= 1))
  ) {
    return 'bye';
  }

  // Hello / Thanks (open palm anchored at forehead / chin or upper frame)
  if (allFourOpen && (location === 'forehead' || location === 'chin_face' || handCenterY < 0.55)) {
    if (wristMotion.dy > 0.055) {
      return 'thanks';
    }
    if (Math.abs(wristMotion.dx) > 0.055) {
      return 'hello';
    }
  }

  return null;
}

/**
 * Lightweight browser-side k-NN / prototype classifier trained on
 * 28-D normalized hand landmark feature vectors.
 */
export class BrowserGestureClassifier {
  constructor(samples = []) {
    this.samples = [];
    if (Array.isArray(samples)) {
      for (const entry of samples) {
        if (entry && typeof entry.label === 'string' && Array.isArray(entry.features) && entry.features.length === 28) {
          this.samples.push({ label: entry.label, features: entry.features.slice() });
        }
      }
    }
  }

  addSample(label, landmarks) {
    const clean = typeof label === 'string' ? label.trim() : '';
    const features = extractHandFeatures(landmarks);
    if (!clean || !features) return false;
    this.samples.push({ label: clean, features });
    return true;
  }

  removeLabel(label) {
    this.samples = this.samples.filter((sample) => sample.label !== label);
  }

  clear() {
    this.samples = [];
  }

  labelCounts() {
    const counts = {};
    for (const sample of this.samples) {
      counts[sample.label] = (counts[sample.label] ?? 0) + 1;
    }
    return counts;
  }

  predict(landmarks, { k = 5, threshold = 0.94 } = {}) {
    const features = extractHandFeatures(landmarks);
    if (!features || this.samples.length === 0) {
      return { label: null, confidence: 0, candidates: [] };
    }

    const scored = this.samples
      .map((sample) => ({
        label: sample.label,
        sim: cosineSimilarity(features, sample.features),
      }))
      .sort((a, b) => b.sim - a.sim);

    const top = scored.slice(0, Math.min(k, scored.length));
    const votes = new Map();
    let totalWeight = 0;

    for (const item of top) {
      const weight = Math.max(0, item.sim);
      votes.set(item.label, (votes.get(item.label) ?? 0) + weight);
      totalWeight += weight;
    }

    const candidates = [...votes.entries()]
      .map(([label, weight]) => ({
        label,
        confidence: totalWeight > 0 ? weight / totalWeight : 0,
        bestSim: top.find((item) => item.label === label)?.sim ?? 0,
      }))
      .sort((a, b) => b.confidence - a.confidence || b.bestSim - a.bestSim);

    const best = candidates[0];
    if (!best || best.bestSim < threshold) {
      return { label: null, confidence: best?.bestSim ?? 0, candidates };
    }
    return { label: best.label, confidence: best.bestSim, candidates };
  }

  serialize() {
    return JSON.stringify(this.samples);
  }

  static deserialize(json) {
    try {
      const parsed = JSON.parse(json);
      return new BrowserGestureClassifier(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new BrowserGestureClassifier();
    }
  }
}

export function classifyAslFrame({ mode, landmarks, history = [], customClassifier = null }) {
  if (mode === 'custom') {
    if (!customClassifier || !landmarks) return { label: null, confidence: 0, candidates: [] };
    return customClassifier.predict(landmarks);
  }
  if (mode === 'alphabet') {
    const label = landmarks ? classifyAslAlphabet(landmarks, history) : null;
    return { label, confidence: label ? 1 : 0, candidates: label ? [{ label, confidence: 1 }] : [] };
  }
  if (mode === 'words') {
    const label = classifyAslWord(history);
    return { label, confidence: label ? 1 : 0, candidates: label ? [{ label, confidence: 1 }] : [] };
  }
  const digit = landmarks ? classifyAslDigit(landmarks) : null;
  const label = digit !== null ? String(digit) : null;
  return { label, confidence: label ? 1 : 0, candidates: label ? [{ label, confidence: 1 }] : [] };
}

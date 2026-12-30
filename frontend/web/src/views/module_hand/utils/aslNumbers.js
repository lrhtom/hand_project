import { HAND_CONNECTIONS, analyzeHandState, dist2D } from './handFeatures.js';

export { HAND_CONNECTIONS };

/**
 * Classifies a 21-point MediaPipe hand landmark array into static ASL numbers 1..5.
 * Returns null if landmarks are invalid or do not clearly match 1..5.
 */
export function classifyAslNumber(landmarks) {
  const digit = classifyAslDigit(landmarks);
  return digit !== null && digit >= 1 && digit <= 5 ? digit : null;
}

/**
 * Classifies static ASL digits 0..9 from 21 hand landmarks.
 */
export function classifyAslDigit(landmarks) {
  const state = analyzeHandState(landmarks);
  if (!state) return null;

  const {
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

  if (indexExt && middleExt && ringExt && !pinkyExt && touchThumb(20, 0.55)) {
    return 6;
  }
  if (indexExt && middleExt && !ringExt && pinkyExt && touchThumb(16, 0.55)) {
    return 7;
  }
  if (indexExt && !middleExt && ringExt && pinkyExt && touchThumb(12, 0.55)) {
    return 8;
  }
  if (!indexExt && middleExt && ringExt && pinkyExt && touchThumb(8, 0.55)) {
    return 9;
  }
  if (indexExt && middleCurled && ringCurled && pinkyCurled && !thumbExt) {
    return 1;
  }
  if (indexExt && middleExt && ringCurled && pinkyCurled && !thumbExt) {
    return 2;
  }
  if (thumbExt && indexExt && middleExt && ringCurled && pinkyCurled) {
    return 3;
  }
  if (indexExt && middleExt && ringExt && pinkyExt && (thumbTucked || !thumbExt)) {
    return 4;
  }
  if (thumbExt && indexExt && middleExt && ringExt && pinkyExt) {
    return 5;
  }
  if (!indexExt && !middleExt && !ringExt && !pinkyExt) {
    const minTipGap = Math.min(dist2D(landmarks[4], landmarks[8]), dist2D(landmarks[4], landmarks[12]));
    if (minTipGap < palmWidth * 0.55) {
      return 0;
    }
  }
  return null;
}

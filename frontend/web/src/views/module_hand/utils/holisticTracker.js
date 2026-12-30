import * as mpHands from '@mediapipe/hands';
import * as mpHolistic from '@mediapipe/holistic';
import {
  HAND_CONNECTIONS,
  POSE_UPPER_CONNECTIONS,
  extractUpperBodyAnchor,
  validLandmarks,
  validPoseLandmarks,
} from './handFeatures.js';

export function resolveHolisticConstructor() {
  return mpHolistic.Holistic ?? mpHolistic.default?.Holistic ?? globalThis.Holistic ?? null;
}

export function resolveHandsConstructor() {
  return mpHands.Hands ?? mpHands.default?.Hands ?? globalThis.Hands ?? null;
}

/**
 * Normalizes results from either @mediapipe/holistic (pose + face + left/right hands)
 * or @mediapipe/hands fallback into a unified upper-body SLR frame payload.
 */
export function normalizeHolisticResults(results = {}) {
  const poseLandmarks = validPoseLandmarks(results.poseLandmarks) ? results.poseLandmarks : null;
  const faceLandmarks = Array.isArray(results.faceLandmarks) && results.faceLandmarks.length >= 100
    ? results.faceLandmarks
    : null;

  const hands = [];
  const handedness = [];

  if (validLandmarks(results.rightHandLandmarks)) {
    hands.push(results.rightHandLandmarks);
    handedness.push('Right');
  }
  if (validLandmarks(results.leftHandLandmarks)) {
    hands.push(results.leftHandLandmarks);
    handedness.push('Left');
  }

  // Fallback for @mediapipe/hands output format
  if (hands.length === 0 && Array.isArray(results.multiHandLandmarks)) {
    for (let i = 0; i < results.multiHandLandmarks.length; i++) {
      const h = results.multiHandLandmarks[i];
      if (!validLandmarks(h)) continue;
      hands.push(h);
      const label = results.multiHandedness?.[i]?.label === 'Left' ? 'Left' : 'Right';
      handedness.push(label);
    }
  }

  const anchor = extractUpperBodyAnchor(poseLandmarks, faceLandmarks);
  return {
    hands,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    hasUpperBody: Boolean(anchor),
  };
}

/**
 * Renders upper-body skeleton (head/shoulders/elbows/wrists/torso), NMM facial brow/nose cues,
 * and both articulated 21-point hand skeletons onto the video overlay canvas.
 */
export function drawHolisticOverlay(canvas, normalizedFrame) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!normalizedFrame) return;
  const { poseLandmarks, hands, anchor } = normalizedFrame;

  // 1. Draw upper-body skeleton
  if (poseLandmarks) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 3;
    for (const [aIdx, bIdx] of POSE_UPPER_CONNECTIONS) {
      const a = poseLandmarks[aIdx];
      const b = poseLandmarks[bIdx];
      if (!a || !b || (a.visibility !== undefined && a.visibility < 0.25) || (b.visibility !== undefined && b.visibility < 0.25)) {
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
      ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
      ctx.stroke();
    }

    ctx.fillStyle = '#0284c7';
    for (const idx of [0, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
      const pt = poseLandmarks[idx];
      if (!pt || (pt.visibility !== undefined && pt.visibility < 0.25)) continue;
      ctx.beginPath();
      ctx.arc(pt.x * canvas.width, pt.y * canvas.height, idx >= 11 ? 5 : 3.2, 0, 2 * Math.PI);
      ctx.fill();
    }

    // Draw subtle body-anchored signing zone reference guide lines (forehead / chin / chest)
    if (anchor) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(28, 124, 84, 0.35)';
      ctx.lineWidth = 1.25;
      const x0 = Math.max(0, (anchor.centerX - anchor.shoulderWidth * 0.8) * canvas.width);
      const x1 = Math.min(canvas.width, (anchor.centerX + anchor.shoulderWidth * 0.8) * canvas.width);
      for (const yNorm of [anchor.foreheadY, anchor.chinY, anchor.chestY]) {
        const yPx = yNorm * canvas.height;
        ctx.beginPath();
        ctx.moveTo(x0, yPx);
        ctx.lineTo(x1, yPx);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 2. Draw articulated hands
  for (let hIdx = 0; hIdx < (hands?.length ?? 0); hIdx++) {
    const hand = hands[hIdx];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2.4;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const start = hand[startIdx];
      const end = hand[endIdx];
      ctx.beginPath();
      ctx.moveTo(start.x * canvas.width, start.y * canvas.height);
      ctx.lineTo(end.x * canvas.width, end.y * canvas.height);
      ctx.stroke();
    }
    ctx.fillStyle = hIdx === 0 ? '#1c7c54' : '#0f766e';
    for (const point of hand) {
      ctx.beginPath();
      ctx.arc(point.x * canvas.width, point.y * canvas.height, 4.2, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

/**
 * Shared webcam + MediaPipe Holistic (with Hands fallback) runner used across
 * Camera SLR, Camera Gesture/Sign Quiz, and AI Sign Sparring views.
 */
export function createSignCameraRunner({
  videoEl,
  canvasEl,
  onFrame,
  onError,
  onStatusChange,
}) {
  let instance = null;
  let stream = null;
  let rafId = null;
  let processing = false;
  let active = false;
  let generation = 0;

  const scheduleNext = () => {
    if (!active) return;
    rafId = requestAnimationFrame(tick);
  };

  const tick = async () => {
    const session = generation;
    rafId = null;
    const video = typeof videoEl === 'function' ? videoEl() : videoEl.value;
    if (!active || !video || !instance) return;
    if (!processing && video.readyState >= 2) {
      processing = true;
      try {
        await instance.send({ image: video });
      } catch {
        if (session !== generation) return;
        stop();
        onError?.('camera.unsupported');
        return;
      } finally {
        processing = false;
      }
    }
    if (session === generation) scheduleNext();
  };

  async function start() {
    if (active) return true;
    const session = ++generation;
    if (!navigator.mediaDevices?.getUserMedia) {
      onError?.('camera.denied');
      return false;
    }

    const HolisticCtor = resolveHolisticConstructor();
    const HandsCtor = resolveHandsConstructor();
    if (typeof HolisticCtor !== 'function' && typeof HandsCtor !== 'function') {
      onError?.('camera.unsupported');
      return false;
    }

    onStatusChange?.({ starting: true, active: false });
    try {
      const pending = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      // Permission may arrive after the user has left the page.
      if (session !== generation) {
        for (const track of pending.getTracks()) track.stop();
        return false;
      }
      stream = pending;
    } catch {
      if (session !== generation) return false;
      onStatusChange?.({ starting: false, active: false });
      onError?.('camera.denied');
      return false;
    }

    try {
      const video = typeof videoEl === 'function' ? videoEl() : videoEl.value;
      video.srcObject = stream;
      await video.play();
      if (session !== generation) return false;

      if (typeof HolisticCtor === 'function') {
        instance = new HolisticCtor({
          locateFile: (file) => '/mediapipe/holistic/' + file,
        });
        instance.setOptions({
          modelComplexity: 1,
          smoothLandmarks: true,
          refineFaceLandmarks: false,
          minDetectionConfidence: 0.6,
          minTrackingConfidence: 0.55,
        });
      } else {
        instance = new HandsCtor({
          locateFile: (file) => '/mediapipe/hands/' + file,
        });
        instance.setOptions({
          maxNumHands: 2,
          modelComplexity: 1,
          minDetectionConfidence: 0.65,
          minTrackingConfidence: 0.55,
        });
      }

      instance.onResults((results) => {
        if (!active || session !== generation) return;
        const canvas = typeof canvasEl === 'function' ? canvasEl() : canvasEl.value;
        const normalized = normalizeHolisticResults(results);
        drawHolisticOverlay(canvas, normalized);
        onFrame?.(normalized);
      });

      if (typeof instance.initialize === 'function') {
        await instance.initialize();
      }

      if (session !== generation) return false;
      active = true;
      onStatusChange?.({ starting: false, active: true });
      scheduleNext();
      return true;
    } catch {
      if (session !== generation) return false;
      stop();
      onError?.('camera.unsupported');
      return false;
    }
  }

  function stop() {
    generation++;
    active = false;
    onStatusChange?.({ starting: false, active: false });
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    const video = typeof videoEl === 'function' ? videoEl() : videoEl.value;
    if (video) video.srcObject = null;
    const canvas = typeof canvasEl === 'function' ? canvasEl() : canvasEl.value;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);

    if (instance) {
      const target = instance;
      instance = null;
      if (typeof target.close === 'function') target.close().catch(() => {});
    }
  }

  return { start, stop, isRunning: () => active };
}

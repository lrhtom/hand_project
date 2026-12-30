import { classifyAslFrame } from './aslClassifier.js';
import { segmentFingerspelledStream } from './englishLexicon.js';
import {
  classifySigningLocation,
  cosineSimilarity,
  dist2D,
  extract3DPalmFrame,
  extractSignFrameFeatures,
  extractUpperBodyAnchor,
  validLandmarks,
} from './handFeatures.js';

function resampleSequence(frames, targetLen = 14) {
  if (!Array.isArray(frames) || frames.length === 0) return [];
  if (frames.length === 1) return Array.from({ length: targetLen }, () => frames[0].slice());
  const out = [];
  for (let i = 0; i < targetLen; i++) {
    const pos = (i / (targetLen - 1)) * (frames.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(frames.length - 1, Math.ceil(pos));
    const alpha = pos - lo;
    const vec = new Array(frames[lo].length);
    for (let d = 0; d < vec.length; d++) {
      vec[d] = frames[lo][d] * (1 - alpha) + frames[hi][d] * alpha;
    }
    out.push(vec);
  }
  return out;
}

/**
 * Computes normalized Dynamic Time Warping (DTW) average cosine distance
 * between two multi-frame spatio-temporal sign sequences.
 */
export function dtwSequenceDistance(seqA, seqB) {
  if (
    !seqA?.length ||
    !seqB?.length ||
    !seqA[0]?.length ||
    !seqB[0]?.length ||
    seqA[0].length !== seqB[0].length
  ) {
    return Infinity;
  }
  const n = seqA.length;
  const m = seqB.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
  dp[0][0] = 0;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sim = cosineSimilarity(seqA[i - 1], seqB[j - 1]);
      const cost = 1 - Math.max(-1, Math.min(1, sim));
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[n][m] / (n + m);
}

/**
 * Browser-side spatio-temporal DTW sequence classifier for dynamic 1-hand and 2-hand signs
 * using 50-D 3D handshape + palm orientation + signing space + two-hand relation + upper-body descriptors.
 */
export class DynamicSignClassifier {
  constructor(templates = []) {
    this.templates = [];
    if (Array.isArray(templates)) {
      for (const item of templates) {
        if (
          item &&
          typeof item.label === 'string' &&
          Array.isArray(item.sequence) &&
          item.sequence.length >= 2 &&
          Array.isArray(item.sequence[0])
        ) {
          this.templates.push({
            label: item.label,
            sequence: item.sequence.map((vec) => vec.slice()),
          });
        }
      }
    }
  }

  addSequence(label, frameHandsHistory, options = {}) {
    const clean = typeof label === 'string' ? label.trim() : '';
    if (!clean || !Array.isArray(frameHandsHistory) || frameHandsHistory.length < 3) return false;
    const rawVecs = frameHandsHistory
      .map((frame) => extractSignFrameFeatures(frame.hands ?? frame, {
        anchor: frame.anchor ?? options.anchor,
        poseLandmarks: frame.poseLandmarks ?? options.poseLandmarks,
        handedness: frame.handedness?.[0] ?? options.handedness,
      }))
      .filter(Boolean);
    if (rawVecs.length < 3) return false;
    this.templates.push({
      label: clean,
      sequence: resampleSequence(rawVecs, 14),
    });
    return true;
  }

  removeLabel(label) {
    this.templates = this.templates.filter((t) => t.label !== label);
  }

  clear() {
    this.templates = [];
  }

  labelCounts() {
    const counts = {};
    for (const t of this.templates) {
      counts[t.label] = (counts[t.label] ?? 0) + 1;
    }
    return counts;
  }

  predict(frameHandsHistory, { threshold = 0.08, options = {} } = {}) {
    if (!this.templates.length || !Array.isArray(frameHandsHistory) || frameHandsHistory.length < 3) {
      return { label: null, confidence: 0, distance: Infinity, candidates: [] };
    }
    const rawVecs = frameHandsHistory
      .slice(-16)
      .map((frame) => extractSignFrameFeatures(frame.hands ?? frame, {
        anchor: frame.anchor ?? options.anchor,
        poseLandmarks: frame.poseLandmarks ?? options.poseLandmarks,
        handedness: frame.handedness?.[0] ?? options.handedness,
      }))
      .filter(Boolean);
    if (rawVecs.length < 3) {
      return { label: null, confidence: 0, distance: Infinity, candidates: [] };
    }
    const probe = resampleSequence(rawVecs, 14);
    const byLabel = new Map();

    for (const tpl of this.templates) {
      if (!tpl.sequence?.[0]?.length || tpl.sequence[0].length !== probe[0].length) {
        continue;
      }
      const dist = dtwSequenceDistance(probe, tpl.sequence);
      const prev = byLabel.get(tpl.label);
      if (prev === undefined || dist < prev) {
        byLabel.set(tpl.label, dist);
      }
    }

    const candidates = [...byLabel.entries()]
      .map(([label, distance]) => ({
        label,
        distance,
        confidence: Math.max(0, Math.min(1, 1 - distance * 2)),
      }))
      .sort((a, b) => a.distance - b.distance);

    const best = candidates[0];
    if (!best || best.distance > threshold) {
      return { label: null, confidence: best?.confidence ?? 0, distance: best?.distance ?? Infinity, candidates };
    }
    return { label: best.label, confidence: best.confidence, distance: best.distance, candidates };
  }

  serialize() {
    return JSON.stringify(this.templates);
  }

  static deserialize(json) {
    try {
      const parsed = JSON.parse(json);
      return new DynamicSignClassifier(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new DynamicSignClassifier();
    }
  }
}

/**
 * Analyzes optional Non-Manual Markers (NMMs: head nod, head shake, raised/furrowed brows)
 * from recent head/face samples.
 * Each sample may have { noseY, noseX, browRaise, browFurrow } normalized to [0..1].
 */
export function analyzeNonManualMarkers(headHistory = []) {
  if (!Array.isArray(headHistory) || headHistory.length < 2) {
    return { nmm: 'neutral', question: false, negation: false, affirmation: false };
  }
  const latest = headHistory[headHistory.length - 1];
  const xs = headHistory.map((s) => s.noseX).filter(Number.isFinite);
  const ys = headHistory.map((s) => s.noseY).filter(Number.isFinite);

  let reversalsX = 0;
  let reversalsY = 0;
  let spanX = 0;
  let spanY = 0;

  if (xs.length >= 3) {
    spanX = Math.max(...xs) - Math.min(...xs);
    let prevDir = 0;
    for (let i = 1; i < xs.length; i++) {
      const dx = xs[i] - xs[i - 1];
      if (Math.abs(dx) > 0.008) {
        const dir = Math.sign(dx);
        if (prevDir && dir !== prevDir) reversalsX++;
        prevDir = dir;
      }
    }
  }
  if (ys.length >= 3) {
    spanY = Math.max(...ys) - Math.min(...ys);
    let prevDir = 0;
    for (let i = 1; i < ys.length; i++) {
      const dy = ys[i] - ys[i - 1];
      if (Math.abs(dy) > 0.008) {
        const dir = Math.sign(dy);
        if (prevDir && dir !== prevDir) reversalsY++;
        prevDir = dir;
      }
    }
  }

  if (spanX > 0.035 && reversalsX >= 1 && spanX > spanY * 1.2) {
    return { nmm: 'shake', question: false, negation: true, affirmation: false };
  }
  if (spanY > 0.035 && reversalsY >= 1 && spanY > spanX * 1.2) {
    return { nmm: 'nod', question: false, negation: false, affirmation: true };
  }
  if ((latest?.browRaise ?? 0) >= 0.45) {
    return { nmm: 'question_brow', question: true, negation: false, affirmation: false };
  }
  if ((latest?.browFurrow ?? 0) >= 0.45) {
    return { nmm: 'wh_furrow', question: true, negation: false, affirmation: false };
  }
  return { nmm: 'neutral', question: false, negation: false, affirmation: false };
}

/**
 * Co-articulation aware continuous Sign Stream Segmenter.
 * Uses kinetic hold-move-hold wrist velocity + posture delta filtering to suppress
 * mid-air movement epenthesis while recognizing static holds and dynamic sign strokes.
 */
export class SignStreamSegmenter {
  constructor({ maxHistory = 18 } = {}) {
    this.maxHistory = maxHistory;
    this.history = [];
    this.headHistory = [];
    this.lastFeatures = null;
    this.holdFrames = 0;
    this.lastPhase = 'idle';
  }

  reset() {
    this.history = [];
    this.headHistory = [];
    this.lastFeatures = null;
    this.holdFrames = 0;
    this.lastPhase = 'idle';
  }

  pushHeadSample(sample) {
    if (!sample) return;
    this.headHistory.push(sample);
    if (this.headHistory.length > this.maxHistory) this.headHistory.shift();
  }

  /**
   * Processes one Holistic / Hands frame (upper-body pose + face + hands) and returns:
   * - token candidate (only when motion/hold phase validates it, or null during epenthesis)
   * - full 5-chereme SLR telemetry (palmFacing, location, phase, twoHanded, hasUpperBody, nmm)
   */
  processFrame({
    hands = [],
    handedness = [],
    poseLandmarks = null,
    faceLandmarks = null,
    mode = 'lexicon',
    timestamp = Date.now(),
    anchor = null,
    customClassifier = null,
    dynamicClassifier = null,
    overrideNmm = 'auto',
  }) {
    const resolvedAnchor = anchor ?? extractUpperBodyAnchor(poseLandmarks, faceLandmarks);
    if (resolvedAnchor) {
      this.pushHeadSample({
        noseX: 0.5 + ((resolvedAnchor.nose.x - resolvedAnchor.centerX) / resolvedAnchor.shoulderWidth) * 0.5,
        noseY: 0.5 + ((resolvedAnchor.nose.y - resolvedAnchor.shoulderY) / resolvedAnchor.shoulderWidth) * 0.5,
        browRaise: resolvedAnchor.browRaise ?? 0,
        browFurrow: resolvedAnchor.browFurrow ?? 0,
      });
    }

    const useManualNmm = overrideNmm && overrideNmm !== 'auto' && overrideNmm !== 'neutral';
    const nmmState = useManualNmm
      ? {
          nmm: overrideNmm,
          question: overrideNmm === 'question_brow' || overrideNmm === 'wh_furrow',
          negation: overrideNmm === 'shake',
          affirmation: overrideNmm === 'nod',
        }
      : analyzeNonManualMarkers(this.headHistory);

    if (!hands?.length || !validLandmarks(hands[0])) {
      this.history = [];
      this.lastFeatures = null;
      this.holdFrames = 0;
      this.lastPhase = 'idle';
      if (!resolvedAnchor) this.headHistory = [];
      return {
        label: null,
        confidence: 0,
        phase: 'idle',
        palmFacing: null,
        location: null,
        twoHanded: false,
        hasUpperBody: Boolean(resolvedAnchor),
        velocity: 0,
        nmm: nmmState.nmm,
      };
    }

    const primary = hands[0];
    const primarySide = handedness?.[0] ?? 'Right';
    const twoHanded = hands.length >= 2 && validLandmarks(hands[1]);
    const palmFrame = extract3DPalmFrame(primary, primarySide);
    const location = classifySigningLocation(primary, resolvedAnchor);
    const palmScale = Math.max(1e-4, dist2D(primary[0], primary[9]));

    let velocity = 0;
    if (this.history.length > 0) {
      const prev = this.history[this.history.length - 1];
      const dtSec = Math.max(0.016, (timestamp - prev.timestamp) / 1000);
      const prevWrist = prev.hands?.[0]?.[0];
      if (prevWrist) {
        velocity = (dist2D(primary[0], prevWrist) / palmScale) / dtSec;
      }
    }

    const currentFeatures = extractSignFrameFeatures(hands, {
      anchor: resolvedAnchor,
      poseLandmarks,
      handedness: primarySide,
    });
    let postureDelta = 0;
    if (this.lastFeatures && currentFeatures) {
      postureDelta = Math.max(0, 1 - cosineSimilarity(this.lastFeatures.slice(0, 28), currentFeatures.slice(0, 28)));
    }
    this.lastFeatures = currentFeatures;

    this.history.push({
      hands,
      handedness,
      poseLandmarks,
      faceLandmarks,
      anchor: resolvedAnchor,
      timestamp,
    });
    if (this.history.length > this.maxHistory) this.history.shift();

    // Hold-Move-Hold kinetic phase detection
    let phase = 'hold';
    if (velocity > 1.85 || postureDelta > 0.045) {
      phase = 'transition';
      this.holdFrames = 0;
    } else if (velocity > 0.45 && this.history.length >= 3) {
      phase = 'stroke';
      this.holdFrames = 0;
    } else {
      phase = 'hold';
      this.holdFrames++;
    }
    this.lastPhase = phase;

    let label = null;
    let confidence = 0;

    if (mode === 'custom') {
      if (dynamicClassifier && this.history.length >= 4) {
        const dtw = dynamicClassifier.predict(this.history);
        if (dtw.label) {
          label = dtw.label;
          confidence = dtw.confidence;
        }
      }
      if (!label && customClassifier && phase !== 'transition') {
        const staticRes = customClassifier.predict(primary);
        label = staticRes.label;
        confidence = staticRes.confidence;
      }
    } else if (mode === 'digits') {
      if (phase !== 'transition') {
        const res = classifyAslFrame({ mode: 'numbers', landmarks: primary, history: this.history });
        label = res.label;
        confidence = res.confidence;
      }
    } else if (mode === 'words') {
      const res = classifyAslFrame({ mode: 'words', landmarks: primary, history: this.history });
      label = res.label;
      confidence = res.confidence;
    } else {
      // Continuous Lexicon mode:
      // Dynamic multi-frame words & upper-body signs fire during 'stroke' or 'hold';
      // static fingerspelled letters only emit during stable 'hold' (filtering movement epenthesis!)
      const wordRes = classifyAslFrame({ mode: 'words', landmarks: primary, history: this.history });
      if (wordRes.label) {
        label = wordRes.label;
        confidence = wordRes.confidence;
      } else if (phase === 'hold') {
        const alphaRes = classifyAslFrame({ mode: 'alphabet', landmarks: primary, history: this.history });
        label = alphaRes.label;
        confidence = alphaRes.confidence;
      }
    }

    return {
      label,
      confidence,
      phase,
      palmFacing: palmFrame?.facing ?? null,
      location,
      twoHanded,
      hasUpperBody: Boolean(resolvedAnchor),
      velocity: Number(velocity.toFixed(2)),
      nmm: nmmState.nmm,
    };
  }
}

const WH_WORDS = new Set(['who', 'what', 'where', 'why', 'how', 'when']);
const TIME_WORDS = new Set(['today', 'tomorrow', 'yesterday', 'now', 'later', 'time']);
const NEGATION_WORDS = new Set(['no', 'not', 'never', 'nothing']);
const SUBJECT_MAP = { me: 'I', i: 'I', you: 'you', we: 'we', they: 'they', he: 'he', she: 'she' };

/**
 * Reconstructs an English sentence from ASL gloss tokens, high-school fingerspelling runs,
 * and Non-Manual Marker (NMM) grammar signals (Topic-Comment, WH-final, Negation, Y/N Question).
 */
export function glossToEnglishSentence(rawTokensOrString, { nmm = 'neutral' } = {}) {
  const tokens = Array.isArray(rawTokensOrString)
    ? rawTokensOrString.map((t) => String(t).trim()).filter(Boolean)
    : String(rawTokensOrString ?? '').trim().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) return '';

  // Step 1: Segment continuous single-letter fingerspelling runs against 4,847-word lexicon
  const expanded = [];
  let letterRun = '';
  const flushLetters = () => {
    if (!letterRun) return;
    if (letterRun.length >= 2) {
      const segmented = segmentFingerspelledStream(letterRun);
      for (const word of segmented.split(/\s+/).filter(Boolean)) {
        expanded.push(word);
      }
    } else {
      expanded.push(letterRun);
    }
    letterRun = '';
  };

  for (const tok of tokens) {
    if (/^[A-Za-z]$/.test(tok)) {
      letterRun += tok.toLowerCase();
    } else {
      flushLetters();
      expanded.push(tok.toLowerCase());
    }
  }
  flushLetters();

  // Extract time markers, WH-words, and negation flags (ASL Topic-Comment & WH-final reordering)
  const timeMarkers = [];
  const whWords = [];
  let hasNegation = nmm === 'shake';
  const core = [];

  for (const word of expanded) {
    if (TIME_WORDS.has(word) && word !== 'time') {
      timeMarkers.push(word);
    } else if (WH_WORDS.has(word)) {
      whWords.push(word);
    } else if (NEGATION_WORDS.has(word) && expanded.length > 1) {
      hasNegation = true;
    } else {
      core.push(word);
    }
  }

  // Canonicalize pronouns & OSV / SOV -> SVO light reordering
  const mapped = core.map((w) => SUBJECT_MAP[w] ?? w);
  const PLACE_DESTINATIONS = new Set(['school', 'home', 'work']);
  const subjAtOne = mapped[1] === 'I' || mapped[1] === 'you' || mapped[1] === 'we' || mapped[1] === 'they';
  if (mapped.length === 3 && subjAtOne && mapped[0] !== 'I' && mapped[0] !== 'you') {
    const [topic, subj, verb] = mapped;
    if (verb === 'go' && PLACE_DESTINATIONS.has(topic)) {
      mapped.splice(0, 3, subj, verb, 'to', topic);
    } else {
      mapped.splice(0, 3, subj, verb, topic);
    }
  } else if (mapped.length === 3 && (mapped[0] === 'I' || mapped[0] === 'you') &&
      ['want', 'need', 'like', 'love', 'know', 'study', 'learn'].includes(mapped[2])) {
    [mapped[1], mapped[2]] = [mapped[2], mapped[1]];
  }

  let bodyTokens = [];
  const isWh = whWords.length > 0;
  const isYnQuestion = !isWh && nmm === 'question_brow';

  if (isWh) {
    const wh = whWords[0];
    // Handle common "YOU NAME WHAT" -> "What is your name"
    if (wh === 'what' && mapped.includes('name') && mapped.includes('you')) {
      bodyTokens = ['what', 'is', 'your', 'name'];
    } else if ((wh === 'where' || wh === 'when') && mapped.includes('you') && mapped.includes('go')) {
      const extra = timeMarkers.length ? timeMarkers : [];
      bodyTokens = [wh, 'are', 'you', 'going', ...extra];
      timeMarkers.length = 0;
    } else if (wh === 'how' && mapped.includes('you')) {
      bodyTokens = ['how', 'are', 'you'];
    } else {
      bodyTokens = [wh, ...(hasNegation ? ['do', 'not'] : ['do']), ...mapped];
    }
  } else if (hasNegation) {
    if (mapped.length >= 2 && (mapped[0] === 'I' || mapped[0] === 'you')) {
      bodyTokens = [mapped[0], 'do', 'not', ...mapped.slice(1)];
    } else if (mapped.length === 0) {
      bodyTokens = ['no'];
    } else {
      bodyTokens = ['not', ...mapped];
    }
  } else if (isYnQuestion) {
    if (mapped.length >= 2 && (mapped[0] === 'I' || mapped[0] === 'you')) {
      bodyTokens = ['do', mapped[0], ...mapped.slice(1)];
    } else {
      bodyTokens = mapped;
    }
  } else if (timeMarkers.length > 0 && timeMarkers.includes('tomorrow') && mapped.includes('go')) {
    const goIdx = mapped.indexOf('go');
    bodyTokens = [...mapped.slice(0, goIdx), 'will', 'go', ...mapped.slice(goIdx + 1)];
  } else {
    bodyTokens = mapped;
  }

  // Re-attach trailing time marker cleanly (e.g., "I will go school tomorrow" -> smooth clause)
  if (timeMarkers.length > 0) {
    bodyTokens = [...bodyTokens, ...timeMarkers];
  }

  const joined = bodyTokens.join(' ').trim() || expanded.join(' ');
  const capitalized = joined.charAt(0).toUpperCase() + joined.slice(1);
  const punct = isWh || isYnQuestion ? '?' : (nmm === 'nod' ? '!' : '.');
  return /[.?!]$/.test(capitalized) ? capitalized : `${capitalized}${punct}`;
}

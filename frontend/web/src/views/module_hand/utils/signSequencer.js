import { normalizeWordToSignKey } from './englishLexicon.js';
import { REST_POSE, interpolatePose, resolveSignClip } from './signPoses.js';

const CHINESE_SIGN_PATTERNS = [
  ['妈妈','mother'], ['母亲','mother'], ['爸爸','father'], ['父亲','father'], ['牛奶','milk'],
  ['再说一次', 'again'],
  ['对不起', 'sorry'],
  ['谢谢', 'thanks'],
  ['你好', 'hello'],
  ['再见', 'bye'],
  ['帮助', 'help'],
  ['明白', 'understand'],
  ['为什么', 'why'],
  ['什么', 'what'],
  ['哪里', 'where'],
  ['今天', 'today'],
  ['明天', 'tomorrow'],
  ['朋友', 'friend'],
  ['学校', 'school'],
  ['学习', 'learn'],
  ['喜欢', 'like'],
  ['想要', 'want'],
  ['需要', 'need'],
  ['知道', 'know'],
  ['思考', 'think'],
  ['名字', 'name'],
  ['工作', 'work'],
  ['时间', 'time'],
  ['停止', 'stop'],
  ['更多', 'more'],
  ['等待', 'wait'],
  ['请', 'please'],
  ['是', 'yes'],
  ['不', 'no'],
  ['好', 'good'],
  ['坏', 'bad'],
  ['爱', 'love'],
  ['书', 'book'],
  ['水', 'water'],
  ['吃', 'eat'],
  ['喝', 'drink'],
  ['家', 'home'],
  ['谁', 'who'],
  ['怎么', 'how'],
  ['你', 'you'],
  ['我', 'me'],
  ['去', 'go'],
  ['来', 'come'],
  ['零', '0'],
  ['一', '1'],
  ['二', '2'],
  ['三', '3'],
  ['四', '4'],
  ['五', '5'],
  ['六', '6'],
  ['七', '7'],
  ['八', '8'],
  ['九', '9'],
];

const MULTI_WORD_PHRASES = [
  ['thank you', 'thanks'],
  ['see you', 'bye'],
  ['good bye', 'bye'],
  ['say again', 'again'],
  ['i understand', 'understand'],
];

const phraseIds = new Map([...CHINESE_SIGN_PATTERNS, ...MULTI_WORD_PHRASES]);
const chinesePatterns = CHINESE_SIGN_PATTERNS.map(([phrase]) => phrase).sort((a, b) => b.length - a.length);
const englishPatterns = MULTI_WORD_PHRASES.map(([phrase]) => phrase.replaceAll(' ', '\\s+'));
const wordPattern = new RegExp(
  [...chinesePatterns, '\\b(?:' + englishPatterns.join('|') + ')\\b', '[a-z0-9]+'].join('|'),
  'gi',
);

// Preserve offsets in the original sentence. A phrase has one sign, while
// multiple fingerspelling signs share one source word and one highlight.
export function tokenizeSentenceToSigns(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const tokens = [];
  for (const match of text.matchAll(wordPattern)) {
    const start = match.index;
    const end = start + match[0].length;
    const original = match[0].toLowerCase().replace(/\s+/g, ' ');
    const word = phraseIds.get(original) ?? original;
    const direct = resolveSignClip(word) ?? resolveSignClip(normalizeWordToSignKey(word));
    if (direct?.keyframes) {
      tokens.push({
        id: tokens.length, display: word, clipId: direct.id, clip: direct,
        kind: /^\d$/.test(direct.id) ? 'digit' : 'word',
        start, end,
      });
      continue;
    }
    const digits = /^\d+$/.test(word);
    for (let i = 0; i < word.length; i++) {
      const display = word[i].toUpperCase();
      const clip = resolveSignClip(display);
      if (!clip) continue;
      tokens.push({
        id: tokens.length, display, clipId: clip.id, clip,
        kind: digits ? 'digit' : 'letter',
        sourceWord: digits ? undefined : word,
        start: digits ? start + i : start,
        end: digits ? start + i + 1 : end,
      });
    }
  }
  return tokens;
}

export function sentenceCaptions(text, tokens) {
  const parts = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start < cursor) {
      parts.at(-1).last = token.id;
      continue;
    }
    if (cursor < token.start) parts.push({ text: text.slice(cursor, token.start) });
    parts.push({ text: text.slice(token.start, token.end), first: token.id, last: token.id });
    cursor = token.end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

// Allow a full lift from the hip more time than a small fingerspelling change.
function travelTime(from, to) {
  let distance = 0;
  for (const hand of ['leftHand', 'rightHand']) {
    const start = from.upperBody[hand][0];
    const end = to.upperBody[hand][0];
    distance = Math.max(distance, Math.hypot(...end.map((value, i) => value - start[i])));
  }
  return 130 + 840 * distance;
}

export function buildSignTimeline(input, { transitionMs = 240, holdScale = 1 } = {}) {
  const tokens = typeof input === 'string'
    ? (() => {
        const clip = resolveSignClip(input);
        return clip ? [{ id: 0, display: input, clipId: clip.id, kind: 'word', clip }] : tokenizeSentenceToSigns(input);
      })()
    : Array.isArray(input) ? input : [];

  if (tokens.length === 0) {
    return { tokens: [], segments: [], totalMs: 0 };
  }

  const segments = [];
  let cursorMs = 0;
  let prevPose = REST_POSE;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const frames = token.clip?.keyframes ?? [];
    if (frames.length === 0) continue;

    // Smooth glide transition from previous pose to the first keyframe of this sign
    const firstFrame = frames[0];
    const baseTime = token.kind === 'letter' ? transitionMs * 0.8 : transitionMs;
    const glideMs = Math.max(120, Math.round(Math.max(baseTime, travelTime(prevPose, firstFrame.pose)) / holdScale));
    segments.push({
      startMs: cursorMs,
      endMs: cursorMs + glideMs,
      fromPose: prevPose,
      toPose: firstFrame.pose,
      tokenIndex: i,
      clipId: token.clipId,
      isTransition: true,
    });
    cursorMs += glideMs;
    prevPose = firstFrame.pose;

    // Play internal motion keyframes for this sign (hold / multi-keyframe animation)
    if (frames.length === 1) {
      const holdMs = Math.max(140, Math.round((firstFrame.durationMs ?? 450) / holdScale));
      segments.push({
        startMs: cursorMs,
        endMs: cursorMs + holdMs,
        fromPose: firstFrame.pose,
        toPose: firstFrame.pose,
        tokenIndex: i,
        clipId: token.clipId,
        isTransition: false,
      });
      cursorMs += holdMs;
    } else {
      for (let k = 1; k < frames.length; k++) {
        const nextFrame = frames[k];
        const duration = Math.max(nextFrame.durationMs ?? 280, travelTime(prevPose, nextFrame.pose));
        const segMs = Math.max(120, Math.round(duration / holdScale));
        segments.push({
          startMs: cursorMs,
          endMs: cursorMs + segMs,
          fromPose: prevPose,
          toPose: nextFrame.pose,
          tokenIndex: i,
          clipId: token.clipId,
          isTransition: false,
        });
        cursorMs += segMs;
        prevPose = nextFrame.pose;
      }
      const settleMs = Math.round(140 / holdScale);
      segments.push({
        startMs: cursorMs,
        endMs: cursorMs + settleMs,
        fromPose: prevPose,
        toPose: prevPose,
        tokenIndex: i,
        clipId: token.clipId,
        isTransition: false,
      });
      cursorMs += settleMs;
    }
  }

  // Smooth return to REST_POSE
  const returnMs = Math.max(180, Math.round(Math.max(320, travelTime(prevPose, REST_POSE)) / holdScale));
  segments.push({
    startMs: cursorMs,
    endMs: cursorMs + returnMs,
    fromPose: prevPose,
    toPose: REST_POSE,
    tokenIndex: -1,
    clipId: null,
    isTransition: true,
  });
  cursorMs += returnMs;

  return { tokens, segments, totalMs: cursorMs };
}

export function sampleTimeline(timeline, elapsedMs) {
  if (!timeline?.segments?.length) {
    return { pose: REST_POSE, tokenIndex: -1, clipId: null, finished: true };
  }
  if (elapsedMs >= timeline.totalMs) {
    return { pose: REST_POSE, tokenIndex: -1, clipId: null, finished: true };
  }
  const tMs = Math.max(0, elapsedMs);
  for (const seg of timeline.segments) {
    if (tMs >= seg.startMs && tMs <= seg.endMs) {
      const span = Math.max(1, seg.endMs - seg.startMs);
      const localT = (tMs - seg.startMs) / span;
      return {
        pose: interpolatePose(seg.fromPose, seg.toPose, localT, seg.isTransition),
        tokenIndex: seg.tokenIndex,
        clipId: seg.clipId,
        finished: false,
      };
    }
  }
  return { pose: REST_POSE, tokenIndex: -1, clipId: null, finished: true };
}

/**
 * Convenience helper converting a sentence directly into a playable timeline.
 */
export function textToSignSequence(text, options = {}) {
  const tokens = tokenizeSentenceToSigns(text);
  return buildSignTimeline(tokens, options);
}

<template>
  <div class="gesture-quiz-page">
    <header class="quiz-header">
      <div>
        <div class="title-row">
          <h1>{{ isDuel ? $t('duel.kindGesture') : $t('learn.gestureQuiz') }}</h1>
          <span class="badge">{{ $t('learn.aslTag') }}</span>
          <span v-if="duelRun?.challengeCode" class="badge">{{ duelRun.challengeCode }}</span>
        </div>
        <p class="subtitle">{{ $t('learn.gestureQuizDesc') }}</p>
      </div>
      <div class="header-metrics">
        <span class="metric">{{ $t('quiz.score', { score: displayScore }) }}</span>
        <span v-if="!displayFinished && displayTotal" class="metric">
          {{ $t('quiz.question', { current: displayIndex + 1 }) }} / {{ displayTotal }}
        </span>
      </div>
    </header>

    <p v-if="duelLoading" class="card muted">{{ $t('common.loading') }}</p>
    <div v-else-if="duelError" class="card">
      <p class="alert-error" role="alert">{{ duelError }}</p>
      <RouterLink class="link-btn" to="/duel">{{ $t('quiz.duelBack') }}</RouterLink>
    </div>

    <template v-else>
      <div v-if="!isDuel" class="deck-tabs" role="tablist" :aria-label="$t('gestureQuiz.deck')">
        <button
          v-for="option in deckModes"
          :key="option.id"
          type="button"
          role="tab"
          :aria-selected="selectedDeck === option.id"
          class="tab-btn"
          :class="{ active: selectedDeck === option.id }"
          @click="changeDeck(option.id)"
        >
          {{ $t(option.labelKey) }}
        </button>
      </div>

      <div class="quiz-layout">
        <section class="card camera-panel">
          <div class="video-container">
            <video ref="videoElement" autoplay muted playsinline></video>
            <canvas ref="canvasElement" class="overlay"></canvas>
          </div>

          <div class="camera-controls">
            <button
              type="button"
              :class="isDetecting ? 'btn-secondary' : 'btn-primary'"
              :disabled="starting"
              @click="toggleCamera"
            >
              {{ starting ? $t('camera.pending') : (isDetecting ? $t('camera.stop') : $t('camera.start')) }}
            </button>
            <p class="status-text" :class="{ 'alert-error': Boolean(cameraError) }" role="status">
              <template v-if="cameraError">{{ cameraError }}</template>
              <template v-else-if="starting">{{ $t('camera.pending') }}</template>
              <template v-else-if="isDetecting">{{ $t('camera.ready') }}</template>
              <template v-else>{{ $t('gestureQuiz.startPrompt') }}</template>
            </p>
          </div>

          <div v-if="isDetecting && !cameraError" class="detection-box" role="status">
            <span v-if="detectedDisplay" class="detected-value">
              {{ $t('camera.resultLabel', { label: detectedDisplay }) }}
            </span>
            <span v-else class="muted">{{ $t(framing || 'camera.unrecognized') }}</span>
            <span class="tele-chip" :class="{ upperChip: hasUpperBody }">
              {{ hasUpperBody ? $t('slr.upperBodyActive') : $t('slr.handsOnlyFallback') }}
            </span>
          </div>
        </section>

        <section v-if="!displayFinished && currentQuestion" class="card prompt-panel">
          <p class="prompt-caption">{{ $t('gestureQuiz.promptSign') }}</p>
          <div class="target-hero">
            <NumberHandDiagram
              v-if="showHint && currentQuestion.number && currentQuestion.number >= 1 && currentQuestion.number <= 5"
              :number="currentQuestion.number"
            />
            <div class="target-word">{{ currentQuestionLabel }}</div>
          </div>

          <p v-if="currentQuestion?.mode === 'spell'" class="spelled-status">
            <span>{{ $t('gestureQuiz.spelledProgress', { letters: spelledLetters || '—' }) }}</span>
            <button
              v-if="spelledLetters"
              type="button"
              class="btn-secondary small-btn"
              @click="spelledLetters = ''"
            >
              {{ $t('gestureQuiz.clearSpelled') }}
            </button>
          </p>

          <p v-if="showHint && currentQuestionHint" class="hint-box">
            {{ currentQuestionHint }}
          </p>

          <p v-if="justMatched" class="alert-status" role="status">
            {{ $t('gestureQuiz.matchedNext') }}
          </p>

          <p v-if="submitError" class="alert-error" role="alert">{{ submitError }}</p>

          <div class="prompt-actions">
            <button
              v-if="currentQuestionHint || (currentQuestion.number >= 1 && currentQuestion.number <= 5)"
              type="button"
              class="btn-secondary"
              @click="showHint = !showHint"
            >
              {{ showHint ? $t('gestureQuiz.hideHint') : $t('gestureQuiz.showHint') }}
            </button>
            <button
              type="button"
              class="btn-secondary"
              :disabled="justMatched || submitting"
              @click="skipQuestion"
            >
              {{ $t('gestureQuiz.skip') }}
            </button>
          </div>
        </section>

        <section v-else class="card summary-panel">
          <h2>{{ $t('quiz.done') }}</h2>
          <p class="summary-score">{{ $t('quiz.result', { score: displayScore, total: displayTotal }) }}</p>
          <p class="muted">{{ $t('quiz.accuracy', { percent: accuracyPercent }) }}</p>

          <p v-if="!skippedItems.length" class="alert-status">
            {{ $t('gestureQuiz.allMatched') }}
          </p>
          <div v-else class="review-box">
            <h3>{{ $t('gestureQuiz.reviewTitle') }}</h3>
            <ul>
              <li v-for="(item, idx) in skippedItems" :key="item.id + '-' + idx">
                <strong>{{ itemLabel(item) }}</strong>
                <span v-if="itemHint(item)" class="muted"> — {{ itemHint(item) }}</span>
              </li>
            </ul>
          </div>

          <div class="summary-actions">
            <RouterLink v-if="isDuel" class="link-btn primary" to="/duel">
              {{ $t('quiz.duelBack') }}
            </RouterLink>
            <button v-else type="button" class="btn-primary" @click="buildRound">
              {{ $t('gestureQuiz.restart') }}
            </button>
            <RouterLink class="link-btn" to="/learn">{{ $t('common.back') }}</RouterLink>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute } from 'vue-router';
import NumberHandDiagram from '../components/NumberHandDiagram.vue';
import { errorKey, localized } from '../i18n/index.js';
import { api } from '../services/session.js';
import { classifyAslFrame } from '../utils/aslClassifier.js';
import { HIGH_SCHOOL_WORDS } from '../utils/englishLexicon.js';
import { framingHint } from '../utils/framing.js';
import { createSignCameraRunner } from '../utils/holisticTracker.js';

const { t, locale } = useI18n();
const route = useRoute();

const deckModes = [
  { id: 'numbers', labelKey: 'gestureQuiz.deckNumbers' },
  { id: 'alphabet', labelKey: 'gestureQuiz.deckAlphabet' },
  { id: 'course', labelKey: 'gestureQuiz.deckCourse' },
  { id: 'highschool', labelKey: 'gestureQuiz.deckHighSchool' },
];

const runId = computed(() => (typeof route.query.run === 'string' ? route.query.run : ''));
const isDuel = computed(() => Boolean(runId.value));
const duelRun = ref(null);
const duelLoading = ref(false);
const duelError = ref('');
const submitError = ref('');
const submitting = ref(false);

const selectedDeck = ref('numbers');
const catalogVocab = ref([]);
const deck = ref([]);
const currentIndex = ref(0);
const score = ref(0);
const finished = ref(false);
const showHint = ref(false);
const justMatched = ref(false);
const skippedItems = ref([]);
const spelledLetters = ref('');
let lastSpellLetter = '';
let lastSpellAt = 0;

const videoElement = ref(null);
const canvasElement = ref(null);
const isDetecting = ref(false);
const starting = ref(false);
const cameraError = ref('');
const framing = ref('');
const detectedRaw = ref(null);
const hasUpperBody = ref(false);

let cameraRunner = null;
let advanceTimer = null;
let recentPredictions = [];
let frameHistory = [];

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const fallbackCourseIds = ['one', 'two', 'three', 'four', 'five', 'hello', 'thanks', 'please', 'sorry', 'yes', 'no'];

function digitInstructionText(digit) {
  const key = 'gestureQuiz.digitHint' + digit;
  return t(key);
}

function buildRound() {
  if (advanceTimer) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }
  currentIndex.value = 0;
  score.value = 0;
  finished.value = false;
  showHint.value = false;
  justMatched.value = false;
  skippedItems.value = [];
  spelledLetters.value = '';
  lastSpellLetter = '';
  lastSpellAt = 0;
  recentPredictions = [];
  detectedRaw.value = null;
  submitError.value = '';

  if (selectedDeck.value === 'numbers') {
    deck.value = shuffle(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']).map((digit) => ({
      id: 'digit-' + digit,
      mode: 'numbers',
      expected: digit,
      number: Number(digit),
      label: digit,
      hintKey: 'gestureQuiz.digitHint' + digit,
    }));
  } else if (selectedDeck.value === 'alphabet') {
    const letters = 'ABCDEFGHIKLMNOPQRSTUVWXY'.split('');
    deck.value = shuffle(letters).slice(0, 10).map((letter) => ({
      id: 'letter-' + letter,
      mode: 'alphabet',
      expected: letter,
      label: letter,
      instructions: null,
    }));
  } else if (selectedDeck.value === 'highschool') {
    const candidates = HIGH_SCHOOL_WORDS.filter((w) => w.length >= 3 && w.length <= 6);
    deck.value = shuffle(candidates).slice(0, 10).map((word) => ({
      id: 'hs-' + word,
      mode: 'spell',
      expected: word.toUpperCase(),
      label: word,
      instructions: null,
    }));
  } else {
    const pool = catalogVocab.value.length
      ? catalogVocab.value
      : fallbackCourseIds.map((id, idx) => ({
          id,
          number: idx < 5 ? idx + 1 : null,
          label: id,
          instructions: idx < 5 ? digitInstructionText(idx + 1) : null,
        }));
    deck.value = shuffle(pool).slice(0, 10).map((entry) => ({
      id: entry.id,
      mode: entry.number ? 'numbers' : 'words',
      expected: entry.number ? String(entry.number) : entry.id,
      number: entry.number ?? null,
      label: entry.label,
      instructions: entry.instructions,
    }));
  }
}

async function loadDuelRun() {
  if (!runId.value) return;
  duelLoading.value = true;
  duelError.value = '';
  submitError.value = '';
  skippedItems.value = [];
  try {
    const { data } = await api.get('/api/learning/runs/' + encodeURIComponent(runId.value));
    if (data.mode !== 'gesture_duel') {
      duelError.value = t('error.RUN_MISSING');
      return;
    }
    duelRun.value = data;
  } catch (error) {
    duelError.value = t(errorKey(error));
  } finally {
    duelLoading.value = false;
  }
}

function changeDeck(nextDeck) {
  selectedDeck.value = nextDeck;
  buildRound();
}

const displayIndex = computed(() => (isDuel.value ? (duelRun.value?.position ?? 0) : currentIndex.value));
const displayScore = computed(() => (isDuel.value ? (duelRun.value?.score ?? 0) : score.value));
const displayTotal = computed(() => (isDuel.value ? (duelRun.value?.total ?? 0) : deck.value.length));
const displayFinished = computed(() => (isDuel.value ? Boolean(duelRun.value?.finished) : finished.value));
const currentQuestion = computed(() => (isDuel.value ? (duelRun.value?.promptItem ?? null) : (deck.value[currentIndex.value] ?? null)));

function itemLabel(item) {
  if (!item) return '';
  return typeof item.label === 'string' ? item.label : localized(item.label, locale.value);
}

function itemHint(item) {
  if (item?.hintKey) return t(item.hintKey);
  if (!item?.instructions) return '';
  return localized(item.instructions, locale.value);
}

const currentQuestionLabel = computed(() => itemLabel(currentQuestion.value));
const currentQuestionHint = computed(() => itemHint(currentQuestion.value));

const detectedDisplay = computed(() => {
  if (!detectedRaw.value) return '';
  const match = catalogVocab.value.find(
    (item) => item.id === detectedRaw.value,
  );
  return match ? localized(match.label, locale.value) : detectedRaw.value;
});

const accuracyPercent = computed(() => {
  if (!displayTotal.value) return 0;
  return Math.round((displayScore.value / displayTotal.value) * 100);
});

async function submitDuelStep(matchedFlag, questionSnapshot) {
  if (!duelRun.value || submitting.value) return;
  submitting.value = true;
  submitError.value = '';
  try {
    const { data } = await api.post(
      '/api/learning/runs/' + encodeURIComponent(duelRun.value.id) + '/gesture',
      { position: duelRun.value.position, matched: matchedFlag },
    );
    if (!matchedFlag && questionSnapshot) {
      skippedItems.value = [...skippedItems.value, questionSnapshot];
    }
    duelRun.value = data.run;
    showHint.value = false;
    recentPredictions = [];
  } catch (error) {
    submitError.value = t(errorKey(error));
  } finally {
    justMatched.value = false;
    submitting.value = false;
  }
}

function advanceLocalStep() {
  justMatched.value = false;
  showHint.value = false;
  spelledLetters.value = '';
  lastSpellLetter = '';
  lastSpellAt = 0;
  recentPredictions = [];
  if (currentIndex.value + 1 >= deck.value.length) {
    finished.value = true;
  } else {
    currentIndex.value++;
  }
}

async function skipQuestion() {
  if (displayFinished.value || !currentQuestion.value || justMatched.value || submitting.value) return;
  const snapshot = currentQuestion.value;
  if (isDuel.value) {
    await submitDuelStep(false, snapshot);
    return;
  }
  skippedItems.value = [...skippedItems.value, snapshot];
  advanceLocalStep();
}

function handleHolisticFrame(frame) {
  const { hands: multiLandmarks, handedness, poseLandmarks, faceLandmarks, anchor, hasUpperBody: bodyActive } = frame;
  hasUpperBody.value = bodyActive;

  framing.value = framingHint(multiLandmarks);
  if (framing.value) {
    recentPredictions = [];
    frameHistory = [];
    detectedRaw.value = null;
    return;
  }

  frameHistory.push({
    hands: multiLandmarks,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    timestamp: Date.now(),
  });
  if (frameHistory.length > 18) frameHistory.shift();

  const question = currentQuestion.value;
  const evalMode = question?.mode === 'spell'
    ? 'alphabet'
    : (question?.mode ?? (selectedDeck.value === 'alphabet' ? 'alphabet' : 'numbers'));
  const prediction = classifyAslFrame({
    mode: evalMode,
    landmarks: multiLandmarks[0],
    history: frameHistory,
  });

  recentPredictions.push(prediction.label);
  if (recentPredictions.length > 3) recentPredictions.shift();

  const stable =
    prediction.label !== null &&
    recentPredictions.length >= 3 &&
    recentPredictions.slice(-3).every((value) => value === prediction.label);

  if (stable) {
    detectedRaw.value = prediction.label;
    if (!displayFinished.value && !justMatched.value && !submitting.value && question) {
      if (question.mode === 'spell') {
        const now = Date.now();
        if (prediction.label !== lastSpellLetter || now - lastSpellAt >= 1000) {
          const nextChar = prediction.label;
          if (question.expected.startsWith(spelledLetters.value + nextChar)) {
            spelledLetters.value += nextChar;
          }
          lastSpellLetter = nextChar;
          lastSpellAt = now;
        }
        if (spelledLetters.value === question.expected) {
          justMatched.value = true;
          score.value++;
          advanceTimer = setTimeout(advanceLocalStep, 850);
        }
      } else if (prediction.label === question.expected) {
        justMatched.value = true;
        if (isDuel.value) {
          advanceTimer = setTimeout(() => {
            submitDuelStep(true, question);
          }, 700);
        } else {
          score.value++;
          advanceTimer = setTimeout(advanceLocalStep, 850);
        }
      }
    }
  } else if (recentPredictions.every((value) => value === null)) {
    detectedRaw.value = null;
  }
}

async function startCamera() {
  cameraError.value = '';
  detectedRaw.value = null;
  hasUpperBody.value = false;
  recentPredictions = [];
  frameHistory = [];

  if (!cameraRunner) {
    cameraRunner = createSignCameraRunner({
      videoEl: videoElement,
      canvasEl: canvasElement,
      onFrame: (frame) => {
        if (!isDetecting.value) return;
        handleHolisticFrame(frame);
      },
      onError: (key) => {
        cameraError.value = t(key);
        stopCamera();
      },
      onStatusChange: ({ starting: s, active: a }) => {
        starting.value = s;
        isDetecting.value = a;
      },
    });
  }
  await cameraRunner.start();
}

function stopCamera() {
  cameraRunner?.stop();
  isDetecting.value = false;
  starting.value = false;
  hasUpperBody.value = false;
  recentPredictions = [];
  frameHistory = [];
}

async function toggleCamera() {
  if (starting.value) return;
  if (isDetecting.value) {
    stopCamera();
  } else {
    await startCamera();
  }
}

watch(runId, (next) => {
  if (next) {
    loadDuelRun();
  } else {
    duelRun.value = null;
    buildRound();
  }
});

onMounted(async () => {
  if (canvasElement.value) {
    canvasElement.value.width = 640;
    canvasElement.value.height = 480;
  }
  try {
    const { data } = await api.get('/api/learning/catalog');
    catalogVocab.value = data.vocabulary ?? [];
  } catch {
    catalogVocab.value = [];
  }
  if (runId.value) {
    await loadDuelRun();
  } else {
    buildRound();
  }
});

onBeforeUnmount(() => {
  if (advanceTimer) clearTimeout(advanceTimer);
  stopCamera();
});
</script>

<style scoped>
.gesture-quiz-page {
  max-width: 1120px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.quiz-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  margin-bottom: 1rem;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.title-row h1 {
  margin: 0;
}

.subtitle {
  margin: 0.35rem 0 0;
  color: var(--text-muted);
}

.header-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}

.metric {
  padding: 0.35rem 0.75rem;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-weight: 700;
}

.deck-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.tab-btn {
  background: var(--surface);
}

.tab-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}

.quiz-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(290px, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.camera-panel,
.prompt-panel,
.summary-panel {
  display: grid;
  gap: 1rem;
}

.video-container {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  background: #101820;
  border-radius: 10px;
  overflow: hidden;
}

video,
.overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform: scaleX(-1);
}

video {
  object-fit: cover;
}

.camera-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.85rem;
}

.status-text {
  margin: 0;
  color: var(--text-muted);
}

.detection-box {
  padding: 0.85rem 1rem;
  border-radius: 8px;
  background: var(--surface-muted);
  font-weight: 700;
}

.detected-value {
  color: var(--primary);
  font-size: 1.15rem;
}

.tele-chip {
  margin-left: auto;
  padding: 0.16rem 0.55rem;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 600;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-muted);
}

.tele-chip.upperChip {
  color: var(--primary);
  background: var(--primary-soft);
  border-color: var(--primary);
}

.prompt-caption {
  margin: 0;
  font-weight: 600;
  color: var(--text-muted);
}

.target-hero {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.25rem;
  border-radius: 12px;
  background: var(--primary-soft);
}

.target-word {
  font-size: clamp(1.75rem, 3.5vw, 2.5rem);
  font-weight: 800;
  color: var(--primary);
}

.hint-box {
  margin: 0;
  padding: 0.85rem;
  border-radius: 8px;
  background: var(--surface-muted);
  color: var(--text);
}

.spelled-status {
  margin: 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
}

.small-btn {
  padding: 0.25rem 0.6rem;
  font-size: 0.85rem;
}

.prompt-actions,
.summary-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.summary-score {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 800;
  color: var(--primary);
}

.review-box {
  padding: 0.9rem;
  border-radius: 8px;
  background: var(--surface-muted);
}

.review-box h3 {
  margin: 0 0 0.5rem;
  font-size: 1rem;
}

.review-box ul {
  margin: 0;
  padding-left: 1.15rem;
  display: grid;
  gap: 0.35rem;
}

.link-btn {
  display: inline-block;
  padding: 0.55rem 1rem;
  border-radius: 8px;
  border: 1px solid var(--border);
  text-decoration: none;
  font-weight: 600;
  color: var(--text);
  background: var(--surface);
}

.link-btn.primary {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}

.muted {
  margin: 0;
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .quiz-layout {
    grid-template-columns: 1fr;
  }
}
</style>

<template>
  <div class="camera-page">
    <header class="camera-header">
      <div class="title-row">
        <h1>{{ $t('nav.camera') }}</h1>
        <span class="badge">{{ $t('learn.aslTag') }}</span>
        <RouterLink class="quiz-shortcut" to="/gesture_quiz">{{ $t('camera.openGestureQuiz') }}</RouterLink>
      </div>
      <p class="range-note">{{ $t('camera.range') }}</p>
    </header>

    <div class="mode-tabs" role="tablist" :aria-label="$t('camera.mode')">
      <button
        v-for="mode in classifierModes"
        :key="mode.id"
        type="button"
        role="tab"
        :aria-selected="activeMode === mode.id"
        class="tab-btn"
        :class="{ active: activeMode === mode.id }"
        @click="switchMode(mode.id)"
      >
        {{ $t(mode.labelKey) }}
      </button>
    </div>

    <div class="camera-layout">
      <section class="card viewer-card">
        <div class="video-container">
          <video ref="videoElement" autoplay muted playsinline></video>
          <canvas ref="canvasElement" class="overlay"></canvas>
        </div>

        <div class="camera-controls">
          <button
            type="button"
            :class="isDetecting ? 'btn-secondary' : 'btn-primary'"
            :disabled="starting"
            @click="toggleDetection"
          >
            {{ starting ? $t('camera.pending') : (isDetecting ? $t('camera.stop') : $t('camera.start')) }}
          </button>

          <p class="status-text" :class="{ 'alert-error': Boolean(cameraError) }" role="status">
            <template v-if="cameraError">{{ cameraError }}</template>
            <template v-else-if="starting">{{ $t('camera.pending') }}</template>
            <template v-else-if="isDetecting">{{ $t('camera.ready') }}</template>
            <template v-else>{{ $t('camera.idle') }}</template>
          </p>
        </div>

        <div v-if="isDetecting && !cameraError" class="detection-box" role="status">
          <template v-if="detectedLabel !== null">
            <span class="detected-value">
              {{
                activeMode === 'numbers'
                  ? $t('camera.result', { number: detectedLabel })
                  : $t('camera.resultLabel', { label: displayDetectedLabel })
              }}
            </span>
            <span v-if="activeMode === 'custom' && detectedConfidence > 0" class="badge">
              {{ $t('camera.confidence', { percent: Math.round(detectedConfidence * 100) }) }}
            </span>
          </template>
          <span v-else class="muted">{{ $t('camera.unrecognized') }}</span>
        </div>

        <!-- 5-Chereme Upper-Body Sign Language Recognition Telemetry & NMM Marker -->
        <div v-if="isDetecting && !cameraError" class="slr-telemetry card-sub">
          <div class="telemetry-chips">
            <span class="tele-chip" :class="{ upperChip: slrTelemetry.hasUpperBody }">
              {{ slrTelemetry.hasUpperBody ? $t('slr.upperBodyActive') : $t('slr.handsOnlyFallback') }}
            </span>
            <span v-if="slrTelemetry.palmFacing" class="tele-chip">
              {{ $t('slr.palmLabel', { value: $t('slr.palm.' + slrTelemetry.palmFacing) }) }}
            </span>
            <span v-if="slrTelemetry.location" class="tele-chip">
              {{ $t('slr.locationLabel', { value: $t('slr.loc.' + slrTelemetry.location) }) }}
            </span>
            <span class="tele-chip" :class="{ mutedChip: slrTelemetry.phase === 'transition' }">
              {{ $t('slr.phaseLabel', { value: $t('slr.phase.' + slrTelemetry.phase) }) }}
            </span>
            <span class="tele-chip">
              {{ $t('slr.handsLabel', { value: slrTelemetry.twoHanded ? $t('slr.twoHanded') : $t('slr.oneHanded') }) }}
            </span>
          </div>
          <label class="nmm-select-row">
            <span>{{ $t('slr.nmmLabel') }}</span>
            <select v-model="selectedNmm">
              <option value="auto">{{ $t('slr.nmm.auto') }}</option>
              <option value="neutral">{{ $t('slr.nmm.neutral') }}</option>
              <option value="question_brow">{{ $t('slr.nmm.question_brow') }}</option>
              <option value="wh_furrow">{{ $t('slr.nmm.wh_furrow') }}</option>
              <option value="nod">{{ $t('slr.nmm.nod') }}</option>
              <option value="shake">{{ $t('slr.nmm.shake') }}</option>
            </select>
          </label>
        </div>

        <div v-if="activeMode === 'alphabet' || activeMode === 'words'" class="spelling-box">
          <div class="spelling-head">
            <strong>{{ $t('camera.spelling') }}</strong>
            <div class="spelling-actions">
              <button
                type="button"
                class="btn-primary small-btn"
                :disabled="!detectedLabel"
                @click="appendDetectedLetter"
              >
                {{ activeMode === 'words' ? $t('ai.commitWord') : $t('camera.addLetter') }}
              </button>
              <button type="button" class="btn-secondary small-btn" @click="spelledText += ' '">
                {{ $t('camera.addSpace') }}
              </button>
              <button
                type="button"
                class="btn-secondary small-btn"
                :disabled="!spelledText.length"
                @click="spelledText = spelledText.slice(0, -1)"
              >
                {{ $t('camera.backspace') }}
              </button>
              <button
                type="button"
                class="btn-secondary small-btn"
                :disabled="!spelledText.length"
                @click="spelledText = ''"
              >
                {{ $t('camera.clearText') }}
              </button>
            </div>
          </div>
          <p class="spelling-output">{{ spelledText || $t('camera.spellingEmpty') }}</p>
          <p v-if="reconstructedEnglish" class="grammar-preview">
            <strong>{{ $t('slr.englishGrammar') }}</strong> {{ reconstructedEnglish }}
          </p>
          <div v-if="spellingSuggestions.length" class="suggestions-row">
            <span class="muted">{{ $t('ai.wordSuggestions') }}</span>
            <button
              v-for="item in spellingSuggestions"
              :key="item.word"
              type="button"
              class="suggestion-chip"
              @click="applySpellingSuggestion(item.word)"
            >
              {{ item.word }}
            </button>
          </div>
        </div>
      </section>

      <aside v-if="activeMode === 'custom'" class="card practice-card">
        <h2>{{ $t('camera.trainerTitle') }}</h2>
        <p class="muted">{{ $t('camera.trainerDesc') }}</p>

        <form class="trainer-form" @submit.prevent="captureSamples">
          <input
            v-model="customLabelInput"
            type="text"
            maxlength="32"
            :placeholder="$t('camera.labelPlaceholder')"
            :aria-label="$t('camera.labelPlaceholder')"
            required
          >
          <button
            type="submit"
            class="btn-primary"
            :disabled="!customLabelInput.trim() || capturing"
          >
            {{ $t('camera.captureSample') }}
          </button>
          <button
            type="button"
            class="btn-secondary"
            :disabled="!customLabelInput.trim() || capturing"
            @click="captureDynamicSequence"
          >
            {{ recordingDynamic ? $t('slr.recordingDynamic') : $t('slr.recordDynamic') }}
          </button>
        </form>

        <p v-if="trainerNotice" class="alert-error" role="status">{{ trainerNotice }}</p>
        <p v-if="!Object.keys(customCounts).length && !Object.keys(dynamicCounts).length" class="muted">{{ $t('camera.customEmpty') }}</p>

        <ul v-else class="sample-list">
          <li v-for="(count, label) in customCounts" :key="'s-' + label" class="sample-row">
            <div>
              <strong>{{ label }}</strong>
              <small class="muted"> · {{ $t('camera.samplesCount', { count }) }}</small>
            </div>
            <button type="button" class="btn-secondary small-btn" @click="removeCustomLabel(label)">
              {{ $t('shop.remove') }}
            </button>
          </li>
          <li v-for="(count, label) in dynamicCounts" :key="'d-' + label" class="sample-row">
            <div>
              <strong>{{ label }}</strong>
              <small class="muted"> · {{ $t('slr.dynamicSamplesCount', { count }) }}</small>
            </div>
            <button type="button" class="btn-secondary small-btn" @click="removeDynamicLabel(label)">
              {{ $t('shop.remove') }}
            </button>
          </li>
        </ul>

        <button
          v-if="Object.keys(customCounts).length || Object.keys(dynamicCounts).length"
          type="button"
          class="btn-secondary"
          @click="clearCustomSamples"
        >
          {{ $t('camera.clearSamples') }}
        </button>
      </aside>

      <aside v-else class="card practice-card">
        <h2>{{ $t('camera.practice') }}</h2>
        <p class="muted">{{ $t('camera.practicePrompt') }}</p>

        <div class="target-selector" role="group" :aria-label="$t('camera.practice')">
          <button
            v-for="item in modeTargets"
            :key="item"
            type="button"
            class="num-btn"
            :class="{ active: targetValue === item }"
            @click="selectTarget(item)"
          >
            {{ activeMode === 'words' ? wordLabel(item) : item }}
          </button>
        </div>

        <div class="target-display">
          <NumberHandDiagram
            v-if="activeMode === 'numbers' && Number(targetValue) >= 1 && Number(targetValue) <= 5"
            :number="Number(targetValue)"
          />
          <div v-else class="target-badge" aria-hidden="true">
            {{ activeMode === 'words' ? wordLabel(targetValue) : targetValue }}
          </div>

          <div>
            <p class="target-label">
              {{
                activeMode === 'numbers'
                  ? $t('camera.target', { number: targetValue })
                  : $t('camera.targetSign', { label: activeMode === 'words' ? wordLabel(targetValue) : targetValue })
              }}
            </p>
            <p v-if="activeTargetInstructions" class="muted small-note">{{ activeTargetInstructions }}</p>
            <p v-if="matched" class="alert-status" role="status">{{ $t('camera.passed') }}</p>
          </div>
        </div>

        <button type="button" class="btn-secondary" @click="nextTarget">
          {{ $t('camera.nextTarget') }}
        </button>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute } from 'vue-router';
import NumberHandDiagram from '../components/NumberHandDiagram.vue';
import { localized } from '../i18n/index.js';
import { api, user } from '../services/session.js';
import { BrowserGestureClassifier } from '../utils/aslClassifier.js';
import { suggestWordsForLetters } from '../utils/englishLexicon.js';
import { createSignCameraRunner } from '../utils/holisticTracker.js';
import {
  DynamicSignClassifier,
  SignStreamSegmenter,
  glossToEnglishSentence,
} from '../utils/signRecognitionEngine.js';

const CUSTOM_STORAGE_KEY = 'hand-project-custom-asl-v1:' + user.value.account_id;
const DYNAMIC_STORAGE_KEY = 'hand-project-dynamic-slr-v2:' + user.value.account_id;
const numberTargets = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const alphabetTargets = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const wordTargets = ['hello', 'thanks', 'please', 'sorry', 'bye', 'help', 'again', 'yes', 'no', 'understand'];

const classifierModes = [
  { id: 'numbers', labelKey: 'camera.modeNumbers' },
  { id: 'alphabet', labelKey: 'camera.modeAlphabet' },
  { id: 'words', labelKey: 'camera.modeWords' },
  { id: 'custom', labelKey: 'camera.modeCustom' },
];

const { t, locale } = useI18n();
const route = useRoute();

const videoElement = ref(null);
const canvasElement = ref(null);
const isDetecting = ref(false);
const starting = ref(false);
const cameraError = ref('');

const activeMode = ref('numbers');
const detectedLabel = ref(null);
const detectedConfidence = ref(0);
const spelledText = ref('');
const selectedNmm = ref('auto');
const slrTelemetry = ref({
  palmFacing: null,
  location: null,
  phase: 'idle',
  twoHanded: false,
  hasUpperBody: false,
  nmm: 'neutral',
});

const initialNum = Number(route.query.target);
const targetValue = ref(initialNum >= 0 && initialNum <= 9 ? String(initialNum) : '1');
const matched = ref(false);

const vocabularyMap = ref({});
const customClassifier = loadStoredClassifier();
const dynamicClassifier = loadStoredDynamicClassifier();
const customCounts = ref(customClassifier.labelCounts());
const dynamicCounts = ref(dynamicClassifier.labelCounts());
const customLabelInput = ref('');
const trainerNotice = ref('');
const capturing = ref(false);
const recordingDynamic = ref(false);

const segmenter = new SignStreamSegmenter();
let cameraRunner = null;
let recentPredictions = [];
let frameHistory = [];
let latestLandmarks = null;
let lastAutoNmm = 'neutral';

function loadStoredClassifier() {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    return raw ? BrowserGestureClassifier.deserialize(raw) : new BrowserGestureClassifier();
  } catch {
    return new BrowserGestureClassifier();
  }
}

function loadStoredDynamicClassifier() {
  try {
    const raw = localStorage.getItem(DYNAMIC_STORAGE_KEY);
    return raw ? DynamicSignClassifier.deserialize(raw) : new DynamicSignClassifier();
  } catch {
    return new DynamicSignClassifier();
  }
}

function saveCustomClassifier() {
  customCounts.value = customClassifier.labelCounts();
  dynamicCounts.value = dynamicClassifier.labelCounts();
  try {
    localStorage.setItem(CUSTOM_STORAGE_KEY, customClassifier.serialize());
    localStorage.setItem(DYNAMIC_STORAGE_KEY, dynamicClassifier.serialize());
  } catch {
    // Keep in-memory samples if storage is unavailable
  }
}

const modeTargets = computed(() => {
  if (activeMode.value === 'alphabet') return alphabetTargets;
  if (activeMode.value === 'words') return wordTargets;
  return numberTargets;
});

function wordLabel(wordId) {
  const entry = vocabularyMap.value[wordId];
  return entry ? localized(entry.label, locale.value) : wordId;
}

const displayDetectedLabel = computed(() => {
  if (detectedLabel.value === null) return '';
  if (activeMode.value === 'words') return wordLabel(detectedLabel.value);
  return detectedLabel.value;
});

const activeTargetInstructions = computed(() => {
  if (activeMode.value !== 'words') return '';
  const entry = vocabularyMap.value[targetValue.value];
  return entry ? localized(entry.instructions, locale.value) : '';
});

function switchMode(mode) {
  activeMode.value = mode;
  detectedLabel.value = null;
  detectedConfidence.value = 0;
  recentPredictions = [];
  matched.value = false;
  trainerNotice.value = '';
  if (mode === 'numbers') targetValue.value = '1';
  else if (mode === 'alphabet') targetValue.value = 'A';
  else if (mode === 'words') targetValue.value = 'hello';
}

function selectTarget(value) {
  targetValue.value = value;
  matched.value = false;
}

function nextTarget() {
  const list = modeTargets.value;
  const idx = list.indexOf(targetValue.value);
  selectTarget(list[(idx + 1) % list.length]);
}

function appendDetectedLetter() {
  if (detectedLabel.value) {
    spelledText.value += detectedLabel.value;
  }
}

const currentSpellingToken = computed(() => {
  const parts = spelledText.value.trim().split(/\s+/);
  return parts.length ? parts[parts.length - 1] : '';
});

const reconstructedEnglish = computed(() => {
  if (!spelledText.value.trim()) return '';
  const effectiveNmm = selectedNmm.value === 'auto' ? slrTelemetry.value.nmm : selectedNmm.value;
  return glossToEnglishSentence(spelledText.value, { nmm: effectiveNmm });
});

const spellingSuggestions = computed(() => {
  if (activeMode.value !== 'alphabet' || !currentSpellingToken.value) return [];
  return suggestWordsForLetters(currentSpellingToken.value, 6);
});

function applySpellingSuggestion(word) {
  const token = currentSpellingToken.value;
  if (token && spelledText.value.endsWith(token)) {
    spelledText.value = spelledText.value.slice(0, spelledText.value.length - token.length) + word.toUpperCase() + ' ';
  } else {
    spelledText.value = (spelledText.value.trim() + ' ' + word.toUpperCase() + ' ').trimStart();
  }
}

async function captureSamples() {
  const label = customLabelInput.value.trim().toUpperCase();
  if (!label) return;
  trainerNotice.value = '';
  if (!isDetecting.value || !latestLandmarks) {
    trainerNotice.value = t('camera.captureNeedHand');
    return;
  }
  capturing.value = true;
  let captured = 0;
  for (let i = 0; i < 5; i++) {
    if (latestLandmarks && customClassifier.addSample(label, latestLandmarks)) {
      captured++;
    }
    if (i < 4) await new Promise((resolve) => setTimeout(resolve, 90));
  }
  capturing.value = false;
  if (!captured) {
    trainerNotice.value = t('camera.captureNeedHand');
    return;
  }
  saveCustomClassifier();
}

async function captureDynamicSequence() {
  const label = customLabelInput.value.trim().toUpperCase();
  if (!label || capturing.value) return;
  trainerNotice.value = '';
  if (!isDetecting.value || !latestLandmarks) {
    trainerNotice.value = t('camera.captureNeedHand');
    return;
  }
  capturing.value = true;
  recordingDynamic.value = true;
  const recordedFrames = [];
  for (let i = 0; i < 14; i++) {
    if (frameHistory.length > 0) {
      const latestFrame = frameHistory[frameHistory.length - 1];
      if (latestFrame?.hands?.length) {
        recordedFrames.push({
          hands: latestFrame.hands,
          handedness: latestFrame.handedness,
          poseLandmarks: latestFrame.poseLandmarks,
          anchor: latestFrame.anchor,
        });
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  capturing.value = false;
  recordingDynamic.value = false;
  if (!dynamicClassifier.addSequence(label, recordedFrames)) {
    trainerNotice.value = t('slr.dynamicNeedFrames');
    return;
  }
  saveCustomClassifier();
}

function removeCustomLabel(label) {
  customClassifier.removeLabel(label);
  saveCustomClassifier();
}

function removeDynamicLabel(label) {
  dynamicClassifier.removeLabel(label);
  saveCustomClassifier();
}

function clearCustomSamples() {
  customClassifier.clear();
  dynamicClassifier.clear();
  saveCustomClassifier();
}

watch(
  () => route.query.target,
  (next) => {
    const num = Number(next);
    if (Number.isInteger(num) && num >= 0 && num <= 9) {
      activeMode.value = 'numbers';
      selectTarget(String(num));
    }
  },
);

function updateRecognition(frame) {
  const { hands: multiLandmarks, handedness, poseLandmarks, faceLandmarks, anchor, hasUpperBody } = frame;
  const now = Date.now();

  if (!multiLandmarks?.length) {
    latestLandmarks = null;
    recentPredictions = [];
    frameHistory = [];
    const idlePrediction = segmenter.processFrame({
      hands: [],
      handedness,
      poseLandmarks,
      faceLandmarks,
      anchor,
      mode: activeMode.value,
      timestamp: now,
      overrideNmm: selectedNmm.value,
    });
    if (selectedNmm.value === 'auto' && idlePrediction.nmm && idlePrediction.nmm !== 'neutral') {
      lastAutoNmm = idlePrediction.nmm;
    }
    slrTelemetry.value = {
      palmFacing: null,
      location: null,
      phase: 'idle',
      twoHanded: false,
      hasUpperBody,
      nmm: selectedNmm.value === 'auto' ? lastAutoNmm : selectedNmm.value,
    };
    detectedLabel.value = null;
    detectedConfidence.value = 0;
    return;
  }

  latestLandmarks = multiLandmarks[0];
  frameHistory.push({
    hands: multiLandmarks,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    timestamp: now,
  });
  if (frameHistory.length > 18) frameHistory.shift();

  const prediction = segmenter.processFrame({
    hands: multiLandmarks,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    mode: activeMode.value,
    timestamp: now,
    customClassifier,
    dynamicClassifier,
    overrideNmm: selectedNmm.value,
  });
  if (selectedNmm.value === 'auto' && prediction.nmm && prediction.nmm !== 'neutral') {
    lastAutoNmm = prediction.nmm;
  }
  slrTelemetry.value = {
    palmFacing: prediction.palmFacing,
    location: prediction.location,
    phase: prediction.phase,
    twoHanded: prediction.twoHanded,
    hasUpperBody: prediction.hasUpperBody ?? hasUpperBody,
    nmm: selectedNmm.value === 'auto' ? (prediction.nmm !== 'neutral' ? prediction.nmm : lastAutoNmm) : prediction.nmm,
  };

  recentPredictions.push(prediction.label);
  if (recentPredictions.length > 3) recentPredictions.shift();

  const stable =
    prediction.label !== null &&
    recentPredictions.length >= 2 &&
    recentPredictions.slice(-2).every((value) => value === prediction.label);

  if (stable) {
    detectedLabel.value = prediction.label;
    detectedConfidence.value = prediction.confidence ?? 0;
    if (prediction.label === targetValue.value) {
      matched.value = true;
    }
  } else if (recentPredictions.every((value) => value === null)) {
    detectedLabel.value = null;
    detectedConfidence.value = 0;
  }
}

async function startDetection() {
  cameraError.value = '';
  detectedLabel.value = null;
  detectedConfidence.value = 0;
  matched.value = false;
  recentPredictions = [];
  frameHistory = [];
  latestLandmarks = null;
  lastAutoNmm = 'neutral';

  if (!cameraRunner) {
    cameraRunner = createSignCameraRunner({
      videoEl: videoElement,
      canvasEl: canvasElement,
      onFrame: (frame) => {
        if (!isDetecting.value) return;
        updateRecognition(frame);
      },
      onError: (key) => {
        cameraError.value = t(key);
        stopDetection();
      },
      onStatusChange: ({ starting: s, active: a }) => {
        starting.value = s;
        isDetecting.value = a;
      },
    });
  }
  await cameraRunner.start();
}

function stopDetection() {
  cameraRunner?.stop();
  isDetecting.value = false;
  starting.value = false;
  latestLandmarks = null;
  frameHistory = [];
  recentPredictions = [];
  lastAutoNmm = 'neutral';
  segmenter.reset();
  slrTelemetry.value = {
    palmFacing: null,
    location: null,
    phase: 'idle',
    twoHanded: false,
    hasUpperBody: false,
    nmm: selectedNmm.value === 'auto' ? 'neutral' : selectedNmm.value,
  };
}

async function toggleDetection() {
  if (starting.value) return;
  if (isDetecting.value) {
    stopDetection();
  } else {
    await startDetection();
  }
}

onMounted(async () => {
  if (canvasElement.value) {
    canvasElement.value.width = 640;
    canvasElement.value.height = 480;
  }
  try {
    const { data } = await api.get('/api/learning/catalog');
    const map = {};
    for (const item of data.vocabulary ?? []) {
      map[item.id] = item;
    }
    vocabularyMap.value = map;
  } catch {
    // Non-blocking: fallback word IDs still display cleanly
  }
});

onBeforeUnmount(stopDetection);
</script>

<style scoped>
.camera-page {
  max-width: 1120px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.camera-header {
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

.quiz-shortcut {
  margin-left: auto;
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  background: var(--primary);
  color: #ffffff;
  text-decoration: none;
  font-weight: 600;
  font-size: 0.9rem;
}

.quiz-shortcut:hover {
  background: var(--primary-hover);
}

.range-note {
  margin: 0.4rem 0 0;
  color: var(--text-muted);
}

.mode-tabs {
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

.camera-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.75fr) minmax(290px, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.viewer-card,
.practice-card {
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
  gap: 0.9rem;
}

.status-text {
  margin: 0;
  color: var(--text-muted);
}

.detection-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.85rem 1rem;
  border-radius: 8px;
  background: var(--surface-muted);
  font-weight: 700;
}

.detected-value {
  color: var(--primary);
  font-size: 1.15rem;
}

.spelling-box {
  padding: 0.9rem;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-muted);
  display: grid;
  gap: 0.65rem;
}

.spelling-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.spelling-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.small-btn {
  padding: 0.3rem 0.6rem;
  font-size: 0.85rem;
}

.spelling-output {
  margin: 0;
  padding: 0.65rem 0.8rem;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  letter-spacing: 0.08em;
  min-height: 2.5rem;
}

.suggestions-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
}

.slr-telemetry {
  margin-top: 0.7rem;
  padding: 0.6rem 0.75rem;
  border-radius: 10px;
  background: var(--surface-muted);
  display: grid;
  gap: 0.45rem;
}

.telemetry-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.tele-chip {
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  background: var(--surface);
  border: 1px solid var(--border);
}

.tele-chip.upperChip {
  color: var(--primary);
  background: var(--primary-soft);
  border-color: var(--primary);
}

.tele-chip.mutedChip {
  color: var(--warning-text);
  border-color: var(--warning-border);
}

.nmm-select-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  font-size: 0.84rem;
}

.nmm-select-row select {
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 6px;
}

.grammar-preview {
  margin: 0;
  font-size: 0.92rem;
  color: var(--primary);
}

.suggestion-chip {
  padding: 0.2rem 0.55rem;
  font-size: 0.82rem;
  background: var(--primary-soft);
  color: var(--primary);
  border-color: transparent;
}

.practice-card h2 {
  margin: 0;
  font-size: 1.2rem;
}

.target-selector {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
  max-height: 180px;
  overflow-y: auto;
}

.num-btn {
  min-width: 40px;
  padding: 0.4rem 0.65rem;
  font-size: 0.9rem;
  background: var(--surface-muted);
}

.num-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}

.target-display {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem;
  border-radius: 10px;
  background: var(--surface-muted);
}

.target-badge {
  min-width: 78px;
  min-height: 78px;
  padding: 0.5rem;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 1.65rem;
  font-weight: 800;
  text-align: center;
}

.target-label {
  margin: 0 0 0.35rem;
  font-weight: 700;
}

.small-note {
  font-size: 0.9rem;
}

.trainer-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.trainer-form input {
  flex: 1;
  min-width: 150px;
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.sample-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 0.4rem;
}

.sample-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.45rem 0;
  border-bottom: 1px solid var(--border);
}

.muted {
  margin: 0;
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .camera-layout {
    grid-template-columns: 1fr;
  }
}
</style>

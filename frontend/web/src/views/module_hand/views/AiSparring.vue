<template>
  <div class="sparring-page">
    <header class="sparring-header">
      <div class="title-row">
        <h1>{{ $t('ai.title') }}</h1>
        <span class="badge">{{ $t('learn.aslTag') }}</span>
      </div>
      <p class="subtitle">{{ $t('ai.subtitle') }}</p>
    </header>

    <section class="card scenarios">
      <strong>{{ t('study.scene') }}</strong>
      <button v-for="id in ['hello','help','again']" :key="id" :disabled="sending || isRecording"
        :aria-pressed="scenario === id" @click="chooseScene(id)">{{ t('study.'+id) }}</button>
      <button :disabled="sending || isRecording" @click="chooseScene('')">{{ t('study.reset') }}</button>
      <button v-if="focus" :disabled="sending || isRecording" class="btn-secondary" @click="practiceFocus">
        {{ t('coach.focus') }} · {{ focus.label[locale] }} · {{ t('study.' + focus.direction) }}
      </button>
      <p v-if="selected" class="focus-note">{{ t('coach.target') }} · {{ selected.label[locale] }}</p>
      <p v-if="scenario">{{ t('study.prompt_'+scenario) }}</p>
    </section>
    <section v-if="phase" class="card run-status" role="status">
      <span>{{ t('coach.' + phase) }}</span>
      <small v-for="(tool,i) in tools" :key="i">{{ t('coach.' + tool) }}</small>
      <button v-if="sending" class="btn-secondary" @click="cancelRun">{{ t('coach.cancel') }}</button>
    </section>
    <!-- AI Provider & Session Key Settings -->
    <section class="card config-card">
      <div class="config-grid">
        <label class="field">
          <span>{{ $t('ai.provider') }}</span>
          <select v-model="provider">
            <option value="openai">{{ $t('ai.providerOpenAI') }}</option>
            <option value="deepseek">{{ $t('ai.providerDeepSeek') }}</option>
            <option value="offline">{{ $t('ai.providerOffline') }}</option>
          </select>
        </label>

        <label v-if="provider !== 'offline'" class="field">
          <span>{{ $t('ai.apiKey') }}</span>
          <div class="key-row">
            <input
              v-model="apiKey"
              type="password"
              autocomplete="off"
              :placeholder="$t('ai.apiKeyPlaceholder')"
            >
            <button v-if="apiKey" type="button" class="btn-secondary small-btn" @click="clearKey">
              {{ $t('ai.clearKey') }}
            </button>
          </div>
        </label>

        <label v-if="provider !== 'offline'" class="field">
          <span>{{ $t('ai.model') }}</span>
          <input
            v-model="modelName"
            type="text"
            :placeholder="provider === 'deepseek' ? 'deepseek-chat' : 'gpt-4o-mini'"
          >
        </label>
      </div>
    </section>

    <div class="sparring-grid">
      <!-- Left: Camera Sign Recorder with 5-second Cooldown -->
      <section class="card recorder-card">
        <div class="recorder-top">
          <label class="mode-field">
            <span>{{ $t('ai.recognitionMode') }}</span>
            <select v-model="recognitionMode">
              <option value="lexicon">{{ $t('ai.modeLexicon') }}</option>
              <option value="words">{{ $t('ai.modeWords') }}</option>
              <option value="digits">{{ $t('ai.modeDigits') }}</option>
            </select>
          </label>

          <label class="auto-send-toggle">
            <input v-model="autoSendOnStop" type="checkbox">
            <span>{{ $t('ai.autoSend') }}</span>
          </label>
        </div>

        <div class="video-container">
          <video ref="videoElement" autoplay muted playsinline></video>
          <canvas ref="canvasElement" class="overlay"></canvas>
        </div>

        <div class="recorder-controls">
          <button
            type="button"
            :class="isRecording ? 'btn-secondary' : 'btn-primary'"
            :disabled="starting"
            @click="toggleRecording"
          >
            {{ starting ? $t('camera.pending') : (isRecording ? $t('ai.stopRecording') : $t('ai.startRecording')) }}
          </button>

          <div v-if="isRecording" class="cooldown-pill">
            <span>{{ $t('ai.cooldown', { seconds: cooldownSeconds }) }}</span>
            <div class="cooldown-bar">
              <div class="cooldown-fill" :style="{ width: cooldownPercent + '%' }"></div>
            </div>
          </div>
        </div>

        <p v-if="cameraError" class="alert-error" role="alert">{{ cameraError }}</p>
        <p v-else-if="recorderNotice" class="alert-status" role="status">{{ recorderNotice }}</p>

        <div v-if="isRecording && !cameraError" class="detection-box" role="status">
          <span v-if="liveDetected" class="detected-value">
            {{ $t('camera.resultLabel', { label: liveDetected }) }}
          </span>
          <span v-else class="muted">{{ $t('camera.unrecognized') }}</span>
        </div>

        <div v-if="isRecording && !cameraError" class="slr-telemetry">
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

        <div class="nmm-bar">
          <label class="nmm-field">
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

        <div v-if="wordSuggestions.length" class="suggestions-bar">
          <span class="muted">{{ $t('ai.wordSuggestions') }}</span>
          <button
            v-for="item in wordSuggestions"
            :key="item.word"
            type="button"
            class="suggestion-chip"
            @click="acceptSuggestion(item.word)"
          >
            {{ item.word }}
          </button>
        </div>

        <div class="transcript-box">
          <label class="field">
            <span>{{ $t('ai.transcript') }}</span>
            <textarea
              v-model="transcript"
              rows="3"
              maxlength="1000"
              :placeholder="$t('ai.transcriptPlaceholder')"
            ></textarea>
          </label>
          <p v-if="reconstructedEnglish && reconstructedEnglish.toLowerCase() !== transcript.trim().toLowerCase()" class="grammar-preview">
            <strong>{{ $t('slr.englishGrammar') }}</strong> {{ reconstructedEnglish }}
          </p>
          <div class="transcript-actions">
            <button
              v-if="liveDetected && recognitionMode === 'lexicon'"
              type="button"
              class="btn-secondary small-btn"
              @click="commitCurrentToken"
            >
              {{ $t('ai.commitLetter') }}
            </button>
            <button
              type="button"
              class="btn-secondary small-btn"
              :disabled="!transcript"
              @click="transcript = ''; currentLetterBuffer = ''"
            >
              {{ $t('ai.clearTranscript') }}
            </button>
            <button
              type="button"
              class="btn-primary"
              :disabled="sending || !transcript.trim()"
              @click="sendTranscriptToAi"
            >
              {{ sending ? $t('ai.sending') : $t('ai.sendToAi') }}
            </button>
          </div>
        </div>
      </section>

      <!-- Right: 3D Dual-Arm Avatar + Conversation Log -->
      <div class="right-column">
        <section class="card avatar-card">
          <h2>{{ $t('ai.avatarPanel') }}</h2>
          <SignAvatar3D :text="active3dText" :autoplay="true" />
        </section>

        <section class="card chat-card">
          <h2>{{ $t('ai.chatHistory') }}</h2>
          <p v-if="aiError" class="alert-error" role="alert">{{ aiError }}</p>
          <p v-if="!messages.length" class="muted">{{ $t('ai.emptyChat') }}</p>
          <div v-else class="chat-list">
            <article
              v-for="(msg, index) in messages"
              :key="index"
              class="chat-bubble"
              :class="msg.role"
            >
              <div class="chat-meta">
                <strong>{{ msg.role === 'user' ? $t('ai.youLabel') : $t('ai.aiLabel') }}</strong>
                <button
                  v-if="msg.role === 'assistant'"
                  type="button"
                  class="btn-secondary small-btn"
                  @click="replayMessage(msg.content)"
                >
                  {{ $t('ai.replay3d') }}
                </button>
              </div>
              <p class="chat-text">{{ msg.content }}</p>
            </article>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import SignAvatar3D from '../components/SignAvatar3D.vue';
import { errorKey } from '../i18n/index.js';
import { api, user } from '../services/session.js';
import { suggestWordsForLetters } from '../utils/englishLexicon.js';
import { createSignCameraRunner } from '../utils/holisticTracker.js';
import { SignStreamSegmenter, glossToEnglishSentence } from '../utils/signRecognitionEngine.js';
import {
  DEFAULT_COOLDOWN_MS,
  createCooldownState,
  evaluateCooldown,
  refreshCooldown,
} from '../utils/recordingCooldown.js';

const AI_KEY_STORAGE = 'hand-project-ai-key:' + user.value.account_id;
const AI_PROVIDER_STORAGE = 'hand-project-ai-provider:' + user.value.account_id;

const { t, locale } = useI18n();

const provider = ref(loadSessionValue(AI_PROVIDER_STORAGE, 'offline'));
const apiKey = ref(loadSessionValue(AI_KEY_STORAGE, ''));
const modelName = ref('');

const recognitionMode = ref('lexicon');
const autoSendOnStop = ref(false);
const isRecording = ref(false);
const starting = ref(false);
const cameraError = ref('');
const recorderNotice = ref('');

const liveDetected = ref(null);
const transcript = ref('');
const currentLetterBuffer = ref('');
const cooldownRemainingMs = ref(DEFAULT_COOLDOWN_MS);
const selectedNmm = ref('auto');
const slrTelemetry = ref({
  palmFacing: null,
  location: null,
  phase: 'idle',
  twoHanded: false,
  hasUpperBody: false,
  nmm: 'neutral',
});

const sending = ref(false);
const aiError = ref('');
const messages = ref([]);
const active3dText = ref('hello');
const scenario = ref('');
const focus = ref(null);
const selected = ref(null);
const phase = ref('');
const tools = ref([]);
const pendingKey = 'hand.pending.' + user.value.account_id;
let activeRun = '';

function practiceFocus() {
  chooseScene(focus.value.scene);
  selected.value = focus.value;
  active3dText.value = focus.value.label.en;
}
function chooseScene(id) {
  selected.value = null;
  phase.value = '';
  tools.value = [];
  scenario.value = id;
  messages.value = [];
  transcript.value = '';
  currentLetterBuffer.value = '';
  aiError.value = '';
  active3dText.value = id || 'hello';
}

const videoElement = ref(null);
const canvasElement = ref(null);

const segmenter = new SignStreamSegmenter();
let cameraRunner = null;
let cooldownInterval = null;
let cooldownState = null;
let recentPredictions = [];
let frameHistory = [];
let lastEmittedToken = '';
let lastEmittedAt = 0;
let lastAutoNmm = 'neutral';

function loadSessionValue(key, fallback) {
  try {
    return sessionStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

watch(provider, (next) => {
  try { sessionStorage.setItem(AI_PROVIDER_STORAGE, next); } catch { /* ignore */ }
});

watch(apiKey, (next) => {
  try {
    if (next) sessionStorage.setItem(AI_KEY_STORAGE, next);
    else sessionStorage.removeItem(AI_KEY_STORAGE);
  } catch { /* ignore */ }
});

function clearKey() {
  apiKey.value = '';
}

const cooldownSeconds = computed(() => (cooldownRemainingMs.value / 1000).toFixed(1));
const cooldownPercent = computed(() => Math.round((cooldownRemainingMs.value / DEFAULT_COOLDOWN_MS) * 100));

const reconstructedEnglish = computed(() => {
  if (!transcript.value.trim()) return '';
  const effectiveNmm = selectedNmm.value === 'auto' ? slrTelemetry.value.nmm : selectedNmm.value;
  return glossToEnglishSentence(transcript.value, { nmm: effectiveNmm });
});

const wordSuggestions = computed(() => {
  if (recognitionMode.value !== 'lexicon' || !currentLetterBuffer.value) return [];
  return suggestWordsForLetters(currentLetterBuffer.value, 6);
});

function appendEnglishToken(tokenText, isLetter = false) {
  if (isLetter) {
    currentLetterBuffer.value += tokenText.toLowerCase();
    transcript.value = transcript.value
      ? transcript.value.replace(/[a-zA-Z]+$/, '') + currentLetterBuffer.value
      : currentLetterBuffer.value;
    if (!transcript.value.endsWith(currentLetterBuffer.value)) {
      transcript.value = (transcript.value.trim() + ' ' + currentLetterBuffer.value).trim();
    }
    return;
  }
  currentLetterBuffer.value = '';
  const cleanWord = tokenText === 'thanks' ? 'thank you' : tokenText === 'bye' ? 'goodbye' : tokenText;
  transcript.value = transcript.value.trim() ? `${transcript.value.trim()} ${cleanWord}` : cleanWord;
}

function acceptSuggestion(word) {
  const buf = currentLetterBuffer.value;
  if (buf && transcript.value.toLowerCase().endsWith(buf)) {
    transcript.value = transcript.value.slice(0, transcript.value.length - buf.length) + word + ' ';
  } else {
    transcript.value = (transcript.value.trim() + ' ' + word + ' ').trimStart();
  }
  currentLetterBuffer.value = '';
  if (cooldownState) {
    cooldownState = refreshCooldown(cooldownState, Date.now());
    cooldownRemainingMs.value = DEFAULT_COOLDOWN_MS;
  }
}

function commitCurrentToken() {
  if (!liveDetected.value) return;
  const now = Date.now();
  appendEnglishToken(liveDetected.value, recognitionMode.value === 'lexicon' && /^[A-Z]$/.test(liveDetected.value));
  lastEmittedToken = liveDetected.value;
  lastEmittedAt = now;
  if (cooldownState) {
    cooldownState = refreshCooldown(cooldownState, now);
    cooldownRemainingMs.value = DEFAULT_COOLDOWN_MS;
  }
}

function handleHolisticFrame(frame) {
  const { hands: multiLandmarks, handedness, poseLandmarks, faceLandmarks, anchor, hasUpperBody } = frame;
  const now = Date.now();
  const mode = recognitionMode.value === 'digits'
    ? 'digits'
    : recognitionMode.value === 'words'
      ? 'words'
      : 'lexicon';

  if (!multiLandmarks?.length) {
    recentPredictions = [];
    frameHistory = [];
    const idleRes = segmenter.processFrame({
      hands: [],
      handedness,
      poseLandmarks,
      faceLandmarks,
      anchor,
      mode,
      timestamp: now,
      overrideNmm: selectedNmm.value,
    });
    if (selectedNmm.value === 'auto' && idleRes.nmm && idleRes.nmm !== 'neutral') {
      lastAutoNmm = idleRes.nmm;
    }
    slrTelemetry.value = {
      palmFacing: null,
      location: null,
      phase: 'idle',
      twoHanded: false,
      hasUpperBody,
      nmm: selectedNmm.value === 'auto' ? lastAutoNmm : selectedNmm.value,
    };
    liveDetected.value = null;
    return;
  }

  frameHistory.push({
    hands: multiLandmarks,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    timestamp: now,
  });
  if (frameHistory.length > 18) frameHistory.shift();

  const res = segmenter.processFrame({
    hands: multiLandmarks,
    handedness,
    poseLandmarks,
    faceLandmarks,
    anchor,
    mode,
    timestamp: now,
    overrideNmm: selectedNmm.value,
  });
  if (selectedNmm.value === 'auto' && res.nmm && res.nmm !== 'neutral') {
    lastAutoNmm = res.nmm;
  }
  slrTelemetry.value = {
    palmFacing: res.palmFacing,
    location: res.location,
    phase: res.phase,
    twoHanded: res.twoHanded,
    hasUpperBody: res.hasUpperBody ?? hasUpperBody,
    nmm: selectedNmm.value === 'auto' ? (res.nmm !== 'neutral' ? res.nmm : lastAutoNmm) : res.nmm,
  };
  const detected = res.label;

  recentPredictions.push(detected);
  if (recentPredictions.length > 3) recentPredictions.shift();

  const stable =
    detected !== null &&
    recentPredictions.length >= 2 &&
    recentPredictions.slice(-2).every((value) => value === detected);

  if (stable) {
    const emitNow = Date.now();
    liveDetected.value = detected;
    if (cooldownState) {
      cooldownState = refreshCooldown(cooldownState, emitNow);
      cooldownRemainingMs.value = DEFAULT_COOLDOWN_MS;
    }

    const dwellMs = recognitionMode.value === 'lexicon' ? 1100 : 1400;
    if (detected !== lastEmittedToken || emitNow - lastEmittedAt >= dwellMs) {
      const isLetter = recognitionMode.value === 'lexicon' && /^[A-Z]$/.test(detected);
      appendEnglishToken(detected, isLetter);
      lastEmittedToken = detected;
      lastEmittedAt = emitNow;
    }
  } else if (recentPredictions.every((value) => value === null)) {
    liveDetected.value = null;
  }
}

async function startRecording() {
  cameraError.value = '';
  recorderNotice.value = '';
  liveDetected.value = null;
  recentPredictions = [];
  frameHistory = [];
  lastEmittedToken = '';
  lastEmittedAt = 0;
  lastAutoNmm = 'neutral';

  if (!cameraRunner) {
    cameraRunner = createSignCameraRunner({
      videoEl: videoElement,
      canvasEl: canvasElement,
      onFrame: (frame) => {
        if (!isRecording.value) return;
        handleHolisticFrame(frame);
      },
      onError: (key) => {
        cameraError.value = t(key);
        stopRecording(false, false);
      },
      onStatusChange: ({ starting: s, active: a }) => {
        starting.value = s;
        isRecording.value = a;
      },
    });
  }

  const ok = await cameraRunner.start();
  if (!ok) return;

  cooldownState = createCooldownState({ durationMs: DEFAULT_COOLDOWN_MS, startedAt: Date.now() });
  cooldownRemainingMs.value = DEFAULT_COOLDOWN_MS;
  cooldownInterval = setInterval(() => {
    if (!cooldownState || !isRecording.value) return;
    const status = evaluateCooldown(cooldownState, Date.now());
    cooldownRemainingMs.value = status.remainingMs;
    if (status.expired) {
      stopRecording(true, autoSendOnStop.value);
    }
  }, 100);
}

function stopRecording(autoTriggered = false, triggerAi = autoSendOnStop.value) {
  const wasRecording = isRecording.value;
  cameraRunner?.stop();
  isRecording.value = false;
  starting.value = false;
  cooldownState = null;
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

  if (cooldownInterval !== null) {
    clearInterval(cooldownInterval);
    cooldownInterval = null;
  }

  if (wasRecording) {
    recorderNotice.value = autoTriggered ? t('ai.autoStopped') : t('ai.manualStopped');
    if (triggerAi && transcript.value.trim()) {
      sendTranscriptToAi();
    }
  }
}

async function toggleRecording() {
  if (starting.value) return;
  if (isRecording.value) {
    stopRecording(false, autoSendOnStop.value);
  } else {
    await startRecording();
  }
}

function offlineFallbackReply(inputText) {
  if (selected.value) {
    const word = selected.value.label.en;
    return selected.value.direction === 'produce'
      ? 'Can you sign ' + word + '? Try it once, then compare.'
      : 'Watch this sign. What does it mean? ' + word + '.';
  }
  if (scenario.value === 'again') return 'Hello. Please help. Thank you.';
  if (scenario.value === 'help') return 'Yes. I can help. Do you understand?';
  if (scenario.value === 'hello') return 'Hello! Thank you. How are you?';
  const lower = inputText.toLowerCase();
  if (lower.includes('hello') || lower.includes('hi')) return 'Hello friend! Thank you for signing with me. How can I help you today?';
  if (lower.includes('thank')) return 'You are welcome! Please ask again if you need help.';
  if (lower.includes('help')) return 'Yes, I understand. Let us study again together today.';
  if (lower.includes('bye')) return 'Goodbye! Practice again tomorrow.';
  return 'Good job! I understand you said ' + inputText.trim() + '. Please continue.';
}

function consume(snapshot) {
  for (const event of snapshot.events) {
    if (event.phase === 'tool') tools.value.push(event.tool);
  }
  phase.value = snapshot.phase;
}

function showReply(text) {
  messages.value = [...messages.value, { role: 'assistant', content: text }];
  active3dText.value = text;
}

function forgetRun() {
  activeRun = '';
  sending.value = false;
  try { sessionStorage.removeItem(pendingKey); } catch { /* Storage is optional. */ }
}

async function cancelRun() {
  const id = activeRun;
  forgetRun();
  phase.value = 'cancelled';
  if (!id) return;
  try {
    await api.post('/api/v1/coach/runs/' + id + '/cancel');
  } catch {
    if (!activeRun) phase.value = 'cancelLocal';
  }
}

async function watchRun(id, input, payload) {
  activeRun = id;
  sending.value = true;
  phase.value = payload ? 'starting' : 'reconnecting';
  tools.value = [];
  const url = '/api/v1/coach/runs/' + id;
  let cursor = 0;
  const until = Date.now() + 32000;
  try {
    try { sessionStorage.setItem(pendingKey, id); } catch { /* Private browsing. */ }
    // A lost POST response is recovered with GET. Never send the prompt twice.
    if (payload) {
      try { await api.post(url, payload, {timeout: 4500}); }
      catch (error) { if (error.response) throw error; }
      if (id !== activeRun) {
        await api.post(url + '/cancel').catch(() => {});
        return;
      }
    }
    while (id === activeRun && Date.now() < until) {
      let data;
      try {
        const response = await api.get(url, {params: {after: cursor}, timeout: 3500});
        data = response.data;
      } catch (error) {
        if (id !== activeRun) return;
        if (error.response && error.response.status < 500) throw error;
        phase.value = 'reconnecting';
        await new Promise(resolve => setTimeout(resolve, 900));
        continue;
      }
      if (id !== activeRun) return;
      consume(data);
      cursor += data.events.length;
      if (data.phase === 'done') return showReply(data.result.reply);
      if (data.phase === 'cancelled') return;
      if (data.phase === 'failed') throw new Error(data.result.code);
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    if (id === activeRun) throw new Error('timeout');
  } catch (error) {
    if (id !== activeRun) return;
    phase.value = 'fallback';
    aiError.value = t('study.fallback');
    showReply(offlineFallbackReply(input));
  } finally {
    if (id === activeRun) forgetRun();
  }
}

async function sendTranscriptToAi() {
  const rawText = transcript.value.trim();
  if (!rawText || sending.value) return;
  const userText = reconstructedEnglish.value || rawText;
  aiError.value = '';
  const online = provider.value !== 'offline';
  if (online && apiKey.value.trim().length < 8) {
    aiError.value = t('error.AI_KEY_REQUIRED');
    return;
  }
  const nextHistory = [...messages.value, { role: 'user', content: userText }];
  const history = nextHistory.slice(-12);
  const target = selected.value?.label.en || '';
  const preview = [target, ...history.map(item => item.content)].filter(Boolean).join('\n');
  if (online && !window.confirm(t('study.consent') + '\n\n' + preview)) return;
  messages.value = nextHistory;
  transcript.value = '';
  currentLetterBuffer.value = '';
  if (!online) {
    phase.value = 'offline';
    tools.value = [];
    return showReply(offlineFallbackReply(userText));
  }
  await watchRun(crypto.randomUUID(), userText, {
    provider: provider.value, apiKey: apiKey.value.trim(),
    model: modelName.value.trim() || undefined, mode: 'chat', confirmed: true,
    scenario: scenario.value, focus: selected.value?.concept, messages: history,
  });
}

function replayMessage(content) {
  active3dText.value = '';
  requestAnimationFrame(() => {
    active3dText.value = content;
  });
}

onMounted(() => {
  api.get('/api/v1/coach/focus').then(({data}) => { focus.value = data; }).catch(() => {});
  const pending = loadSessionValue(pendingKey, '');
  if (/^[a-f0-9-]{36}$/.test(pending)) watchRun(pending, 'hello');
  if (canvasElement.value) {
    canvasElement.value.width = 640;
    canvasElement.value.height = 480;
  }
});

onBeforeUnmount(() => {
  activeRun = "";
  stopRecording(false, false);
});
</script>

<style scoped>
.run-status { display:flex; flex-wrap:wrap; gap:12px; align-items:center; padding:16px; margin-bottom:16px; }
.run-status small { border-left:2px solid var(--primary); padding-left:8px; }
.run-status button { margin-left:auto; }
.scenarios { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:16px; padding:16px; }
.scenarios p { width:100%; margin:0; }
.scenarios button[aria-pressed=true] { background:var(--primary); color:white; }
.sparring-page {
  max-width: 1180px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
  gap: 1.25rem;
}

.sparring-header .title-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.sparring-header h1 {
  margin: 0;
}

.subtitle {
  margin: 0.35rem 0 0;
  color: var(--text-muted);
}

.config-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1rem;
}

.field,
.mode-field {
  display: grid;
  gap: 0.35rem;
  font-weight: 600;
  font-size: 0.92rem;
}

.field input,
.field select,
.field textarea,
.mode-field select {
  width: 100%;
  padding: 0.5rem 0.7rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.key-row {
  display: flex;
  gap: 0.4rem;
}

.sparring-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.recorder-card,
.right-column,
.avatar-card,
.chat-card {
  display: grid;
  gap: 0.9rem;
}

.recorder-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.auto-send-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.9rem;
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

.recorder-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.cooldown-pill {
  flex: 1;
  min-width: 180px;
  display: grid;
  gap: 0.3rem;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--primary);
}

.cooldown-bar {
  height: 8px;
  border-radius: 999px;
  background: var(--surface-muted);
  overflow: hidden;
}

.cooldown-fill {
  height: 100%;
  background: var(--primary);
  transition: width 0.1s linear;
}

.detection-box {
  padding: 0.7rem 0.9rem;
  border-radius: 8px;
  background: var(--surface-muted);
  font-weight: 700;
}

.slr-telemetry {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.tele-chip {
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  background: var(--surface-muted);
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

.nmm-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

.nmm-field {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  font-size: 0.85rem;
  font-weight: 600;
}

.nmm-field select {
  padding: 0.3rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: 6px;
}

.grammar-preview {
  margin: 0;
  font-size: 0.9rem;
  color: var(--primary);
}

.detected-value {
  color: var(--primary);
}

.suggestions-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.suggestion-chip {
  padding: 0.2rem 0.6rem;
  font-size: 0.85rem;
  background: var(--primary-soft);
  color: var(--primary);
  border-color: transparent;
}

.transcript-box {
  display: grid;
  gap: 0.65rem;
}

.transcript-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.small-btn {
  padding: 0.35rem 0.7rem;
  font-size: 0.85rem;
}

.avatar-card h2,
.chat-card h2 {
  margin: 0;
  font-size: 1.15rem;
}

.chat-list {
  display: grid;
  gap: 0.75rem;
  max-height: 360px;
  overflow-y: auto;
}

.chat-bubble {
  padding: 0.8rem 0.95rem;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
}

.chat-bubble.assistant {
  background: var(--primary-soft);
  border-color: #bfe4d3;
}

.chat-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
  font-size: 0.85rem;
}

.chat-text {
  margin: 0;
  line-height: 1.5;
}

.muted {
  margin: 0;
  color: var(--text-muted);
}

@media (max-width: 960px) {
  .sparring-grid {
    grid-template-columns: 1fr;
  }
}
</style>

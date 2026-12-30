<template>
  <div class="quiz-runner">
    <p v-if="loading" class="card muted">{{ $t('common.loading') }}</p>
    <div v-else-if="loadError" class="card">
      <p class="alert-error" role="alert">{{ loadError }}</p>
      <div class="actions">
        <button type="button" class="btn-primary" @click="startRun(false)">{{ $t('common.retry') }}</button>
        <RouterLink class="link-btn" to="/learn">{{ $t('common.back') }}</RouterLink>
      </div>
    </div>

    <template v-else-if="run">
      <header class="run-header card">
        <div class="run-title">
          <h1>{{ $t(modeTitleKey) }}</h1>
          <span class="badge">{{ $t('learn.aslTag') }}</span>
        </div>

        <div class="run-metrics">
          <span class="metric">
            {{ $t('quiz.score', { score: run.score }) }}
          </span>
          <span v-if="run.lives !== null" class="metric" :aria-label="$t('quiz.lives', { count: run.lives })">
            {{ $t('quiz.lives', { count: run.lives }) }}
          </span>
          <span v-if="remainingSeconds !== null && !run.finished" class="metric timer">
            {{ $t('quiz.time', { seconds: remainingSeconds }) }}
          </span>
        </div>
      </header>

      <p v-if="actionError" class="alert-error" role="alert">{{ actionError }}</p>

      <div v-if="speedBanner" class="speed-banner" :class="speedBanner.correct ? 'alert-status' : 'alert-error'">
        <strong>{{ speedBanner.correct ? $t('quiz.correct') : $t('quiz.incorrect') }}</strong>
        <span v-if="!speedBanner.correct">
          — {{ $t('quiz.answer', { answer: localized(speedBanner.answer, locale) }) }}
        </span>
      </div>

      <!-- Active question or pending feedback -->
      <section v-if="!run.finished || pendingStep" class="question-card card">
        <div class="question-meta">
          <span class="question-number">
            {{ $t('quiz.question', { current: displayQuestionNumber }) }}
            <template v-if="run.total"> / {{ run.total }}</template>
          </span>
        </div>

        <h2 class="question-prompt">{{ localized(activeQuestion.prompt, locale) }}</h2>

        <div class="options-grid">
          <button
            v-for="(option, index) in activeQuestion.options"
            :key="index"
            type="button"
            class="option-btn"
            :class="optionClass(index)"
            :disabled="submitting || Boolean(pendingStep)"
            @click="submitAnswer(index)"
          >
            <span class="option-letter">{{ String.fromCharCode(65 + index) }}.</span>
            <span>{{ localized(option, locale) }}</span>
          </button>
        </div>

        <div v-if="pendingStep" class="feedback-box" :class="pendingStep.feedback.correct ? 'correct' : 'incorrect'">
          <p class="feedback-title">
            {{ pendingStep.feedback.correct ? $t('quiz.correct') : $t('quiz.incorrect') }}
          </p>
          <p v-if="!pendingStep.feedback.correct">
            {{ $t('quiz.answer', { answer: localized(pendingStep.feedback.answer, locale) }) }}
          </p>
          <p v-if="pendingStep.feedback.explanation" class="explanation">
            {{ $t('quiz.explanation', { text: localized(pendingStep.feedback.explanation, locale) }) }}
          </p>
          <button type="button" class="btn-primary" @click="advanceStep">
            {{ pendingStep.nextRun.finished ? $t('quiz.finish') : $t('common.next') }}
          </button>
        </div>
      </section>

      <!-- Finished summary -->
      <section v-else class="summary-card card">
        <h2 v-if="timedOut">{{ $t('quiz.deadline') }}</h2>
        <h2 v-else>{{ $t('quiz.done') }}</h2>

        <p v-if="run.total !== null" class="summary-score">
          {{ $t('quiz.result', { score: run.score, total: run.total }) }}
        </p>
        <p v-else class="summary-score">
          {{ $t('quiz.score', { score: run.score }) }} · {{ $t('quiz.totalAnswered', { count: run.position }) }}
        </p>

        <p v-if="accuracyPercent !== null" class="summary-sub">
          {{ $t('quiz.accuracy', { percent: accuracyPercent }) }}
        </p>

        <p v-if="run.points > 0" class="alert-status">
          {{ $t('quiz.points', { count: run.points }) }}
        </p>

        <p v-if="run.mode === 'bot' && run.rivalScore !== null" class="rival-score">
          {{ $t('quiz.rival', { score: run.rivalScore }) }}
        </p>

        <div class="actions">
          <button v-if="allowRestart" type="button" class="btn-primary" @click="startRun(true)">
            {{ $t('quiz.again') }}
          </button>
          <RouterLink v-if="run.mode === 'duel'" class="link-btn primary" to="/duel">
            {{ $t('quiz.duelBack') }}
          </RouterLink>
          <RouterLink v-if="isRankedMode" class="link-btn" :to="{ path: '/ranking', query: { mode: run.mode } }">
            {{ $t('quiz.viewRanking') }}
          </RouterLink>
          <RouterLink class="link-btn" to="/learn">{{ $t('common.back') }}</RouterLink>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { errorKey, localized } from '../i18n/index.js';
import { api, refreshProfile } from '../services/session.js';

const props = defineProps({
  mode: {
    type: String,
    required: true,
  },
  topic: {
    type: String,
    default: '',
  },
  runId: {
    type: String,
    default: '',
  },
  allowRestart: {
    type: Boolean,
    default: false,
  },
});

const { t, locale } = useI18n();

const run = ref(null);
const loading = ref(true);
const loadError = ref('');
const actionError = ref('');
const submitting = ref(false);
const pendingStep = ref(null);
const speedBanner = ref(null);
const remainingSeconds = ref(null);
const timedOut = ref(false);

let timerId = null;
let syncingTimeout = false;

const modeTitleMap = {
  practice: 'learn.practice',
  daily: 'learn.daily',
  exam: 'learn.exam',
  marathon: 'learn.marathon',
  endless: 'learn.endless',
  speed: 'learn.speed',
  bot: 'learn.bot',
  duel: 'learn.duel',
};

const modeTitleKey = computed(() => modeTitleMap[run.value?.mode ?? props.mode] ?? 'learn.quiz');
const isRankedMode = computed(() => ['daily', 'exam', 'marathon', 'endless', 'speed'].includes(run.value?.mode));

const activeQuestion = computed(() => pendingStep.value?.question ?? run.value?.question);
const displayQuestionNumber = computed(() => {
  if (pendingStep.value) return pendingStep.value.questionNumber;
  return (run.value?.position ?? 0) + 1;
});

const accuracyPercent = computed(() => {
  if (!run.value) return null;
  const denom = run.value.total ?? run.value.position;
  if (!denom) return 0;
  return Math.round((run.value.score / denom) * 100);
});

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

async function syncExpiredRun() {
  if (!run.value || syncingTimeout) return;
  syncingTimeout = true;
  try {
    const { data } = await api.get('/api/learning/runs/' + encodeURIComponent(run.value.id));
    run.value = data;
    if (data.finished) {
      pendingStep.value = null;
      timedOut.value = true;
      stopTimer();
      await refreshProfile();
    }
  } catch (error) {
    actionError.value = t(errorKey(error));
  } finally {
    syncingTimeout = false;
  }
}

function startTimer() {
  stopTimer();
  if (!run.value?.deadline || run.value.finished) {
    remainingSeconds.value = null;
    return;
  }
  const update = () => {
    if (!run.value?.deadline || run.value.finished) {
      remainingSeconds.value = null;
      stopTimer();
      return;
    }
    const msLeft = run.value.deadline - Date.now();
    remainingSeconds.value = Math.max(0, Math.ceil(msLeft / 1000));
    if (msLeft <= 0) {
      stopTimer();
      syncExpiredRun();
    }
  };
  update();
  timerId = setInterval(update, 250);
}

async function startRun(restart = false) {
  stopTimer();
  loading.value = true;
  loadError.value = '';
  actionError.value = '';
  pendingStep.value = null;
  speedBanner.value = null;
  timedOut.value = false;
  try {
    const { data } = props.runId && !restart
      ? await api.get('/api/learning/runs/' + encodeURIComponent(props.runId))
      : await api.post('/api/learning/runs', {
          mode: props.mode,
          topic: props.mode === 'practice' && props.topic ? props.topic : undefined,
          restart,
        });
    run.value = data;
    if (data.finished && data.deadline && data.lives !== 0 && data.total === null) {
      timedOut.value = true;
    }
    startTimer();
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
}

function optionClass(index) {
  if (!pendingStep.value) return '';
  const { submitted, correct } = pendingStep.value.feedback;
  if (index !== submitted) return '';
  return correct ? 'correct' : 'incorrect';
}

async function submitAnswer(choice) {
  if (!run.value || submitting.value || pendingStep.value || run.value.finished) return;
  submitting.value = true;
  actionError.value = '';
  const currentQuestion = run.value.question;
  const currentPos = run.value.position;
  try {
    const { data } = await api.post(
      '/api/learning/runs/' + encodeURIComponent(run.value.id) + '/answers',
      { position: currentPos, choice },
    );
    if (!data.feedback) {
      run.value = data.run;
      if (data.run.finished && data.run.deadline) timedOut.value = true;
      stopTimer();
      await refreshProfile();
      return;
    }
    if (run.value.mode === 'speed') {
      speedBanner.value = data.feedback;
      run.value = data.run;
      if (data.run.finished) {
        if (data.run.deadline) timedOut.value = true;
        stopTimer();
        await refreshProfile();
      }
      return;
    }
    pendingStep.value = {
      question: currentQuestion,
      questionNumber: currentPos + 1,
      feedback: data.feedback,
      nextRun: data.run,
    };
  } catch (error) {
    actionError.value = t(errorKey(error));
  } finally {
    submitting.value = false;
  }
}

async function advanceStep() {
  if (!pendingStep.value) return;
  const nextRun = pendingStep.value.nextRun;
  pendingStep.value = null;
  run.value = nextRun;
  if (nextRun.finished) {
    stopTimer();
    await refreshProfile();
  }
}

watch(
  () => [props.mode, props.topic, props.runId],
  () => {
    startRun(false);
  },
  { immediate: true },
);

onBeforeUnmount(stopTimer);
</script>

<style scoped>
.quiz-runner {
  max-width: 720px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
  gap: 1.25rem;
}

.run-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.run-title {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.run-title h1 {
  margin: 0;
  font-size: 1.35rem;
}

.run-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.metric {
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  background: var(--surface-muted);
  font-weight: 600;
  font-size: 0.9rem;
}

.metric.timer {
  background: var(--primary-soft);
  color: var(--primary);
}

.speed-banner {
  margin: 0;
}

.question-card {
  display: grid;
  gap: 1.15rem;
}

.question-number {
  font-weight: 700;
  color: var(--text-muted);
}

.question-prompt {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.5;
}

.options-grid {
  display: grid;
  gap: 0.75rem;
}

.option-btn {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  text-align: left;
  padding: 0.85rem 1rem;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  font-weight: 500;
}

.option-btn:hover:not(:disabled) {
  background: var(--surface-muted);
}

.option-btn.correct {
  background: var(--success-soft);
  border-color: var(--success);
  color: var(--success);
}

.option-btn.incorrect {
  background: var(--danger-soft);
  border-color: var(--danger);
  color: var(--danger);
}

.option-letter {
  font-weight: 700;
}

.feedback-box {
  padding: 1rem;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

.feedback-box.correct {
  background: var(--success-soft);
  border-color: #bce3cb;
}

.feedback-box.incorrect {
  background: var(--danger-soft);
  border-color: #f7c7c4;
}

.feedback-box p {
  margin: 0;
}

.feedback-title {
  font-weight: 700;
}

.explanation {
  color: var(--text-muted);
}

.summary-card {
  text-align: center;
  display: grid;
  gap: 0.85rem;
  justify-items: center;
}

.summary-card h2,
.summary-card p {
  margin: 0;
}

.summary-score {
  font-size: 1.65rem;
  font-weight: 800;
  color: var(--primary);
}

.summary-sub,
.rival-score {
  color: var(--text-muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.link-btn {
  display: inline-block;
  padding: 0.55rem 1.05rem;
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
  color: var(--text-muted);
}
</style>

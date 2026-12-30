<template>
  <div class="learn-container">
    <header class="learn-header">
      <div>
        <div class="title-row">
          <h1>{{ $t('learn.title') }}</h1>
          <span class="badge">{{ $t('learn.aslTag') }}</span>
        </div>
        <p class="subtitle">{{ $t('learn.libraryDesc') }}</p>
      </div>

      <div class="progress-card card">
        <div class="progress-top">
          <strong>{{ $t('learn.recent') }}</strong>
          <span>{{ $t('learn.progress', { done: completed.length, total: topics.length }) }}</span>
        </div>
        <div class="progress-track" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" :style="{ width: progressPercent + '%' }"></div>
        </div>
      </div>
    </header>

    <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
    <p v-else-if="loadError" class="alert-error" role="alert">{{ loadError }}</p>

    <template v-else>
      <!-- Short lessons -->
      <section class="section-block">
        <div class="section-head">
          <h2>{{ $t('learn.lessons') }}</h2>
          <p>{{ $t('learn.lessonDesc') }}</p>
        </div>

        <div class="lesson-grid">
          <article v-for="topic in topics" :key="topic.id" class="card lesson-card">
            <div class="lesson-top">
              <span class="badge">{{ topic.signLanguage || 'ASL' }}</span>
              <span v-if="isCompleted(topic.id)" class="badge done-badge">{{ $t('learn.completed') }}</span>
            </div>
            <h3>{{ localized(topic.title, locale) }}</h3>
            <p class="lesson-intro">{{ localized(topic.intro, locale) }}</p>
            <div class="lesson-footer">
              <small>{{ $t('learn.signsCount', { count: signsForTopic(topic.id).length }) }}</small>
              <button type="button" class="btn-primary" @click="openLesson(topic)">
                {{ isCompleted(topic.id) ? $t('learn.study') : $t('learn.resume') }}
              </button>
            </div>
          </article>
        </div>
      </section>

      <!-- Active lesson drawer / panel -->
      <section v-if="activeLesson" ref="lessonPanel" class="lesson-viewer card">
        <div class="viewer-header">
          <div>
            <span class="badge">{{ activeLesson.signLanguage || 'ASL' }}</span>
            <h2>{{ localized(activeLesson.title, locale) }}</h2>
            <p>{{ localized(activeLesson.intro, locale) }}</p>
          </div>
          <button type="button" class="btn-secondary" @click="activeLesson = null">
            {{ $t('common.close') }}
          </button>
        </div>

        <div class="viewer-signs">
          <article v-for="sign in signsForTopic(activeLesson.id)" :key="sign.id" class="viewer-sign">
            <NumberHandDiagram v-if="sign.number" :number="sign.number" />
            <div>
              <h3>{{ localized(sign.label, locale) }}</h3>
              <p>{{ localized(sign.instructions, locale) }}</p>
            </div>
          </article>
        </div>

        <p v-if="lessonNotice" class="alert-status" role="status">{{ lessonNotice }}</p>
        <p v-if="lessonError" class="alert-error" role="alert">{{ lessonError }}</p>

        <div class="viewer-actions">
          <button
            v-if="!isCompleted(activeLesson.id)"
            type="button"
            class="btn-primary"
            :disabled="completingLesson"
            @click="completeLesson(activeLesson.id)"
          >
            {{ $t('learn.complete') }}
          </button>
          <span v-else class="badge done-badge">{{ $t('learn.completed') }}</span>

          <RouterLink
            class="link-btn"
            :to="{ path: '/quiz', query: { mode: 'practice', topic: activeLesson.id } }"
          >
            {{ $t('learn.practiceThisTopic') }}
          </RouterLink>
          <small class="muted">{{ $t('learn.lessonReward') }}</small>
        </div>
      </section>

      <!-- Practice & Challenge modes -->
      <section class="section-block">
        <div class="card-grid">
          <article class="card mode-card">
            <h3>{{ $t('learn.practice') }}</h3>
            <p>{{ $t('learn.practiceDesc') }}</p>
            <label class="topic-select-label">
              <span>{{ $t('learn.selectTopic') }}</span>
              <select v-model="practiceTopic">
                <option value="">{{ $t('learn.allTopics') }}</option>
                <option v-for="topic in topics" :key="topic.id" :value="topic.id">
                  {{ localized(topic.title, locale) }}
                </option>
              </select>
            </label>
            <button type="button" class="btn-primary" @click="startPractice">
              {{ $t('learn.start') }}
            </button>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.vocab') }}</h3>
            <p>{{ $t('learn.libraryDesc') }}</p>
            <RouterLink class="link-btn primary" to="/trans">{{ $t('nav.translate') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.daily') }}</h3>
            <p>{{ $t('learn.dailyDesc') }}</p>
            <RouterLink class="link-btn primary" to="/daily_5">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.exam') }}</h3>
            <p>{{ $t('learn.examDesc') }}</p>
            <RouterLink class="link-btn primary" :to="{ path: '/quiz', query: { mode: 'exam' } }">
              {{ $t('learn.start') }}
            </RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.marathon') }}</h3>
            <p>{{ $t('learn.marathonDesc') }}</p>
            <RouterLink class="link-btn primary" to="/marathon">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.endless') }}</h3>
            <p>{{ $t('learn.endlessDesc') }}</p>
            <RouterLink class="link-btn primary" to="/quiz_endless">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.speed') }}</h3>
            <p>{{ $t('learn.speedDesc') }}</p>
            <RouterLink class="link-btn primary" :to="{ path: '/quiz', query: { mode: 'speed' } }">
              {{ $t('learn.start') }}
            </RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.bot') }}</h3>
            <p>{{ $t('learn.botDesc') }}</p>
            <RouterLink class="link-btn primary" :to="{ path: '/quiz', query: { mode: 'bot' } }">
              {{ $t('learn.start') }}
            </RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.duel') }}</h3>
            <p>{{ $t('learn.duelDesc') }}</p>
            <RouterLink class="link-btn primary" to="/duel">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.ranking') }}</h3>
            <p>{{ $t('learn.rankingDesc') }}</p>
            <RouterLink class="link-btn primary" to="/ranking">{{ $t('learn.ranking') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('nav.camera') }}</h3>
            <p>{{ $t('learn.cameraDesc') }}</p>
            <RouterLink class="link-btn primary" to="/al_trans">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('learn.gestureQuiz') }}</h3>
            <p>{{ $t('learn.gestureQuizDesc') }}</p>
            <RouterLink class="link-btn primary" to="/gesture_quiz">{{ $t('learn.start') }}</RouterLink>
          </article>

          <article class="card mode-card">
            <h3>{{ $t('nav.aiSparring') }}</h3>
            <p>{{ $t('learn.aiSparringDesc') }}</p>
            <RouterLink class="link-btn primary" to="/ai_sparring">{{ $t('learn.start') }}</RouterLink>
          </article>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRouter } from 'vue-router';
import NumberHandDiagram from '../components/NumberHandDiagram.vue';
import { errorKey, localized } from '../i18n/index.js';
import { api, refreshProfile } from '../services/session.js';

const { t, locale } = useI18n();
const router = useRouter();

const topics = ref([]);
const vocabulary = ref([]);
const completed = ref([]);
const loading = ref(true);
const loadError = ref('');

const activeLesson = ref(null);
const lessonPanel = ref(null);
const completingLesson = ref(false);
const lessonNotice = ref('');
const lessonError = ref('');
const practiceTopic = ref('');

const progressPercent = computed(() => {
  if (!topics.value.length) return 0;
  return Math.round((completed.value.length / topics.value.length) * 100);
});

function isCompleted(topicId) {
  return completed.value.includes(topicId);
}

function signsForTopic(topicId) {
  return vocabulary.value.filter((entry) => entry.topic === topicId);
}

async function openLesson(topic) {
  activeLesson.value = topic;
  lessonNotice.value = '';
  lessonError.value = '';
  await nextTick();
  lessonPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function completeLesson(lessonId) {
  completingLesson.value = true;
  lessonNotice.value = '';
  lessonError.value = '';
  try {
    const { data } = await api.post('/api/learning/lessons/' + encodeURIComponent(lessonId) + '/complete');
    if (!completed.value.includes(lessonId)) {
      completed.value = [...completed.value, lessonId];
    }
    if (data.points > 0) {
      lessonNotice.value = t('learn.lessonDoneNotice', {
        points: data.points,
        credits: data.currencyAdded ?? 5,
      });
      await refreshProfile();
    }
  } catch (error) {
    lessonError.value = t(errorKey(error));
  } finally {
    completingLesson.value = false;
  }
}

function startPractice() {
  const query = practiceTopic.value ? { mode: 'practice', topic: practiceTopic.value } : { mode: 'practice' };
  router.push({ path: '/quiz', query });
}

onMounted(async () => {
  loading.value = true;
  loadError.value = '';
  try {
    const { data } = await api.get('/api/learning/catalog');
    topics.value = data.topics ?? [];
    vocabulary.value = data.vocabulary ?? [];
    completed.value = data.completed ?? [];
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.learn-container {
  max-width: 1140px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
  gap: 1.75rem;
}

.learn-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1.25rem;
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

.progress-card {
  min-width: 260px;
  flex: 0 1 340px;
}

.progress-top {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.5rem;
  font-size: 0.92rem;
}

.progress-track {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-muted);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--primary);
  transition: width 0.3s ease;
}

.section-block {
  display: grid;
  gap: 1rem;
}

.section-head h2,
.section-head p {
  margin: 0;
}

.section-head p {
  color: var(--text-muted);
  margin-top: 0.25rem;
}

.lesson-grid,
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 1.2rem;
}

.lesson-card,
.mode-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.8rem;
}

.lesson-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.done-badge {
  background: var(--success-soft);
  color: var(--success);
}

.lesson-card h3,
.mode-card h3 {
  margin: 0;
  color: var(--primary);
}

.lesson-intro,
.mode-card p {
  margin: 0;
  color: var(--text-muted);
  line-height: 1.5;
}

.lesson-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}

.lesson-viewer {
  display: grid;
  gap: 1.25rem;
  border-color: var(--primary);
}

.viewer-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
}

.viewer-header h2 {
  margin: 0.4rem 0 0.25rem;
}

.viewer-header p {
  margin: 0;
  color: var(--text-muted);
}

.viewer-signs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 0.9rem;
}

.viewer-sign {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding: 0.85rem;
  border-radius: 10px;
  background: var(--surface-muted);
}

.viewer-sign h3 {
  margin: 0 0 0.25rem;
  font-size: 1.05rem;
}

.viewer-sign p {
  margin: 0;
  font-size: 0.92rem;
  color: var(--text-muted);
}

.viewer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.85rem;
}

.topic-select-label {
  display: grid;
  gap: 0.35rem;
  font-size: 0.9rem;
  font-weight: 600;
}

.topic-select-label select {
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.link-btn {
  display: inline-block;
  text-align: center;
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
  color: var(--text-muted);
}
</style>

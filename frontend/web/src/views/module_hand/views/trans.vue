<template>
  <div class="lookup-container">
    <header class="lookup-header">
      <div class="title-row">
        <h1>{{ $t('nav.translate') }}</h1>
        <span class="badge">{{ $t('learn.aslTag') }}</span>
      </div>
      <p class="desc">{{ $t('lookup.desc') }}</p>
    </header>

    <div class="top-workspace">
      <!-- 3D Dual-Arm Modeling Stage -->
      <section class="card avatar-panel">
        <div class="avatar-head">
          <h2>{{ $t('lookup.dictTitle') }}</h2>
          <span v-if="previewLabel" class="badge">{{ previewLabel }}</span>
        </div>
        <small v-if="inputTokens.some(token => ['mother','father','milk'].includes(token.clipId))">{{ $t('lookup.previewOnly') }}</small>
        <SignAvatar3D ref="signer" :text="previewText" :sign-id="previewSignId" show-captions :autoplay="true" />
      </section>

      <!-- Sentence-to-Sign Translator (uses same 3D Dual-Arm playback with transitions) -->
      <section class="card translator-panel">
        <h2>{{ $t('lookup.sentenceTitle') }}</h2>
        <form class="sentence-form" @submit.prevent="translateSentence">
          <textarea
            v-model="sentenceInput"
            :disabled="exporting"
            rows="4"
            maxlength="400"
            :placeholder="$t('lookup.sentencePlaceholder')"
            :aria-label="$t('lookup.sentenceTitle')"
          ></textarea>
          <div class="sentence-actions">
            <button type="submit" class="btn-primary" :disabled="!sentenceInput.trim() || exporting">
              {{ $t('lookup.translateBtn') }}
            </button>
            <button v-if="exporting" type="button" class="btn-secondary" @click="cancelExport">
              {{ $t('lookup.cancelExport') }}
            </button>
            <button
              v-else
              type="button"
              class="btn-secondary export-video"
              :disabled="!sentenceInput.trim() || !signer?.ready"
              @click="downloadVideo"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
              </svg>
              {{ $t('lookup.exportVideo') }}
            </button>
          </div>
          <div v-if="exporting" class="export-progress">
            <progress :value="progress" max="100" :aria-label="$t('lookup.exportVideo')" />
            <span>{{ progress }}%</span>
          </div>
          <small role="status" class="export-note">{{ $t(exportStatus || 'lookup.exportHint') }}</small>
          <small v-if="unmatched" class="export-note">{{ $t('lookup.unmatched', { words: unmatched }) }}</small>
        </form>
      </section>
    </div>

    <!-- Dictionary Search & Category Tabs -->
    <div class="controls card">
      <div class="dict-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="filter-btn"
          :class="{ active: activeTab === 'course' }"
          @click="activeTab = 'course'"
        >
          {{ $t('lookup.tabCourse') }}
        </button>
        <button
          type="button"
          role="tab"
          class="filter-btn"
          :class="{ active: activeTab === 'highschool' }"
          @click="activeTab = 'highschool'"
        >
          {{ $t('lookup.tabHighSchool', { count: HIGH_SCHOOL_WORDS.length }) }}
        </button>
        <button
          type="button"
          role="tab"
          class="filter-btn"
          :class="{ active: activeTab === 'alphanum' }"
          @click="activeTab = 'alphanum'"
        >
          {{ $t('lookup.tabAlphaNum') }}
        </button>
      </div>

      <input
        v-model="query"
        type="search"
        class="search-input"
        :placeholder="$t('lookup.placeholder')"
        :aria-label="$t('common.search')"
      >

      <div v-if="activeTab === 'course'" class="topic-filters" role="group" :aria-label="$t('learn.selectTopic')">
        <button
          type="button"
          class="filter-btn"
          :class="{ active: selectedTopic === 'all' }"
          @click="selectedTopic = 'all'"
        >
          {{ $t('lookup.all') }}
        </button>
        <button
          v-for="topic in topics"
          :key="topic.id"
          type="button"
          class="filter-btn"
          :class="{ active: selectedTopic === topic.id }"
          @click="selectedTopic = topic.id"
        >
          {{ localized(topic.title, locale) }}
        </button>
      </div>
    </div>

    <!-- Tab 1: Course Vocabulary Cards -->
    <template v-if="activeTab === 'course'">
      <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
      <p v-else-if="loadError" class="alert-error" role="alert">{{ loadError }}</p>
      <p v-else-if="!filteredSigns.length" class="card muted">{{ $t('lookup.noMatch') }}</p>

      <div v-else class="sign-grid">
        <article v-for="item in filteredSigns" :key="item.id" class="sign-card card">
          <div class="sign-top">
            <div>
              <h2>{{ localized(item.label, locale) }}</h2>
              <p class="secondary-label">{{ secondaryLabel(item.label) }}</p>
            </div>
            <span class="badge">{{ topicTitle(item.topic) }} · {{ item.signLanguage || 'ASL' }}</span>
          </div>

          <div class="sign-body">
            <NumberHandDiagram v-if="item.number" :number="item.number" />
            <p class="instructions">{{ localized(item.instructions, locale) }}</p>
          </div>

          <div class="sign-actions">
            <button
              type="button"
              class="btn-primary small-btn"
              @click="previewSign(item.number ? String(item.number) : item.id, localized(item.label, locale))"
            >
              {{ $t('lookup.preview3d') }}
            </button>
            <RouterLink
              v-if="item.number"
              class="camera-link"
              :to="{ path: '/al_trans', query: { target: item.number } }"
            >
              {{ $t('lookup.practiceCamera') }}
            </RouterLink>
          </div>
        </article>
      </div>
    </template>

    <!-- Tab 2: High-School English Lexicon (4,800+ words) -->
    <section v-else-if="activeTab === 'highschool'" class="card">
      <p class="muted hint-text">{{ $t('lookup.highSchoolHint', { count: HIGH_SCHOOL_WORDS.length }) }}</p>
      <p v-if="!filteredHighSchoolWords.length" class="muted">{{ $t('lookup.noMatch') }}</p>
      <div v-else class="word-pill-grid">
        <button
          v-for="word in filteredHighSchoolWords"
          :key="word"
          type="button"
          class="word-pill"
          @click="previewWordOrPhrase(word)"
        >
          {{ word }}
        </button>
      </div>
    </section>

    <!-- Tab 3: Alphabet A-Z & Digits 0-9 -->
    <section v-else class="card">
      <div class="word-pill-grid">
        <button
          v-for="token in filteredAlphaNum"
          :key="token"
          type="button"
          class="word-pill alpha-pill"
          @click="previewSign(token, token)"
        >
          {{ token }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import NumberHandDiagram from '../components/NumberHandDiagram.vue';
import SignAvatar3D from '../components/SignAvatar3D.vue';
import { errorKey, localized } from '../i18n/index.js';
import { api } from '../services/session.js';
import { HIGH_SCHOOL_WORDS, searchHighSchoolWords } from '../utils/englishLexicon.js';
import { sentenceCaptions, tokenizeSentenceToSigns } from '../utils/signSequencer.js';

const { t, locale } = useI18n();

const topics = ref([]);
const vocabulary = ref([]);
const query = ref('');
const activeTab = ref('course');
const selectedTopic = ref('all');
const loading = ref(true);
const loadError = ref('');

const sentenceInput = ref('Hello, thank you for your help!');
const signer = ref(null);
const exporting = ref(false);
const progress = ref(0);
const exportStatus = ref('');
const inputTokens = computed(() => tokenizeSentenceToSigns(sentenceInput.value.trim()));
const unmatched = computed(() => sentenceCaptions(sentenceInput.value.trim(), inputTokens.value)
  .filter(part => part.first === undefined)
  .flatMap(part => part.text.match(/[\p{L}\p{N}]+/gu) ?? [])
  .join(' '));
let exportController;

watch(sentenceInput, () => { exportStatus.value = ''; });

function cancelExport() {
  exportController?.abort();
}

onBeforeUnmount(cancelExport);

async function downloadVideo() {
  if (exporting.value || !signer.value?.ready) return;
  if (!inputTokens.value.length) {
    exportStatus.value = 'lookup.exportEmpty';
    return;
  }
  const controller = new AbortController();
  exportController = controller;
  exporting.value = true;
  progress.value = 0;
  exportStatus.value = 'lookup.exporting';
  try {
    const result = await signer.value.exportSentence(
      sentenceInput.value.trim(), inputTokens.value, controller.signal,
      value => { progress.value = value; },
    );
    controller.signal.throwIfAborted();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(result.blob);
    link.download = result.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    exportStatus.value = 'lookup.exportDone';
  } catch (error) {
    if (controller.signal.aborted) exportStatus.value = 'lookup.exportCancelled';
    else if (error.message === 'VIDEO_UNSUPPORTED') exportStatus.value = 'lookup.exportUnsupported';
    else exportStatus.value = 'lookup.exportFailed';
  } finally {
    exporting.value = false;
    exportController = undefined;
  }
}
const previewSignId = ref('hello');
const previewText = ref('');
const previewLabel = ref('hello');

const alphaNumTokens = [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

function previewSign(clipKey, label) {
  previewText.value = '';
  previewSignId.value = '';
  requestAnimationFrame(() => {
    previewSignId.value = clipKey;
    previewLabel.value = label;
  });
}

function previewWordOrPhrase(text) {
  previewSignId.value = '';
  previewText.value = '';
  requestAnimationFrame(() => {
    previewText.value = text;
    previewLabel.value = text;
  });
}

function translateSentence() {
  const clean = sentenceInput.value.trim();
  if (!clean || exporting.value) return;
  previewWordOrPhrase(clean);
}

function topicTitle(topicId) {
  const topic = topics.value.find((entry) => entry.id === topicId);
  return topic ? localized(topic.title, locale.value) : topicId;
}

function secondaryLabel(labelObj) {
  const other = locale.value === 'en' ? 'zh-CN' : 'en';
  return localized(labelObj, other);
}

const filteredSigns = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return vocabulary.value.filter((item) => {
    if (selectedTopic.value !== 'all' && item.topic !== selectedTopic.value) return false;
    if (!needle) return true;
    const topic = topics.value.find((entry) => entry.id === item.topic);
    const haystack = [
      item.id,
      item.number != null ? String(item.number) : '',
      item.label?.['zh-CN'],
      item.label?.en,
      item.instructions?.['zh-CN'],
      item.instructions?.en,
      topic?.title?.['zh-CN'],
      topic?.title?.en,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
});

const filteredHighSchoolWords = computed(() => searchHighSchoolWords(query.value, 120));

const filteredAlphaNum = computed(() => {
  const needle = query.value.trim().toUpperCase();
  return needle ? alphaNumTokens.filter((token) => token.includes(needle)) : alphaNumTokens;
});

onMounted(async () => {
  loading.value = true;
  loadError.value = '';
  try {
    const { data } = await api.get('/api/learning/catalog');
    topics.value = data.topics ?? [];
    vocabulary.value = data.vocabulary ?? [];
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.lookup-container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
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

.desc {
  margin: 0.4rem 0 0;
  color: var(--text-muted);
}

.top-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(280px, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.avatar-panel,
.translator-panel {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.85rem;
}

.avatar-head .badge {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sentence-actions, .export-progress, .export-video {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.sentence-actions {
  flex-wrap: wrap;
}

.sentence-actions button {
  flex: 1 0 auto;
}

.export-progress progress {
  flex: 1;
  accent-color: var(--primary);
}

.export-note {
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.avatar-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.avatar-head h2,
.translator-panel h2 {
  margin: 0;
  font-size: 1.15rem;
}

.sentence-form {
  display: grid;
  gap: 0.75rem;
}

.sentence-form textarea {
  width: 100%;
  padding: 0.7rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  resize: vertical;
}

.controls {
  display: grid;
  gap: 0.9rem;
}

.dict-tabs,
.topic-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.search-input {
  width: 100%;
  padding: 0.65rem 0.9rem;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.filter-btn {
  background: var(--surface-muted);
  border-color: var(--border);
  font-size: 0.9rem;
}

.filter-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}

.sign-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 1.2rem;
}

.sign-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.9rem;
}

.sign-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.5rem;
}

.sign-top h2 {
  margin: 0;
  font-size: 1.25rem;
}

.secondary-label {
  margin: 0.15rem 0 0;
  font-size: 0.9rem;
  color: var(--text-muted);
}

.sign-body {
  display: flex;
  align-items: center;
  gap: 0.85rem;
}

.instructions {
  margin: 0;
  line-height: 1.55;
}

.sign-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}

.small-btn {
  padding: 0.35rem 0.75rem;
  font-size: 0.88rem;
}

.camera-link {
  font-weight: 600;
  text-decoration: none;
}

.camera-link:hover {
  text-decoration: underline;
}

.hint-text {
  margin: 0 0 0.85rem;
}

.word-pill-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.word-pill {
  padding: 0.4rem 0.75rem;
  border-radius: 8px;
  background: var(--surface-muted);
  font-size: 0.92rem;
}

.word-pill:hover {
  background: var(--primary-soft);
  color: var(--primary);
}

.alpha-pill {
  min-width: 44px;
  font-weight: 700;
}

.muted {
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .top-workspace {
    grid-template-columns: 1fr;
  }
}
</style>

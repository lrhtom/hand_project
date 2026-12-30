<template>
  <div class="home-container">
    <header class="header">
      <span class="badge">{{ $t('home.signLanguageBadge') }}</span>
      <h1 class="title">{{ $t('home.title') }}</h1>
      <p class="subtitle" v-if="today">{{ $t('study.remaining', { due: today.due, new: today.new }) }}</p>
      <p class="subtitle" v-else>{{ $t('home.subtitle') }}</p>
      <div class="hero-actions">
        <RouterLink v-if="isLoggedIn" class="cta-primary" to="/review">{{ $t('study.title') }}</RouterLink>
        <RouterLink class="cta-primary" :to="isLoggedIn ? '/learn' : '/login'">
          {{ isLoggedIn ? $t('home.getStarted') : $t('auth.login') }}
        </RouterLink>
        <RouterLink v-if="isLoggedIn" class="cta-secondary" to="/trans">
          {{ $t('home.lookupCta') }}
        </RouterLink>
        <RouterLink v-else class="cta-secondary" to="/sign">
          {{ $t('auth.register') }}
        </RouterLink>
      </div>
    </header>

    <div class="stats">
      <div class="stat-item card">
        <span class="stat-value">{{ formattedUserCount }}</span>
        <span class="stat-label">{{ $t('home.people') }}</span>
      </div>
      <button type="button" class="stat-item card clickable" @click="drawPrompt">
        <span class="stat-label">{{ $t('home.lucky') }}</span>
        <span class="prompt-text">{{ activePrompt ? $t(activePrompt) : $t('home.drawPrompt') }}</span>
      </button>
    </div>

    <section v-if="!isLoggedIn" class="card guest">
      <button class="btn-secondary" @click="trial = !trial">{{ $t(trial ? 'guest.close' : 'guest.try') }}</button>
      <template v-if="trial">
        <p>{{ $t('guest.hint') }}</p>
        <SignAvatar3D :key="trialIndex" :sign-id="trialSigns[trialIndex]" :hide-answer="!revealed" />
        <button v-if="!revealed" class="btn-primary" @click="revealed = true">{{ $t('study.show') }}</button>
        <template v-else>
          <strong>{{ $t('guest.' + trialSigns[trialIndex]) }}</strong>
          <button class="btn-secondary" @click="nextSign">{{ $t('deck.next') }}</button>
        </template>
      </template>
    </section>
    <main class="content">
      <section class="card feature-card">
        <h2>{{ $t('home.fact') }}</h2>
        <p v-if="loadingHighlights" class="muted">{{ $t('common.loading') }}</p>
        <p v-else-if="highlightsError" class="alert-error" role="alert">{{ highlightsError }}</p>
        <p v-else class="fact-text">{{ localized(dailyFact, locale) }}</p>
      </section>

      <section class="card feature-card">
        <div class="word-heading">
          <h2>{{ $t('home.word') }}</h2>
          <span class="badge">{{ dailyWord?.signLanguage || 'ASL' }}</span>
        </div>
        <p v-if="loadingHighlights" class="muted">{{ $t('common.loading') }}</p>
        <p v-else-if="highlightsError" class="alert-error" role="alert">{{ highlightsError }}</p>
        <div v-else-if="dailyWord" class="vocabulary">
          <NumberHandDiagram v-if="dailyWord.number" :number="dailyWord.number" />
          <div>
            <p class="word">{{ localized(dailyWord.label, locale) }}</p>
            <p class="meaning">{{ localized(dailyWord.instructions, locale) }}</p>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
import axios from 'axios';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import NumberHandDiagram from '../components/NumberHandDiagram.vue';
import { errorKey, localized } from '../i18n/index.js';
import { api, isLoggedIn } from '../services/session.js';
import { apiDictionary, get_inf } from './api.js';

const { t, locale } = useI18n();

import SignAvatar3D from '../components/SignAvatar3D.vue';
const trial = ref(false);
const revealed = ref(false);
const trialIndex = ref(0);
const trialSigns = ['hello', 'thanks', 'help'];
function nextSign() {
  trialIndex.value = (trialIndex.value + 1) % trialSigns.length;
  revealed.value = false;
}
const userCount = ref(null);
const today = ref(null);
const dailyFact = ref(null);
const dailyWord = ref(null);
const loadingHighlights = ref(true);
const highlightsError = ref('');

const promptKeys = ['home.lucky1', 'home.lucky2', 'home.lucky3'];
const promptIndex = ref(-1);
const activePrompt = computed(() => (promptIndex.value >= 0 ? promptKeys[promptIndex.value] : ''));

const formattedUserCount = computed(() => {
  if (typeof userCount.value !== 'number') return '—';
  return userCount.value.toLocaleString(locale.value);
});

function drawPrompt() {
  if (promptIndex.value === -1) {
    promptIndex.value = Math.floor(Math.random() * promptKeys.length);
  } else {
    promptIndex.value = (promptIndex.value + 1) % promptKeys.length;
  }
}

onMounted(async () => {
  if (isLoggedIn.value) {
    api.get('/api/v1/today').then(({data}) => { today.value = data }).catch(() => { today.value = null })
  }
  const [countRes, highlightRes] = await Promise.allSettled([
    get_inf(apiDictionary.get_people_count),
    axios.get('/api/learning/highlights', { timeout: 15000 }),
  ]);

  if (countRes.status === 'fulfilled' && typeof countRes.value?.count === 'number') {
    userCount.value = countRes.value.count;
  }

  if (highlightRes.status === 'fulfilled') {
    dailyFact.value = highlightRes.value.data?.fact ?? null;
    dailyWord.value = highlightRes.value.data?.word ?? null;
  } else {
    highlightsError.value = t(errorKey(highlightRes.reason));
  }
  loadingHighlights.value = false;
});
</script>

<style scoped>
.guest { padding:16px; text-align:center; margin-bottom:16px }
.guest strong { margin-right:16px }
.home-container {
  max-width: 1020px;
  margin: 0 auto;
  padding: 2rem 1.5rem;
}

.header {
  text-align: center;
  margin-bottom: 2rem;
}

.title {
  font-size: clamp(1.8rem, 3.2vw, 2.5rem);
  margin: 0.75rem 0 0.5rem;
}

.subtitle {
  font-size: 1.1rem;
  color: var(--text-muted);
  margin: 0 auto 1.4rem;
  max-width: 580px;
}

.hero-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.cta-primary,
.cta-secondary {
  display: inline-block;
  padding: 0.65rem 1.25rem;
  border-radius: 8px;
  font-weight: 600;
  text-decoration: none;
}

.cta-primary {
  background: var(--primary);
  color: #ffffff;
}

.cta-primary:hover {
  background: var(--primary-hover);
}

.cta-secondary {
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text);
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1.25rem;
  margin-bottom: 1.5rem;
}

.stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  text-align: center;
  min-height: 112px;
}

.clickable {
  cursor: pointer;
}

.clickable:hover {
  background: var(--primary-soft);
  border-color: var(--primary);
}

.stat-value {
  font-size: 2rem;
  font-weight: 800;
  color: var(--primary);
}

.stat-label {
  font-size: 0.9rem;
  color: var(--text-muted);
  font-weight: 600;
}

.prompt-text {
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text);
}

.content {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
  gap: 1.25rem;
}

.feature-card h2 {
  margin-top: 0;
  font-size: 1.2rem;
}

.word-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.word-heading h2 {
  margin: 0;
}

.fact-text {
  line-height: 1.65;
  margin: 0;
}

.vocabulary {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.word {
  font-size: 1.45rem;
  font-weight: 700;
  margin: 0 0 0.35rem;
}

.meaning {
  color: var(--text-muted);
  margin: 0;
}

.muted {
  color: var(--text-muted);
}
</style>

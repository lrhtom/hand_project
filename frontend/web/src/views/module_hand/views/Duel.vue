<template>
  <div class="duel-container">
    <header class="duel-header">
      <h1>{{ $t('learn.duel') }}</h1>
      <p>{{ $t('duel.desc') }}</p>
    </header>

    <div class="duel-actions-grid">
      <section class="card create-card">
        <h2>{{ $t('duel.create') }}</h2>
        <div class="create-options">
          <button type="button" class="btn-primary" :disabled="busy" @click="createChallenge('quiz')">
            {{ $t('duel.createQuiz') }}
          </button>

          <div class="gesture-create">
            <label class="deck-select-label">
              <span>{{ $t('duel.gestureDeck') }}</span>
              <select v-model="gestureDeckType">
                <option value="course">{{ $t('gestureQuiz.deckCourse') }}</option>
                <option value="numbers">{{ $t('gestureQuiz.deckNumbers') }}</option>
                <option value="alphabet">{{ $t('gestureQuiz.deckAlphabet') }}</option>
              </select>
            </label>
            <button type="button" class="btn-secondary" :disabled="busy" @click="createChallenge('gesture')">
              {{ $t('duel.createGesture') }}
            </button>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>{{ $t('duel.join') }}</h2>
        <form class="join-form" @submit.prevent="joinChallenge">
          <input
            v-model="inviteCode"
            type="text"
            maxlength="10"
            :placeholder="$t('duel.codePlaceholder')"
            :aria-label="$t('duel.code')"
            required
          >
          <button type="submit" class="btn-primary" :disabled="busy || !inviteCode.trim()">
            {{ $t('duel.join') }}
          </button>
        </form>
      </section>
    </div>

    <p v-if="errorMessage" class="alert-error" role="alert">{{ errorMessage }}</p>

    <section class="card">
      <div class="list-head">
        <h2>{{ $t('duel.mine') }}</h2>
        <button type="button" class="btn-secondary" :disabled="loading" @click="loadChallenges">
          {{ $t('duel.refresh') }}
        </button>
      </div>

      <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
      <p v-else-if="!challenges.length" class="muted">{{ $t('common.none') }}</p>

      <div v-else class="challenge-list">
        <article v-for="challenge in challenges" :key="challenge.code" class="challenge-item">
          <div class="challenge-top">
            <div class="code-box">
              <span class="badge">
                {{ challenge.kind === 'gesture' ? $t('duel.kindGesture') : $t('duel.kindQuiz') }}
              </span>
              <span class="muted">{{ $t('duel.code') }}:</span>
              <code class="code-text">{{ challenge.code }}</code>
              <button type="button" class="btn-secondary copy-btn" @click="copyCode(challenge.code)">
                {{ copiedCode === challenge.code ? $t('duel.copied') : $t('duel.copy') }}
              </button>
            </div>

            <RouterLink
              v-if="ownUnfinishedRun(challenge)"
              class="play-link"
              :to="playRoute(challenge)"
            >
              {{ ownPlayer(challenge)?.score > 0 ? $t('duel.resume') : $t('duel.play') }}
            </RouterLink>
          </div>

          <ul class="players-list">
            <li v-for="player in challenge.players" :key="player.account_id" class="player-row">
              <span>
                <strong>{{ player.username }}</strong>
                <span v-if="player.account_id === user?.account_id" class="badge">{{ $t('duel.you') }}</span>
              </span>
              <span v-if="player.finished_at !== null" class="score-pill">
                {{ $t('duel.scoreText', { score: player.score }) }}
              </span>
              <span v-else class="muted">{{ $t('duel.inProgress') }}</span>
            </li>
          </ul>

          <small>{{ t('duel.ends') }} · {{ new Date(challenge.deadline).toLocaleString() }}</small>
          <p class="challenge-status">{{ challengeOutcome(challenge) }}</p>
        </article>
      </div>
    </section>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { errorKey } from '../i18n/index.js';
import { api, user } from '../services/session.js';

const { t } = useI18n();

const challenges = ref([]);
const inviteCode = ref('');
const gestureDeckType = ref('course');
const loading = ref(true);
const busy = ref(false);
const errorMessage = ref('');
const copiedCode = ref('');

function ownPlayer(challenge) {
  return challenge.players?.find((player) => player.account_id === user.value?.account_id) ?? null;
}

function ownUnfinishedRun(challenge) {
  const me = ownPlayer(challenge);
  if (!me || me.finished_at !== null || !me.run_id) return '';
  return me.run_id;
}

function playRoute(challenge) {
  const run = ownUnfinishedRun(challenge);
  if (challenge.kind === 'gesture') {
    return { path: '/gesture_quiz', query: { run } };
  }
  return { path: '/quiz', query: { mode: 'duel', run } };
}

function challengeOutcome(challenge) {
  const players = challenge.players ?? [];
  if (challenge.expired && players.length < 2) return t('duel.expired');
  if (challenge.kind === 'gesture' && players.length === 2 && players.every(p => p.finished_at !== null)) return t('duel.practice');
  if (players.length < 2 || players.some((player) => player.finished_at === null)) {
    return t('duel.waiting');
  }
  const [first, second] = players;
  if (first.score === second.score) return t('duel.tie');
  const winner = first.score > second.score ? first : second;
  return t('duel.winner', { name: winner.username });
}

async function copyCode(code) {
  try {
    await navigator.clipboard?.writeText(code);
    copiedCode.value = code;
    setTimeout(() => {
      if (copiedCode.value === code) copiedCode.value = '';
    }, 2000);
  } catch {
    copiedCode.value = '';
  }
}

async function loadChallenges() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const { data } = await api.get('/api/learning/challenges');
    challenges.value = data.challenges ?? [];
  } catch (error) {
    errorMessage.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
}

async function createChallenge(kind = 'quiz') {
  busy.value = true;
  errorMessage.value = '';
  try {
    const payload = kind === 'gesture'
      ? { kind: 'gesture', deckType: gestureDeckType.value }
      : { kind: 'quiz' };
    const { data } = await api.post('/api/learning/challenges', payload);
    challenges.value = [data, ...challenges.value.filter((entry) => entry.code !== data.code)];
  } catch (error) {
    errorMessage.value = t(errorKey(error));
  } finally {
    busy.value = false;
  }
}

async function joinChallenge() {
  const code = inviteCode.value.trim();
  if (!code) return;
  busy.value = true;
  errorMessage.value = '';
  try {
    const { data } = await api.post('/api/learning/challenges/join', { code });
    inviteCode.value = '';
    challenges.value = [data, ...challenges.value.filter((entry) => entry.code !== data.code)];
  } catch (error) {
    errorMessage.value = t(errorKey(error));
  } finally {
    busy.value = false;
  }
}

let timer;
onMounted(() => {
  loadChallenges();
  timer = setInterval(async () => {
    if (loading.value || busy.value || document.hidden) return;
    try {
      const { data } = await api.get('/api/learning/challenges');
      if (!busy.value && !loading.value) challenges.value = data.challenges;
    } catch { /* Keep the current board while offline. */ }
  }, 10000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<style scoped>
.duel-container {
  max-width: 920px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
  gap: 1.25rem;
}

.duel-header h1 {
  margin: 0 0 0.35rem;
}

.duel-header p {
  margin: 0;
  color: var(--text-muted);
}

.duel-actions-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 1.25rem;
}

.duel-actions-grid h2,
.list-head h2 {
  margin: 0 0 0.85rem;
  font-size: 1.15rem;
}

.create-options {
  display: grid;
  gap: 0.9rem;
}

.gesture-create {
  display: grid;
  gap: 0.55rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border);
}

.deck-select-label {
  display: grid;
  gap: 0.25rem;
  font-size: 0.9rem;
  font-weight: 600;
}

.deck-select-label select {
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.join-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.join-form input {
  flex: 1;
  min-width: 150px;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  text-transform: uppercase;
}

.list-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.list-head h2 {
  margin: 0;
}

.challenge-list {
  display: grid;
  gap: 1rem;
}

.challenge-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1rem;
  display: grid;
  gap: 0.75rem;
}

.challenge-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.code-box {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.code-text {
  padding: 0.2rem 0.55rem;
  border-radius: 6px;
  background: var(--surface-muted);
  font-weight: 700;
  letter-spacing: 0.08em;
}

.copy-btn {
  padding: 0.3rem 0.65rem;
  font-size: 0.85rem;
}

.play-link {
  display: inline-block;
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  background: var(--primary);
  color: #ffffff;
  text-decoration: none;
  font-weight: 600;
}

.players-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 0.4rem;
}

.player-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0;
  border-bottom: 1px solid var(--border);
}

.player-row span:first-child {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.score-pill {
  font-weight: 700;
  color: var(--primary);
}

.challenge-status {
  margin: 0;
  font-weight: 600;
  color: var(--text-muted);
}

.muted {
  color: var(--text-muted);
}
</style>

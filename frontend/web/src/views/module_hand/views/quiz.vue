<template>
  <QuizRunner
    v-if="hasRunSelection"
    :mode="activeMode"
    :topic="activeTopic"
    :run-id="activeRunId"
    :allow-restart="canRestart"
  />
  <section v-else class="mode-picker">
    <h1>{{ $t('quiz.modePicker') }}</h1>
    <div class="picker-grid">
      <RouterLink class="card picker-card" :to="{ path: '/quiz', query: { mode: 'practice' } }">
        <h2>{{ $t('learn.practice') }}</h2>
        <p>{{ $t('learn.practiceDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" to="/daily_5">
        <h2>{{ $t('learn.daily') }}</h2>
        <p>{{ $t('learn.dailyDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" :to="{ path: '/quiz', query: { mode: 'exam' } }">
        <h2>{{ $t('learn.exam') }}</h2>
        <p>{{ $t('learn.examDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" to="/marathon">
        <h2>{{ $t('learn.marathon') }}</h2>
        <p>{{ $t('learn.marathonDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" to="/quiz_endless">
        <h2>{{ $t('learn.endless') }}</h2>
        <p>{{ $t('learn.endlessDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" :to="{ path: '/quiz', query: { mode: 'speed' } }">
        <h2>{{ $t('learn.speed') }}</h2>
        <p>{{ $t('learn.speedDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" :to="{ path: '/quiz', query: { mode: 'bot' } }">
        <h2>{{ $t('learn.bot') }}</h2>
        <p>{{ $t('learn.botDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" to="/duel">
        <h2>{{ $t('learn.duel') }}</h2>
        <p>{{ $t('learn.duelDesc') }}</p>
      </RouterLink>
      <RouterLink class="card picker-card" to="/gesture_quiz">
        <h2>{{ $t('learn.gestureQuiz') }}</h2>
        <p>{{ $t('learn.gestureQuizDesc') }}</p>
      </RouterLink>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import QuizRunner from '../components/QuizRunner.vue';

const route = useRoute();
const supportedModes = ['practice', 'daily', 'exam', 'marathon', 'endless', 'speed', 'bot', 'duel'];

const activeRunId = computed(() => (typeof route.query.run === 'string' ? route.query.run : ''));
const activeTopic = computed(() => (typeof route.query.topic === 'string' ? route.query.topic : ''));
const activeMode = computed(() => {
  const mode = typeof route.query.mode === 'string' ? route.query.mode : '';
  if (supportedModes.includes(mode)) return mode;
  return activeRunId.value ? 'duel' : '';
});

const hasRunSelection = computed(() => Boolean(activeMode.value || activeRunId.value));
const canRestart = computed(() => ['practice', 'marathon', 'endless', 'speed', 'bot'].includes(activeMode.value));
</script>

<style scoped>
.mode-picker {
  max-width: 960px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.mode-picker h1 {
  margin-top: 0;
}

.picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 1rem;
}

.picker-card {
  text-decoration: none;
  color: inherit;
  transition: border-color 0.2s, transform 0.2s;
}

.picker-card:hover {
  border-color: var(--primary);
  transform: translateY(-2px);
}

.picker-card h2 {
  margin: 0 0 0.4rem;
  font-size: 1.15rem;
  color: var(--primary);
}

.picker-card p {
  margin: 0;
  color: var(--text-muted);
}
</style>

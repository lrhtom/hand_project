<template>
  <section class="info-page card">
    <h1>{{ $t(headingKey) }}</h1>
    <p class="info-body">{{ $t(bodyKey) }}</p>
    <div class="info-actions">
      <RouterLink class="btn-link" to="/">{{ $t('nav.backHome') }}</RouterLink>
      <RouterLink v-if="kind === 'about'" class="btn-link primary" to="/learn">
        {{ $t('home.getStarted') }}
      </RouterLink>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

const props = defineProps({
  kind: {
    type: String,
    default: 'about',
  },
});

const headingKey = computed(() => {
  if (props.kind === 'privacy') return 'nav.privacy';
  if (props.kind === 'missing') return 'nav.missing';
  return 'nav.about';
});

const bodyKey = computed(() => {
  if (props.kind === 'privacy') return 'info.privacy';
  if (props.kind === 'missing') return 'nav.missingDesc';
  return 'info.about';
});
</script>

<style scoped>
.info-page {
  max-width: 720px;
  margin: 2rem auto;
  padding: 2rem;
}

.info-page h1 {
  margin-top: 0;
}

.info-body {
  color: var(--text-muted);
  line-height: 1.7;
}

.info-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1.5rem;
}

.btn-link {
  display: inline-block;
  padding: 0.55rem 1rem;
  border-radius: 8px;
  border: 1px solid var(--border);
  text-decoration: none;
  color: var(--text);
  font-weight: 600;
}

.btn-link.primary {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}
</style>

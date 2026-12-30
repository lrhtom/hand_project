<template>
  <div class="ranking-container">
    <header class="ranking-header">
      <h1>{{ $t('learn.ranking') }}</h1>
      <p>{{ $t('learn.rankingDesc') }}</p>
    </header>

    <div class="mode-tabs" role="tablist" :aria-label="$t('ranking.mode')">
      <button
        v-for="mode in rankingModes"
        :key="mode.id"
        type="button"
        role="tab"
        :aria-selected="selectedMode === mode.id"
        class="tab-btn"
        :class="{ active: selectedMode === mode.id }"
        @click="selectMode(mode.id)"
      >
        {{ $t(mode.labelKey) }}
      </button>
    </div>

    <div class="card table-card">
      <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
      <p v-else-if="loadError" class="alert-error" role="alert">{{ loadError }}</p>
      <p v-else-if="!rankingData.length" class="muted">{{ $t('common.none') }}</p>

      <div v-else class="table-wrap">
        <table class="ranking-table">
          <thead>
            <tr>
              <th>{{ $t('ranking.rank') }}</th>
              <th>{{ $t('ranking.name') }}</th>
              <th>{{ $t('ranking.score') }}</th>
              <th>{{ $t('ranking.date') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, index) in rankingData"
              :key="(row.account_id || row.user_id || row.username) + '-' + index"
              :class="{ 'self-row': row.account_id && row.account_id === user?.account_id }"
            >
              <td>{{ index + 1 }}</td>
              <td class="player-cell">
                <span>{{ row.username }}</span>
                <span v-if="row.historical" class="badge legacy-badge">{{ $t('ranking.legacy') }}</span>
              </td>
              <td class="score-cell">{{ row.score }}</td>
              <td>{{ formatDate(row.finished_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { errorKey } from '../i18n/index.js';
import { api, user } from '../services/session.js';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const rankingModes = [
  { id: 'marathon', labelKey: 'learn.marathon' },
  { id: 'daily', labelKey: 'learn.daily' },
  { id: 'exam', labelKey: 'learn.exam' },
  { id: 'endless', labelKey: 'learn.endless' },
  { id: 'speed', labelKey: 'learn.speed' },
];

const validMode = (value) => (rankingModes.some((mode) => mode.id === value) ? value : 'marathon');
const selectedMode = ref(validMode(route.query.mode));
const rankingData = ref([]);
const loading = ref(true);
const loadError = ref('');

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale.value);
}

async function fetchRanking(mode) {
  loading.value = true;
  loadError.value = '';
  try {
    const { data } = await api.get('/api/learning/ranking', { params: { mode } });
    rankingData.value = data.results ?? [];
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
}

function selectMode(mode) {
  selectedMode.value = mode;
  router.replace({ path: '/ranking', query: { mode } });
}

watch(
  () => route.query.mode,
  (nextMode) => {
    const normalized = validMode(nextMode);
    if (normalized !== selectedMode.value) selectedMode.value = normalized;
    fetchRanking(normalized);
  },
);

onMounted(() => {
  fetchRanking(selectedMode.value);
});
</script>

<style scoped>
.ranking-container {
  max-width: 920px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
}

.ranking-header h1 {
  margin: 0 0 0.3rem;
}

.ranking-header p {
  margin: 0;
  color: var(--text-muted);
}

.mode-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.tab-btn {
  background: var(--surface);
}

.tab-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
}

.table-wrap {
  overflow-x: auto;
}

.ranking-table {
  width: 100%;
  border-collapse: collapse;
}

.ranking-table th,
.ranking-table td {
  padding: 0.75rem 0.9rem;
  border-bottom: 1px solid var(--border);
  text-align: left;
}

.ranking-table th {
  color: var(--text-muted);
  font-size: 0.9rem;
}

.self-row {
  background: var(--primary-soft);
}

.player-cell {
  overflow-wrap: anywhere;
}

.legacy-badge {
  background: var(--surface-muted);
  color: var(--text-muted);
}

.score-cell {
  font-weight: 700;
  color: var(--primary);
}

.muted {
  color: var(--text-muted);
}

@media (max-width: 560px) {
  .ranking-container {
    padding: 1.25rem 0.5rem;
  }
  .mode-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .tab-btn {
    padding: 0.65rem 0.25rem;
    overflow-wrap: anywhere;
  }
  .table-card {
    padding: 0.5rem;
  }
  .ranking-table th,
  .ranking-table td {
    padding: 0.7rem 0.25rem;
    font-size: 0.85rem;
  }
  .ranking-table th:not(:nth-child(2)) {
    white-space: nowrap;
  }
  .ranking-table td:last-child {
    width: 6.2rem;
    font-size: 0.8rem;
    color: var(--text-muted);
  }
}
</style>

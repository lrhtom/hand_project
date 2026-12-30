<template>
  <div class="community-container">
    <header class="community-header">
      <h1>{{ $t('nav.community') }}</h1>
      <p>{{ $t('community.desc') }}</p>
    </header>

    <section v-if="moderator" class="card moderation">
      <h2>{{ t('mod.queue') }} · {{ reports.length }}</h2>
      <article v-for="item in reports" :key="item.id">
        <small>{{ item.reports }} · {{ item.reasons.split(',').map(reason => t('mod.'+reason)).join(' / ') }}</small>
        <p>{{ item.content }}</p>
        <button class="btn-secondary" @click="decide(item.id,false)">{{ t(item.hidden ? 'mod.restore':'mod.allow') }}</button>
        <button v-if="!item.hidden" class="btn-secondary" @click="decide(item.id,true)">{{ t('mod.hide') }}</button>
      </article>
    </section>
    <form class="comment-form card" @submit.prevent="submitComment">
      <p v-if="commentError" class="alert-error" role="alert">{{ commentError }}</p>
      <textarea
        v-model="newComment"
        maxlength="2000"
        :placeholder="$t('community.placeholder')"
        :aria-label="$t('community.placeholder')"
        class="comment-input"
      ></textarea>
      <button type="submit" :disabled="submitting || !newComment.trim()" class="btn-primary">
        {{ $t('community.post') }}
      </button>
    </form>

    <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
    <p v-else-if="loadError" class="alert-error" role="alert">{{ loadError }}</p>
    <p v-else-if="!comments.length" class="card muted">{{ $t('common.none') }}</p>

    <div v-else class="comment-list">
      <article
        v-for="comment in paginatedComments"
        :key="comment.id"
        class="comment-card card"
        :class="{ 'current-user-comment': isOwnComment(comment) }"
      >
        <div class="comment-header">
          <div class="user-avatar">
            <img
              v-if="comment.avatar_path"
              :src="comment.avatar_path"
              :alt="$t('profile.avatarImage')"
              class="avatar-img"
            >
            <span v-else class="default-avatar" aria-hidden="true">{{ (comment.name || '?')[0] }}</span>
          </div>
          <div class="user-info">
            <span class="username">{{ comment.name }}</span>
            <span class="timestamp">{{ formatDate(comment.publish_date) }}</span>
          </div>
        </div>
        <div class="comment-content">{{ comment.content }}</div>
        <div v-if="!isOwnComment(comment)" class="report">
          <small v-if="comment.reported">{{ t('mod.sent') }}</small>
          <button v-else-if="reporting !== comment.id" @click="reporting=comment.id">{{ t('mod.report') }}</button>
          <template v-else>
            <button v-for="reason in ['spam','abuse','other']" :key="reason" @click="report(comment,reason)">{{ t('mod.'+reason) }}</button>
            <button @click="reporting = null">{{ t('coach.cancel') }}</button>
          </template>
        </div>
      </article>
    </div>

    <div v-if="comments.length > itemsPerPage" class="pagination">
      <button
        type="button"
        @click="prevPage"
        :disabled="currentPage === 1"
        class="btn-secondary"
      >
        {{ $t('community.previous') }}
      </button>
      <span class="page-info">
        {{ $t('community.page', { current: currentPage, total: totalPages }) }}
      </span>
      <button
        type="button"
        @click="nextPage"
        :disabled="currentPage === totalPages"
        class="btn-secondary"
      >
        {{ $t('community.next') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { errorKey } from '../i18n/index.js';
import { user, api } from '../services/session.js';
import { apiDictionary, get_inf, set_inf } from './api.js';

const { t, locale } = useI18n();

const reports = ref([]);
const moderator = ref(false);
const reporting = ref(null);
async function report(comment, reason) {
  try {
    await api.post('/api/v1/community/' + comment.id + '/report', { reason });
    reporting.value = null;
    await loadComments();
  } catch (error) { commentError.value = t(errorKey(error)); }
}
async function decide(id, hidden) {
  try {
    await api.put('/api/v1/community/' + id + '/decision', { hidden });
    await loadComments();
  } catch (error) { commentError.value = t(errorKey(error)); }
}
const comments = ref([]);
const newComment = ref('');
const currentPage = ref(1);
const itemsPerPage = 10;
const loading = ref(false);
const loadError = ref('');
const submitting = ref(false);
const commentError = ref('');

function isOwnComment(comment) {
  return Boolean(comment.author_account_id && user.value?.account_id && comment.author_account_id === user.value.account_id);
}

const loadComments = async () => {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await get_inf(apiDictionary.get_comment);
    comments.value = response.data ?? [];
    currentPage.value = Math.min(currentPage.value, totalPages.value);
    moderator.value = response.moderator;
    if (moderator.value) reports.value = (await api.get('/api/v1/community/reports')).data;
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
};

const totalPages = computed(() => Math.max(1, Math.ceil(comments.value.length / itemsPerPage)));

const paginatedComments = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage;
  return comments.value.slice(start, start + itemsPerPage);
});

const prevPage = () => {
  if (currentPage.value > 1) currentPage.value--;
};

const nextPage = () => {
  if (currentPage.value < totalPages.value) currentPage.value++;
};

const formatDate = (dateString) => {
  if (!dateString) return '—';
  const date = new Date(dateString);
  return Number.isNaN(date.getTime()) ? dateString : date.toLocaleDateString(locale.value);
};

const submitComment = async () => {
  const content = newComment.value.trim();
  if (!content || submitting.value) return;
  submitting.value = true;
  commentError.value = '';
  try {
    await set_inf(apiDictionary.add_comment, { content });
    newComment.value = '';
    currentPage.value = 1;
    await loadComments();
  } catch (error) {
    commentError.value = t(errorKey(error));
  } finally {
    submitting.value = false;
  }
};

onMounted(loadComments);
</script>

<style scoped>
.report { display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap }
.report button { padding:6px;background:transparent;color:var(--primary);border:0;cursor:pointer }
.moderation { padding:20px;margin-bottom:20px;overflow-wrap:anywhere }
.moderation article { padding:12px 0 }
.moderation button { margin-right:8px }
.community-container {
  max-width: 800px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.community-header h1 {
  margin-top: 0;
  margin-bottom: 0.35rem;
}

.community-header p {
  margin-top: 0;
  color: var(--text-muted);
}

.comment-form {
  margin-bottom: 1.5rem;
}

.comment-input {
  width: 100%;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  min-height: 96px;
  margin-bottom: 0.75rem;
  resize: vertical;
}

.comment-list {
  display: grid;
  gap: 0.9rem;
}

.current-user-comment {
  border-left: 4px solid var(--primary);
  background-color: var(--primary-soft);
}

.comment-header {
  display: flex;
  align-items: center;
  margin-bottom: 0.65rem;
}

.user-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  overflow: hidden;
  margin-right: 12px;
  background-color: var(--surface-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.default-avatar {
  font-weight: 700;
  color: var(--primary);
}

.user-info {
  display: flex;
  flex-direction: column;
}

.username {
  font-weight: 700;
  color: var(--primary);
}

.timestamp {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.comment-content {
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 1rem;
  margin-top: 1.5rem;
}

.page-info {
  font-size: 0.9rem;
  color: var(--text-muted);
}

.muted {
  color: var(--text-muted);
}
</style>

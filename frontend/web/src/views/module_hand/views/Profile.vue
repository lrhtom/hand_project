<template>
  <div v-if="user" class="profile">
    <div class="profile-header card">
      <button
        class="avatar-container"
        type="button"
        :aria-label="$t('profile.avatar')"
        :disabled="uploading"
        @click="fileInput.click()"
      >
        <img v-if="user.avatar_path" :src="user.avatar_path" :alt="$t('profile.avatarImage')" class="avatar">
        <span v-else class="avatar-initial" aria-hidden="true">{{ user.username[0] }}</span>
      </button>
      <input ref="fileInput" type="file" accept="image/jpeg,image/png" hidden @change="uploadAvatar">
      <button type="button" class="btn-secondary avatar-btn" :disabled="uploading" @click="fileInput.click()">
        {{ $t('profile.avatar') }}
      </button>
      <h1>{{ user.username }}</h1>
      <p class="account-id">{{ $t('profile.account', { id: user.account_id }) }}</p>
      <p v-if="uploadMessage" :class="uploadSuccess ? 'alert-status' : 'alert-error'" role="status">
        {{ uploadMessage }}
      </p>
    </div>

    <div class="profile-stats">
      <div class="stat-item card">
        <span class="stat-label">{{ $t('profile.credits') }}</span>
        <span class="stat-value">{{ Number(user.currency ?? 0) }}</span>
      </div>
      <div class="stat-item card">
        <span class="stat-label">{{ $t('profile.score') }}</span>
        <span class="stat-value">{{ Number(user.learning_score ?? 0) }}</span>
      </div>
      <div class="stat-item card">
        <span class="stat-label">{{ $t('profile.since') }}</span>
        <span class="stat-value">{{ formatDate(user.created_at) }}</span>
      </div>
    </div>

    <section class="security-panel card" aria-labelledby="session-heading">
      <div class="security-heading">
        <h2 id="session-heading">{{ $t('profile.sessions') }}</h2>
        <button type="button" class="btn-secondary" :disabled="Boolean(pending) || loading" @click="loadSessions">
          {{ $t('profile.refresh') }}
        </button>
      </div>
      <p v-if="sessionError" class="alert-error" role="alert">{{ sessionError }}</p>
      <p v-if="loading" role="status">{{ $t('profile.loadingSessions') }}</p>
      <ul v-else class="session-list">
        <li v-for="session in sessions" :key="session.id" class="session-row">
          <div class="session-info">
            <strong>{{ session.current ? $t('profile.current') : $t('profile.other') }}</strong>
            <span>{{ session.userAgent || $t('profile.unknown') }}</span>
            <small>
              {{ $t('profile.renewed', { time: formatDate(session.lastSeenAt, true) }) }}
              <template v-if="session.ipAddress"> · {{ $t('profile.ipAddress', { ip: session.ipAddress }) }}</template>
            </small>
          </div>
          <button
            v-if="!session.current"
            type="button"
            class="btn-secondary"
            :disabled="Boolean(pending)"
            @click="endSession(session.id)"
          >
            {{ $t('profile.endDevice') }}
          </button>
        </li>
      </ul>

      <details>
        <summary>{{ $t('profile.securityLog') }}</summary>
        <p v-if="!auditLogs.length" class="form-note">{{ $t('profile.noSecurityLog') }}</p>
        <ul v-else class="audit-list">
          <li v-for="entry in auditLogs" :key="entry.id" class="audit-row">
            <strong>{{ eventLabel(entry.eventType) }}</strong>
            <small>
              {{ formatDate(entry.createdAt, true) }}
              <template v-if="entry.ipAddress"> · {{ $t('profile.ipAddress', { ip: entry.ipAddress }) }}</template>
              <template v-if="entry.requestId"> · {{ $t('profile.requestId', { id: entry.requestId.slice(0, 8) }) }}</template>
            </small>
          </li>
        </ul>
      </details>

      <details>
        <summary>{{ $t('profile.endAll') }}</summary>
        <p>{{ $t('profile.endAllNote') }}</p>
        <button type="button" class="btn-secondary" :disabled="Boolean(pending)" @click="endAllSessions">
          {{ $t('profile.confirmOut') }}
        </button>
      </details>

      <details>
        <summary>{{ $t('profile.change') }}</summary>
        <form class="security-form" @submit.prevent="changePassword">
          <label>
            {{ $t('profile.currentPassword') }}
            <input v-model="passwords.currentPassword" type="password" autocomplete="current-password" required>
          </label>
          <label>
            {{ $t('profile.newPassword') }}
            <input v-model="passwords.newPassword" type="password" autocomplete="new-password" minlength="8" required>
          </label>
          <p class="form-note">{{ $t('auth.passwordHint') }} · {{ $t('profile.passwordNote') }}</p>
          <button type="submit" class="btn-primary" :disabled="Boolean(pending)">{{ $t('common.save') }}</button>
        </form>
      </details>

      <details>
        <summary>{{ $t('profile.delete') }}</summary>
        <form class="security-form" @submit.prevent="deleteAccount">
          <label>
            {{ $t('profile.currentPassword') }}
            <input v-model="deletePassword" type="password" autocomplete="current-password" required>
          </label>
          <p class="form-note">{{ $t('profile.deleteNote') }}</p>
          <button class="btn-danger" type="submit" :disabled="Boolean(pending)">
            {{ $t('profile.confirmDelete') }}
          </button>
        </form>
      </details>

      <p v-if="actionError" class="alert-error" role="alert">{{ actionError }}</p>
    </section>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { errorKey } from '../i18n/index.js';
import { api, clearSession, refreshProfile, user } from '../services/session.js';

const { t, te, locale } = useI18n();

const fileInput = ref(null);
const uploadMessage = ref('');
const uploadSuccess = ref(false);
const uploading = ref(false);
const sessions = ref([]);
const auditLogs = ref([]);
const loading = ref(false);
const sessionError = ref('');
const actionError = ref('');
const pending = ref('');
const passwords = reactive({ currentPassword: '', newPassword: '' });
const deletePassword = ref('');

function formatDate(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  return withTime ? date.toLocaleString(locale.value) : date.toLocaleDateString(locale.value);
}

async function uploadAvatar(event) {
  const [file] = event.target.files;
  if (!file) return;
  event.target.value = '';
  const data = new FormData();
  data.append('avatar', file);
  uploading.value = true;
  uploadMessage.value = '';
  uploadSuccess.value = false;
  try {
    const response = await api.post('/api/save_avatar', data);
    if (user.value) user.value.avatar_path = response.data.avatarUrl;
    uploadSuccess.value = true;
    uploadMessage.value = t('profile.avatarDone');
  } catch (error) {
    uploadSuccess.value = false;
    uploadMessage.value = t(errorKey(error));
  } finally {
    uploading.value = false;
  }
}

function eventLabel(eventType) {
  const key = 'audit.' + eventType;
  return te(key) ? t(key) : eventType;
}

async function loadSessions() {
  loading.value = true;
  sessionError.value = '';
  try {
    const [sessionsRes, logsRes] = await Promise.all([
      api.get('/api/auth/sessions'),
      api.get('/api/auth/audit-logs'),
    ]);
    sessions.value = sessionsRes.data.sessions ?? [];
    auditLogs.value = logsRes.data.logs ?? [];
  } catch (error) {
    sessionError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
}

async function runAction(action, operation) {
  pending.value = action;
  actionError.value = '';
  try {
    await operation();
  } catch (error) {
    actionError.value = t(errorKey(error));
  } finally {
    pending.value = '';
  }
}

function endSession(id) {
  return runAction('session', async () => {
    await api.delete('/api/auth/sessions/' + encodeURIComponent(id));
    await loadSessions();
  });
}

function endAllSessions() {
  return runAction('all', async () => {
    await api.post('/api/auth/logout-all');
    clearSession();
  });
}

async function changePassword() {
  await runAction('password', async () => {
    await api.post('/api/auth/password', passwords);
    clearSession();
  });
  passwords.currentPassword = '';
  passwords.newPassword = '';
}

async function deleteAccount() {
  await runAction('delete', async () => {
    await api.post('/api/delete_account', { password: deletePassword.value });
    clearSession();
  });
  deletePassword.value = '';
}

onMounted(() => {
  refreshProfile();
  loadSessions();
});
</script>

<style scoped>
.profile {
  max-width: 720px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.profile-header {
  text-align: center;
  margin-bottom: 1.25rem;
}

.profile-header h1 {
  margin: 0.75rem 0 0.25rem;
}

.account-id {
  color: var(--text-muted);
  margin: 0 0 0.75rem;
  font-size: 0.9rem;
}

.avatar-container {
  width: 120px;
  height: 120px;
  margin: 0 auto 0.75rem;
  padding: 0;
  border-radius: 50%;
  overflow: hidden;
  border: 3px solid var(--primary);
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--surface-muted);
}

.avatar-btn {
  font-size: 0.9rem;
}

.avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-initial {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  font-size: 2.25rem;
  font-weight: 700;
  color: var(--primary);
  background: var(--primary-soft);
}

.profile-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 1rem;
  margin-bottom: 1.25rem;
}

.stat-item {
  text-align: center;
}

.stat-label {
  display: block;
  font-size: 0.85rem;
  color: var(--text-muted);
}

.stat-value {
  font-size: 1.35rem;
  font-weight: 700;
}

.security-panel {
  text-align: left;
}

.security-heading,
.session-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.security-heading h2 {
  margin: 0;
}

.session-list {
  padding: 0;
  list-style: none;
  margin: 1rem 0;
}

.session-row {
  border-bottom: 1px solid var(--border);
  padding: 0.85rem 0;
}

.session-info {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.session-info small {
  color: var(--text-muted);
}

.audit-list {
  list-style: none;
  padding: 0;
  margin: 0.75rem 0 0;
}

.audit-row {
  display: grid;
  gap: 0.2rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--border);
}

.audit-row small {
  color: var(--text-muted);
}

.security-panel details {
  margin-top: 1rem;
}

.security-panel summary {
  cursor: pointer;
  font-weight: 600;
}

.security-form {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  margin: 0.75rem 0;
}

.security-form label {
  display: grid;
  width: min(100%, 22rem);
  gap: 0.25rem;
  font-weight: 600;
}

.security-form input {
  padding: 0.5rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.form-note {
  margin: 0;
  font-size: 0.9rem;
  color: var(--text-muted);
}
</style>

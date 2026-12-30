<template>
  <section class="auth-card card">
    <h1>{{ $t('auth.register') }}</h1>
    <form class="auth-form" @submit.prevent="handleSubmit">
      <label class="field">
        <span>{{ $t('auth.username') }}</span>
        <input
          v-model="username"
          type="text"
          :placeholder="$t('auth.username')"
          autocomplete="username"
          maxlength="64"
          pattern="[A-Za-z0-9_]{1,64}"
          required
        >
        <small class="hint">{{ $t('auth.usernameHint') }}</small>
      </label>
      <label class="field">
        <span>{{ $t('auth.password') }}</span>
        <input
          v-model="password"
          type="password"
          :placeholder="$t('auth.passwordHint')"
          autocomplete="new-password"
          minlength="8"
          required
        >
        <small class="hint">{{ $t('auth.passwordHint') }}</small>
      </label>
      <p v-if="error" class="alert-error" role="alert">{{ error }}</p>
      <button type="submit" class="btn-primary submit-btn" :disabled="submitting">
        {{ submitting ? $t('auth.registering') : $t('auth.register') }}
      </button>
    </form>
    <p class="switch-link">
      <RouterLink to="/login">{{ $t('auth.hasAccount') }}</RouterLink>
    </p>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRouter } from 'vue-router';
import { errorKey } from '../i18n/index.js';
import { register } from '../services/session.js';

const { t } = useI18n();
const router = useRouter();
const username = ref('');
const password = ref('');
const submitting = ref(false);
const error = ref('');

async function handleSubmit() {
  submitting.value = true;
  error.value = '';
  try {
    await register({ username: username.value, password: password.value });
    await router.replace({ name: 'login' });
  } catch (cause) {
    error.value = t(errorKey(cause));
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.auth-card {
  max-width: 420px;
  margin: 2.5rem auto;
}

.auth-card h1 {
  margin-top: 0;
}

.auth-form {
  display: grid;
  gap: 1rem;
}

.field {
  display: grid;
  gap: 0.35rem;
  font-weight: 600;
}

.field input {
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.hint {
  font-weight: 400;
  color: var(--text-muted);
}

.submit-btn {
  width: 100%;
}

.switch-link {
  margin: 1rem 0 0;
  text-align: center;
}
</style>

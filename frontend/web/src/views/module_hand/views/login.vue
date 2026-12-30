<template>
  <section class="auth-card card">
    <h1>{{ $t('auth.loginHeading') }}</h1>
    <form class="auth-form" @submit.prevent="handleSubmit">
      <label class="field">
        <span>{{ $t('auth.username') }}</span>
        <input
          v-model="username"
          type="text"
          :placeholder="$t('auth.username')"
          autocomplete="username"
          maxlength="256"
          required
        >
      </label>
      <label class="field">
        <span>{{ $t('auth.password') }}</span>
        <input
          v-model="password"
          type="password"
          :placeholder="$t('auth.password')"
          autocomplete="current-password"
          required
        >
      </label>
      <p v-if="error" class="alert-error" role="alert">{{ error }}</p>
      <button type="submit" class="btn-primary submit-btn" :disabled="submitting">
        {{ submitting ? $t('auth.signingIn') : $t('auth.login') }}
      </button>
    </form>
    <p class="switch-link">
      <RouterLink to="/sign">{{ $t('auth.noAccount') }}</RouterLink>
    </p>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { errorKey } from '../i18n/index.js';
import { login } from '../services/session.js';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const username = ref('');
const password = ref('');
const submitting = ref(false);
const error = ref('');

async function handleSubmit() {
  submitting.value = true;
  error.value = '';
  try {
    await login({ username: username.value, password: password.value });
    const redirect = route.query.redirect;
    const target = typeof redirect === 'string' && redirect.startsWith('/') &&
      !redirect.startsWith('//') && router.resolve(redirect).meta.requiresAuth ? redirect : '/';
    await router.replace(target);
  } catch (cause) {
    error.value = t(errorKey(cause));
  } finally {
    password.value = '';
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

.submit-btn {
  width: 100%;
}

.switch-link {
  margin: 1rem 0 0;
  text-align: center;
}
</style>

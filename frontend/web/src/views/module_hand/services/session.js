import axios from 'axios';
import { computed, ref } from 'vue';

const sessionHttp = axios.create({ timeout: 15000, headers: { 'X-Session-Request': '1' } });
export const api = axios.create({ timeout: 15000 });
export const user = ref(null);
export const isLoggedIn = computed(() => user.value !== null);

let accessToken;
let restored = false;
let refreshInFlight;
let generation = 0;

const authChannel = typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('hand-2027-auth')
  : null;

function notifyTabs(type) {
  try {
    authChannel?.postMessage({ type });
  } catch {
    // Ignore broadcast failures across closed contexts
  }
}

export function clearSession({ broadcast = true } = {}) {
  generation++;
  accessToken = undefined;
  user.value = null;
  restored = true;
  if (broadcast) notifyTabs('logout');
}

function acceptSession(data, { broadcast = false } = {}) {
  accessToken = data.accessToken;
  user.value = data.user;
  restored = true;
  if (broadcast) notifyTabs('login');
}

if (authChannel) {
  authChannel.onmessage = (event) => {
    const type = event?.data?.type;
    if (type === 'logout') {
      clearSession({ broadcast: false });
    } else if (type === 'login') {
      refreshOnce().catch(() => false);
    }
  };
}

async function refreshSession() {
  const attempt = generation;
  for (const retryDelay of [0, 100, 350, 750]) {
    if (retryDelay) await new Promise((resolve) => setTimeout(resolve, retryDelay));
    if (attempt !== generation) return false;
    try {
      const { data } = await sessionHttp.post('/api/auth/refresh');
      if (attempt !== generation) return false;
      acceptSession(data);
      return true;
    } catch (error) {
      if (attempt !== generation) return false;
      if (error.response?.data?.code === 'REFRESH_IN_PROGRESS') continue;
      if (error.response?.data?.code === 'INVALID_SESSION') {
        clearSession({ broadcast: false });
        return false;
      }
      throw error;
    }
  }
  return false;
}

function refreshOnce() {
  if (!refreshInFlight) {
    refreshInFlight = refreshSession().finally(() => { refreshInFlight = undefined; });
  }
  return refreshInFlight;
}

export async function restoreSession() {
  if (!restored) await refreshOnce().catch(() => false);
  return isLoggedIn.value;
}

export async function login(credentials) {
  if (refreshInFlight) await refreshInFlight.catch(() => false);
  const { data } = await sessionHttp.post('/api/login', credentials);
  generation++;
  acceptSession(data, { broadcast: true });
}

export async function register(credentials) {
  await sessionHttp.post('/api/sign', credentials);
}

export async function logout() {
  if (refreshInFlight) await refreshInFlight.catch(() => false);
  const headers = accessToken ? { Authorization: 'Bearer ' + accessToken } : undefined;
  await sessionHttp.post('/api/auth/logout', undefined, { headers });
  clearSession({ broadcast: true });
}

export async function refreshProfile() {
  if (!accessToken) return null;
  try {
    const { data } = await api.get('/api/auth/me');
    if (data?.user) user.value = data.user;
    return data?.user ?? null;
  } catch {
    return null;
  }
}

api.interceptors.request.use((request) => {
  if (request.retried &&
      (request.sessionGeneration !== generation || request.sessionAccount !== user.value?.account_id)) {
    throw Object.assign(new Error('Session account changed'), { response: { data: { code: 'INVALID_SESSION' } } });
  }
  if (accessToken) {
    request.headers.set('Authorization', 'Bearer ' + accessToken);
    request.sessionGeneration = generation;
    request.sessionAccount = user.value.account_id;
  }
  return request;
});

api.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  if (error.response?.data?.code !== 'INVALID_SESSION' || !request ||
      request.retried || !accessToken || request.sessionGeneration !== generation) throw error;
  const authorization = request.headers.get('Authorization');
  if (authorization === 'Bearer ' + accessToken && !await refreshOnce()) throw error;
  if (request.sessionGeneration !== generation || request.sessionAccount !== user.value?.account_id) throw error;
  request.retried = true;
  return api(request);
});

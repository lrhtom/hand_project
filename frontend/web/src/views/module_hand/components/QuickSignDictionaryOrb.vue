<template>
  <div class="quick-dict-root">
    <!-- Draggable Popup Window: Compact 3D Half-Body English-to-Sign Dictionary -->
    <transition name="dict-pop">
      <section
        v-if="open"
        ref="dialogEl"
        class="dict-window card"
        :style="windowStyle"
        role="dialog"
        aria-modal="false"
        :aria-label="$t('quickDict.title')"
      >
        <header class="dict-header" @pointerdown="onDragStart($event, 'dialog')">
          <div class="dict-title-wrap">
            <strong>{{ $t('quickDict.title') }}</strong>
            <span class="badge">{{ $t('learn.aslTag') }}</span>
          </div>
          <div class="dict-head-actions">
            <RouterLink class="full-link" to="/trans" @pointerdown.stop @click="open = false">
              {{ $t('quickDict.openFull') }}
            </RouterLink>
            <button
              type="button"
              class="close-btn"
              :aria-label="$t('quickDict.close')"
              @pointerdown.stop
              @click="open = false"
            >
              ×
            </button>
          </div>
        </header>

        <form class="dict-form" @submit.prevent="signInputText">
          <input
            ref="inputEl"
            v-model="queryText"
            type="text"
            maxlength="200"
            :placeholder="$t('quickDict.placeholder')"
            :aria-label="$t('quickDict.placeholder')"
          >
          <button type="submit" class="btn-primary small-btn" :disabled="!queryText.trim()">
            {{ $t('quickDict.translateBtn') }}
          </button>
        </form>

        <div v-if="wordSuggestions.length" class="suggestion-row">
          <button
            v-for="item in wordSuggestions"
            :key="item.word"
            type="button"
            class="sugg-chip"
            @click="pickWord(item.word)"
          >
            {{ item.word }}
          </button>
        </div>

        <SignAvatar3D :text="activeText" :compact="true" :autoplay="true" />

        <div class="quick-presets">
          <button
            v-for="phrase in presetPhrases"
            :key="phrase"
            type="button"
            class="preset-chip"
            @click="pickWord(phrase)"
          >
            {{ phrase }}
          </button>
        </div>
      </section>
    </transition>

    <!-- Draggable Floating Orb Trigger -->
    <button
      ref="orbEl"
      type="button"
      class="floating-orb"
      :class="{ active: open, dragging }"
      :style="orbStyle"
      :aria-expanded="open"
      :aria-label="$t('quickDict.fabLabel')"
      :title="$t('quickDict.fabLabel')"
      @pointerdown="onDragStart($event, 'orb')"
      @click="onOrbClick"
    >
      <span class="orb-icon" aria-hidden="true">🤟</span>
      <span class="orb-label">{{ $t('quickDict.fabShort') }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import SignAvatar3D from './SignAvatar3D.vue';
import { suggestWordsForLetters } from '../utils/englishLexicon.js';

const ORB_POS_STORAGE = 'hand-project-quick-orb-pos-v1';

const open = ref(false);
const queryText = ref('Hello, thank you!');
const activeText = ref('Hello, thank you!');
const inputEl = ref(null);
const orbEl = ref(null);
const dialogEl = ref(null);

const orbPos = ref(null); // { x, y } in viewport px from top-left when custom positioned
const dragging = ref(false);
let dragSource = null;
let dragStartX = 0;
let dragStartY = 0;
let originX = 0;
let originY = 0;
let movedBeyondClick = false;
let suppressNextClick = false;

const presetPhrases = ['Hello', 'Thank you', 'Help me', 'Please', 'I understand', 'School'];

const wordSuggestions = computed(() => {
  const tokens = queryText.value.trim().split(/\s+/);
  const last = tokens.length ? tokens[tokens.length - 1] : '';
  if (!/^[a-zA-Z]{2,}$/.test(last)) return [];
  return suggestWordsForLetters(last, 5);
});

function defaultOrbCoords() {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 720;
  const orbW = orbEl.value?.offsetWidth || 132;
  const orbH = orbEl.value?.offsetHeight || 54;
  return { x: Math.max(12, w - orbW - 22), y: Math.max(12, h - orbH - 22) };
}

function clampOrbCoords(x, y) {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 720;
  const orbW = orbEl.value?.offsetWidth || 132;
  const orbH = orbEl.value?.offsetHeight || 54;
  return {
    x: Math.max(10, Math.min(w - orbW - 10, x)),
    y: Math.max(10, Math.min(h - orbH - 10, y)),
  };
}

function loadSavedOrbPos() {
  try {
    const raw = localStorage.getItem(ORB_POS_STORAGE);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
      orbPos.value = clampOrbCoords(parsed.x, parsed.y);
    }
  } catch { /* ignore */ }
}

function saveOrbPos() {
  if (!orbPos.value) return;
  try {
    localStorage.setItem(ORB_POS_STORAGE, JSON.stringify(orbPos.value));
  } catch { /* ignore */ }
}

const orbStyle = computed(() => {
  if (!orbPos.value) {
    return { right: '1.35rem', bottom: '1.35rem' };
  }
  return { left: `${orbPos.value.x}px`, top: `${orbPos.value.y}px` };
});

const windowStyle = computed(() => {
  if (typeof window === 'undefined') {
    return { right: '1.35rem', bottom: '5.5rem' };
  }
  const base = orbPos.value ?? defaultOrbCoords();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const winW = Math.min(430, vw - 20);
  const orbW = orbEl.value?.offsetWidth || 132;
  const orbH = orbEl.value?.offsetHeight || 54;

  // Prefer aligning right edge with orb, and placing window above orb (or below if near top)
  let left = base.x + orbW - winW;
  left = Math.max(10, Math.min(vw - winW - 10, left));

  // Anchor the growing controls to the edge nearest the orb so a wrapped
  // signer selector or a second row of suggestions cannot cover the presets.
  const above = base.y - 12;
  const below = vh - base.y - orbH - 12;
  const anchor = above >= below
    ? { bottom: `${vh - above}px` }
    : { top: `${vh - below}px` };
  return {
    ...anchor,
    left: `${left}px`,
    width: `${winW}px`,
    maxHeight: `${Math.max(above, below) - 10}px`,
  };
});

function onDragStart(event, source) {
  if (event.button !== undefined && event.button !== 0) return;
  dragSource = source;
  dragging.value = true;
  movedBeyondClick = false;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  const current = orbPos.value ?? defaultOrbCoords();
  originX = current.x;
  originY = current.y;
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', onDragEnd);
}

function onDragMove(event) {
  if (!dragging.value) return;
  const dx = event.clientX - dragStartX;
  const dy = event.clientY - dragStartY;
  if (!movedBeyondClick && Math.hypot(dx, dy) >= 5) {
    movedBeyondClick = true;
  }
  if (movedBeyondClick) {
    orbPos.value = clampOrbCoords(originX + dx, originY + dy);
  }
}

function onDragEnd() {
  if (!dragging.value) return;
  dragging.value = false;
  if (movedBeyondClick && dragSource === 'orb') {
    suppressNextClick = true;
  }
  if (movedBeyondClick) {
    saveOrbPos();
  }
  dragSource = null;
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
}

function onOrbClick() {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  open.value = !open.value;
  if (open.value) {
    nextTick(() => {
      inputEl.value?.focus();
    });
  }
}

function replayPhrase(text) {
  activeText.value = '';
  requestAnimationFrame(() => {
    activeText.value = text;
  });
}

function signInputText() {
  const clean = queryText.value.trim();
  if (!clean) return;
  replayPhrase(clean);
}

function pickWord(phrase) {
  queryText.value = phrase;
  replayPhrase(phrase);
}

function onKeyDown(event) {
  if (event.key === 'Escape' && open.value) {
    open.value = false;
  }
}

function onWindowResize() {
  if (orbPos.value) {
    orbPos.value = clampOrbCoords(orbPos.value.x, orbPos.value.y);
  }
}

onMounted(() => {
  loadSavedOrbPos();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onWindowResize);
});

onBeforeUnmount(() => {
  onDragEnd();
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', onWindowResize);
});
</script>

<style scoped>
.quick-dict-root {
  position: relative;
  z-index: 60;
}

.floating-orb {
  position: fixed;
  z-index: 62;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  height: 54px;
  padding: 0 1.05rem;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.7);
  background: linear-gradient(135deg, #1b7f61 0%, #0e5943 100%);
  color: #ffffff;
  font-weight: 700;
  box-shadow: 0 12px 28px rgba(14, 89, 67, 0.34);
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition: box-shadow 0.16s ease;
}

.floating-orb.dragging {
  cursor: grabbing;
  box-shadow: 0 18px 36px rgba(14, 89, 67, 0.48);
}

.floating-orb:hover,
.floating-orb.active {
  box-shadow: 0 16px 34px rgba(14, 89, 67, 0.42);
}

.orb-icon {
  font-size: 1.25rem;
  line-height: 1;
}

.orb-label {
  font-size: 0.9rem;
  letter-spacing: 0.01em;
}

@media (max-width: 800px) {
  .floating-orb {
    width: 48px;
    height: 48px;
    justify-content: center;
    padding: 0;
  }

  .orb-label {
    display: none;
  }
}

.dict-window {
  position: fixed;
  overflow-y: auto;
  z-index: 61;
  padding: 0.95rem 1rem;
  display: grid;
  gap: 0.7rem;
  box-shadow: 0 22px 54px rgba(18, 38, 44, 0.24);
  border: 1px solid var(--border);
  background: var(--surface);
}

.dict-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.dict-header:active {
  cursor: grabbing;
}

.dict-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.dict-head-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.full-link {
  font-size: 0.84rem;
  font-weight: 600;
  text-decoration: none;
}

.full-link:hover {
  text-decoration: underline;
}

.close-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 999px;
  font-size: 1.15rem;
  line-height: 1;
  background: var(--surface-muted);
}

.dict-form {
  display: flex;
  gap: 0.45rem;
}

.dict-form input {
  flex: 1;
  min-width: 0;
  padding: 0.5rem 0.7rem;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.small-btn {
  padding: 0.45rem 0.8rem;
  font-size: 0.86rem;
}

.suggestion-row,
.quick-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.sugg-chip,
.preset-chip {
  padding: 0.22rem 0.58rem;
  border-radius: 999px;
  font-size: 0.8rem;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}

.sugg-chip {
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 600;
}

.dict-pop-enter-active,
.dict-pop-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.dict-pop-enter-from,
.dict-pop-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.97);
}
</style>

<template>
  <div class="avatar-3d-wrap" :class="{ compact }">
    <div ref="stageContainer" class="avatar-stage" :inert="exporting" @pointerdown="onPointerDown">
      <canvas v-if="exporting" ref="film" class="film-preview" />
      <div v-if="webglError" class="fallback-overlay">
        <p>{{ $t('avatar3d.webglUnavailable') }}</p>
      </div>
      <div v-show="!exporting" class="stage-hud">
        <div class="hud-left">
          <span v-if="!hideAnswer && activeTokenLabel" class="hud-chip">{{ activeTokenLabel }}</span>
          <span v-if="loadingModel" class="hud-badge">{{ $t('avatar3d.loadingModel') }}</span>
        </div>
        <button type="button" class="hud-reset" @click.stop="resetCameraView">
          {{ $t('avatar3d.resetView') }}
        </button>
      </div>
    </div>

    <div v-if="captionParts.length && !exporting" class="sentence-captions">
      <template v-for="(part, i) in captionParts" :key="i">
        <span v-if="part.first === undefined">{{ part.text }}</span>
        <button
          v-else
          type="button"
          :class="{ spoken: currentTokenIndex >= part.first && currentTokenIndex <= part.last }"
          @click="jumpToToken(part.first)"
        >{{ part.text }}</button>
      </template>
    </div>

    <div class="avatar-controls" :inert="exporting">
      <div class="playback-buttons">
        <button
          type="button"
          class="btn-primary small-btn"
          :disabled="!hasSequence"
          @click="togglePlay"
        >
          {{ playing ? $t('avatar3d.pause') : $t('avatar3d.play') }}
        </button>
        <button
          type="button"
          class="btn-secondary small-btn"
          :disabled="!hasSequence"
          @click="replay"
        >
          {{ $t('avatar3d.replay') }}
        </button>
      </div>

      <select
        v-model="selectedModel"
        class="signer-choice"
        :aria-label="$t('avatar3d.signer')"
        :disabled="loadingModel || webglError"
        @change="loadHumanUpperBodyModel"
      >
        <option value="business">{{ $t('avatar3d.business') }}</option>
        <option value="classic">{{ $t('avatar3d.classic') }}</option>
      </select>

      <div class="speed-group" role="group" :aria-label="$t('avatar3d.speed')">
        <button
          v-for="s in [0.75, 1, 1.25]"
          :key="s"
          type="button"
          class="speed-btn"
          :class="{ active: speed === s }"
          @click="setSpeed(s)"
        >
          {{ s }}x
        </button>
      </div>
    </div>

    <small v-if="modelNotice" role="status">{{ $t(modelNotice) }}</small>
    <small v-if="activeModel === 'business'" class="signer-credit">
      <a href="/models/ATTRIBUTION.md" target="_blank" rel="noopener noreferrer">
        {{ $t('avatar3d.modelCredit') }} · art.piskov · CC BY 4.0
      </a>
    </small>

    <div v-if="!hideAnswer && !captionParts.length && timeline.tokens.length > 1" class="token-strip">
      <button
        v-for="(token, idx) in timeline.tokens"
        :key="token.id"
        type="button"
        class="token-chip"
        :class="{ active: idx === currentTokenIndex, letter: token.kind === 'letter' }"
        @click="jumpToToken(idx)"
      >
        {{ token.display }}
      </button>
    </div>
  </div>
</template>

<script setup>
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { localized } from '../i18n/index.js';
import {
  applyCoordinatePoseToSkeleton,
  calibrateUpperBodyRig,
  createProceduralUpperBodyRig,
} from '../utils/coordinateRigSolver.js';
import { REST_POSE } from '../utils/signPoses.js';
import { buildSignTimeline, sampleTimeline, sentenceCaptions, tokenizeSentenceToSigns } from '../utils/signSequencer.js';

const modelUrls = {
  business: '/models/signer-business.glb',
  classic: '/models/signer-upperbody.glb',
};
const selectedModel = ref('business');
const activeModel = ref('');
const modelNotice = ref('');

const props = defineProps({
  hideAnswer: Boolean,
  showCaptions: Boolean,
  text: {
    type: String,
    default: '',
  },
  signId: {
    type: String,
    default: '',
  },
  autoplay: {
    type: Boolean,
    default: true,
  },
  compact: {
    type: Boolean,
    default: false,
  },
});

const { locale } = useI18n();

const stageContainer = ref(null);
const webglError = ref(false);
const loadingModel = ref(true);
const playing = ref(false);
const speed = ref(1);
const currentTokenIndex = ref(-1);
const currentClipId = ref(null);
const film = ref(null);
const exporting = ref(false);
const ready = computed(() => !loadingModel.value && !webglError.value && !!activeModel.value);

let renderer = null;
let scene = null;
let camera = null;
let rig = null;
let proceduralRig = null;
const loadedRigs = new Map();
let pedestal = null;
let currentPose = REST_POSE;
let resizeObserver = null;
let rafId = null;
let lastTimestamp = 0;
let elapsedMs = 0;
let idleClockSec = 0;
let orbitYaw = 0;
let orbitPitch = 0.05;
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let unmounted = false;

const timeline = ref({ tokens: [], segments: [], totalMs: 0 });
const hasSequence = computed(() => timeline.value.segments.length > 0);
const captionParts = computed(() => {
  if (!props.showCaptions || props.hideAnswer || props.signId || !props.text) return [];
  return sentenceCaptions(props.text, timeline.value.tokens);
});

async function exportSentence(text, tokens, signal, onProgress) {
  if (!ready.value || exporting.value || !props.showCaptions) throw new Error('VIDEO_NOT_READY');
  const sequence = buildSignTimeline(tokens, { holdScale: speed.value });
  if (!sequence.totalMs) throw new Error('VIDEO_EMPTY');
  exporting.value = true;
  onPointerUp();
  try {
    const { renderSignVideo } = await import('../utils/signVideo.js');
    signal.throwIfAborted();
    return await renderSignVideo({
      text, timeline: sequence, scene, rig, camera, canvas: film.value, signal, onProgress,
    });
  } finally {
    exporting.value = false;
    lastTimestamp = performance.now();
  }
}

defineExpose({ ready, exportSentence });

const activeTokenLabel = computed(() => {
  if (currentTokenIndex.value >= 0 && timeline.value.tokens[currentTokenIndex.value]) {
    const token = timeline.value.tokens[currentTokenIndex.value];
    const clipLabel = token.clip?.label ? localized(token.clip.label, locale.value) : token.display;
    return token.kind === 'letter' && token.sourceWord
      ? `${token.sourceWord.toUpperCase()} · ${clipLabel}`
      : clipLabel;
  }
  return '';
});

function rebuildTimeline() {
  let next;
  if (props.signId) {
    next = buildSignTimeline(props.signId, { holdScale: speed.value });
  } else if (props.text && props.text.trim()) {
    const tokens = tokenizeSentenceToSigns(props.text);
    next = buildSignTimeline(tokens, { holdScale: speed.value });
  } else {
    next = { tokens: [], segments: [], totalMs: 0 };
  }
  timeline.value = next;
  elapsedMs = 0;
  currentTokenIndex.value = -1;
  currentClipId.value = null;

  if (next.segments.length > 0 && props.autoplay) {
    playing.value = true;
  } else {
    playing.value = false;
    currentPose = REST_POSE;
    applyCoordinatePoseToSkeleton(rig, currentPose);
  }
}

function setSpeed(nextSpeed) {
  const prevTotal = timeline.value.totalMs;
  const progress = prevTotal > 0 ? elapsedMs / prevTotal : 0;
  speed.value = nextSpeed;
  const wasPlaying = playing.value;
  if (props.signId) {
    timeline.value = buildSignTimeline(props.signId, { holdScale: nextSpeed });
  } else if (props.text?.trim()) {
    timeline.value = buildSignTimeline(tokenizeSentenceToSigns(props.text), { holdScale: nextSpeed });
  }
  elapsedMs = timeline.value.totalMs * progress;
  playing.value = wasPlaying;
}

function togglePlay() {
  if (!hasSequence.value) return;
  if (!playing.value && elapsedMs >= timeline.value.totalMs) {
    elapsedMs = 0;
  }
  playing.value = !playing.value;
}

function replay() {
  if (!hasSequence.value) return;
  elapsedMs = 0;
  playing.value = true;
}

function jumpToToken(index) {
  const seg = timeline.value.segments.find((entry) => entry.tokenIndex === index);
  if (!seg) return;
  elapsedMs = seg.startMs;
  playing.value = true;
}

function resetCameraView() {
  orbitYaw = 0;
  orbitPitch = 0.05;
  updateCameraPosition();
}

function onPointerDown(event) {
  dragging = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
}

function onPointerMove(event) {
  if (!dragging) return;
  const dx = event.clientX - dragStartX;
  const dy = event.clientY - dragStartY;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  orbitYaw = Math.max(-0.95, Math.min(0.95, orbitYaw - dx * 0.006));
  orbitPitch = Math.max(-0.22, Math.min(0.45, orbitPitch + dy * 0.005));
  updateCameraPosition();
}

function onPointerUp() {
  dragging = false;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
}

function updateCameraPosition() {
  if (!camera) return;
  // Leave space for raised fingers and for both hands at the rest position.
  const business = activeModel.value === 'business';
  const radius = Math.max(business ? 1.95 : 1.92, 1.55 / camera.aspect);
  const targetY = business ? 1.33 : 1.305;
  camera.position.set(
    Math.sin(orbitYaw) * Math.cos(orbitPitch) * radius,
    targetY + Math.sin(orbitPitch) * radius,
    Math.cos(orbitYaw) * Math.cos(orbitPitch) * radius,
  );
  camera.lookAt(0, targetY, 0.14);
}

function disposeModel(root) {
  const textures = new Set();
  root.traverse((obj) => {
    obj.geometry?.dispose();
    obj.skeleton?.dispose();
    if (!obj.material) return;
    for (const material of [obj.material].flat()) {
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
      material.dispose();
    }
  });
  for (const texture of textures) {
    texture.dispose();
    texture.image?.close?.();
  }
}

async function loadHumanUpperBodyModel() {
  loadingModel.value = true;
  modelNotice.value = '';
  const requested = selectedModel.value;
  const candidates = requested === 'business' ? ['business', 'classic'] : ['classic'];
  for (const id of candidates) {
    try {
      if (!loadedRigs.has(id)) {
        const { scene: root } = await new GLTFLoader().loadAsync(modelUrls[id]);
        if (unmounted) {
          disposeModel(root);
          return;
        }
        root.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.frustumCulled = false;
          const mat = obj.material;
          if (id === 'business' && /^(Classic_Taper|Std_Eyelash)/.test(mat.name)) {
            mat.transparent = false;
            mat.depthWrite = true;
            mat.alphaTest = 0.36;
            mat.side = THREE.DoubleSide;
          }
        });
        const calibrated = calibrateUpperBodyRig(root);
        if (!calibrated.palmRest.left || !calibrated.palmRest.right || !calibrated.bones.spine2) {
          disposeModel(root);
          throw new Error('Missing signing skeleton');
        }
        loadedRigs.set(id, calibrated);
      }
      scene.remove(rig.root);
      rig = loadedRigs.get(id);
      scene.add(rig.root);
      pedestal.visible = id === 'classic';
      applyCoordinatePoseToSkeleton(rig, currentPose);
      selectedModel.value = activeModel.value = id;
      updateCameraPosition();
      loadingModel.value = false;
      return;
    } catch {
      if (unmounted) return;
      modelNotice.value = 'avatar3d.modelUnavailable';
    }
  }
  selectedModel.value = activeModel.value || requested;
  loadingModel.value = false;
}

function buildScene() {
  const container = stageContainer.value;
  if (!container) return;

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  } catch {
    webglError.value = true;
    loadingModel.value = false;
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || 420, container.clientHeight || (props.compact ? 250 : 350));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#ebf2f4');

  camera = new THREE.PerspectiveCamera(
    37,
    (container.clientWidth || 420) / (container.clientHeight || (props.compact ? 250 : 350)),
    0.1,
    20,
  );
  updateCameraPosition();

  const hemi = new THREE.HemisphereLight('#ffffff', '#94aab5', 1.25);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fff6eb', 1.35);
  keyLight.position.set(1.2, 2.3, 2.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#cce7ff', 0.55);
  rimLight.position.set(-1.6, 1.5, -1.2);
  scene.add(rimLight);

  // Subtle waist bust pedestal framing the half-body model cleanly
  const pedestalMat = new THREE.MeshStandardMaterial({ color: '#d7e3e7', roughness: 0.85, metalness: 0.03 });
  pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.195, 0.036, 36), pedestalMat);
  pedestal.position.set(0, 0.894, -0.005);
  scene.add(pedestal);

  // Keep the lightweight rig visible while loading either local model.
  proceduralRig = createProceduralUpperBodyRig();
  rig = proceduralRig;
  scene.add(proceduralRig.root);
  applyCoordinatePoseToSkeleton(rig, currentPose);
  loadHumanUpperBodyModel();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (!renderer || !camera || !stageContainer.value) return;
      const w = stageContainer.value.clientWidth || 420;
      const h = stageContainer.value.clientHeight || (props.compact ? 250 : 350);
      camera.aspect = w / h;
      updateCameraPosition();
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);
  }

  lastTimestamp = performance.now();
  const loop = (now) => {
    rafId = requestAnimationFrame(loop);
    if (exporting.value) return;
    const dt = Math.min(80, Math.max(0, now - lastTimestamp));
    lastTimestamp = now;
    idleClockSec += dt / 1000;

    if (playing.value && hasSequence.value && !loadingModel.value) {
      elapsedMs += dt;
      const sample = sampleTimeline(timeline.value, elapsedMs);
      currentTokenIndex.value = sample.tokenIndex;
      currentClipId.value = sample.clipId;
      currentPose = sample.pose;
      if (sample.finished) {
        playing.value = false;
      }
    }

    // Subtle natural blink cycle (~every 4.2s)
    const blinkCycle = idleClockSec % 4.2;
    const blinkAmount = blinkCycle < 0.14 ? Math.sin((blinkCycle / 0.14) * Math.PI) : 0;
    applyCoordinatePoseToSkeleton(rig, currentPose, { blinkAmount });

    renderer?.render(scene, camera);
  };
  rafId = requestAnimationFrame(loop);
}

watch(
  () => [props.text, props.signId],
  () => {
    rebuildTimeline();
  },
  { immediate: true },
);

onMounted(() => {
  buildScene();
});

onBeforeUnmount(() => {
  unmounted = true;
  if (rafId !== null) cancelAnimationFrame(rafId);
  resizeObserver?.disconnect();
  onPointerUp();
  if (rig) scene.remove(rig.root);
  if (proceduralRig) disposeModel(proceduralRig.root);
  for (const model of loadedRigs.values()) disposeModel(model.root);
  loadedRigs.clear();
  if (scene) disposeModel(scene);
  if (renderer) {
    renderer.dispose();
    renderer.domElement?.remove();
  }
});
</script>

<style scoped>
.film-preview {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #102b35;
}

.sentence-captions {
  padding: 0.65rem;
  border-radius: 10px;
  background: #102b35;
  color: #f6fbfc;
  text-align: center;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.sentence-captions button {
  max-width: 100%;
  padding: 0.1rem 0.25rem;
  border: 0;
  border-radius: 5px;
  background: transparent;
  font: inherit;
  font-weight: 650;
  color: inherit;
  overflow-wrap: anywhere;
}

.sentence-captions .spoken {
  background: #83f1c9;
  color: #092e2a;
}

.avatar-3d-wrap {
  display: grid;
  gap: 0.75rem;
}

.avatar-stage {
  position: relative;
  width: 100%;
  height: 360px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: linear-gradient(180deg, #eff6f7 0%, #dfeaed 100%);
  cursor: grab;
  user-select: none;
}

.compact .avatar-stage {
  height: 255px;
}

.avatar-stage:active {
  cursor: grabbing;
}

.fallback-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 1rem;
  text-align: center;
  color: var(--text-muted);
}

.stage-hud {
  position: absolute;
  top: 0.65rem;
  left: 0.65rem;
  right: 0.65rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.4rem;
  pointer-events: none;
}

.hud-left {
  display: flex;
  gap: 0.4rem;
  align-items: center;
  flex-wrap: wrap;
}

.hud-chip {
  padding: 0.25rem 0.7rem;
  border-radius: 999px;
  background: rgba(18, 92, 70, 0.9);
  color: #ffffff;
  font-weight: 600;
  font-size: 0.85rem;
}

.hud-badge {
  padding: 0.22rem 0.55rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  color: var(--text-muted);
  font-size: 0.76rem;
}

.hud-reset {
  margin-left: auto;
  pointer-events: auto;
  padding: 0.25rem 0.65rem;
  font-size: 0.8rem;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid var(--border);
  border-radius: 999px;
}

.avatar-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.playback-buttons {
  display: flex;
  gap: 0.5rem;
}

.signer-choice {
  width: auto;
  padding: 0.35rem 0.5rem;
  font-size: 0.84rem;
}

.signer-credit {
  color: var(--text-muted);
  font-size: 0.75rem;
}

.signer-credit a {
  color: inherit;
}

.small-btn {
  padding: 0.38rem 0.8rem;
  font-size: 0.88rem;
}

.speed-group {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}

.speed-btn {
  border: none;
  border-radius: 0;
  padding: 0.35rem 0.65rem;
  font-size: 0.84rem;
  background: var(--surface);
}

.speed-btn.active {
  background: var(--primary);
  color: #ffffff;
}

.token-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 0.38rem;
}

.token-chip {
  padding: 0.25rem 0.58rem;
  border-radius: 999px;
  font-size: 0.82rem;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}

.token-chip.letter {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.token-chip.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #ffffff;
  font-weight: 700;
}
</style>

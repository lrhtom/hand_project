<template>
  <svg
    class="hand-diagram"
    viewBox="0 0 120 130"
    role="img"
    :aria-label="`ASL ${number}`"
  >
    <rect x="34" y="64" width="52" height="46" rx="18" fill="#fde2c8" stroke="#c98a5b" stroke-width="2" />

    <!-- Thumb -->
    <path
      v-if="hasThumb"
      d="M36 86 L16 66 C12 62 18 55 23 59 L40 74"
      fill="#fde2c8"
      stroke="#c98a5b"
      stroke-width="2"
      stroke-linejoin="round"
    />
    <path
      v-else
      d="M36 84 C46 78 58 78 62 86 C58 94 44 95 36 90 Z"
      fill="#f7cfa9"
      stroke="#c98a5b"
      stroke-width="2"
    />

    <!-- Index -->
    <rect
      v-if="hasIndex"
      x="38"
      y="16"
      width="11"
      height="52"
      rx="5.5"
      fill="#fde2c8"
      stroke="#c98a5b"
      stroke-width="2"
    />
    <rect v-else x="38" y="54" width="11" height="16" rx="5" fill="#f7cfa9" stroke="#c98a5b" stroke-width="2" />

    <!-- Middle -->
    <rect
      v-if="hasMiddle"
      x="52"
      y="10"
      width="11"
      height="58"
      rx="5.5"
      fill="#fde2c8"
      stroke="#c98a5b"
      stroke-width="2"
    />
    <rect v-else x="52" y="54" width="11" height="16" rx="5" fill="#f7cfa9" stroke="#c98a5b" stroke-width="2" />

    <!-- Ring -->
    <rect
      v-if="hasRing"
      x="66"
      y="16"
      width="11"
      height="52"
      rx="5.5"
      fill="#fde2c8"
      stroke="#c98a5b"
      stroke-width="2"
    />
    <rect v-else x="66" y="54" width="11" height="16" rx="5" fill="#f7cfa9" stroke="#c98a5b" stroke-width="2" />

    <!-- Pinky -->
    <rect
      v-if="hasPinky"
      x="80"
      y="28"
      width="10"
      height="40"
      rx="5"
      fill="#fde2c8"
      stroke="#c98a5b"
      stroke-width="2"
    />
    <rect v-else x="80" y="56" width="10" height="14" rx="5" fill="#f7cfa9" stroke="#c98a5b" stroke-width="2" />

    <text x="60" y="124" text-anchor="middle" font-size="13" font-weight="700" fill="#1c2b33">
      ASL {{ number }}
    </text>
  </svg>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  number: {
    type: Number,
    required: true,
  },
});

const hasThumb = computed(() => props.number === 3 || props.number === 5);
const hasIndex = computed(() => props.number >= 1 && props.number <= 5);
const hasMiddle = computed(() => props.number >= 2 && props.number <= 5);
const hasRing = computed(() => props.number >= 4 && props.number <= 5);
const hasPinky = computed(() => props.number >= 4 && props.number <= 5);
</script>

<style scoped>
.hand-diagram {
  width: 96px;
  height: 104px;
  flex-shrink: 0;
}
</style>

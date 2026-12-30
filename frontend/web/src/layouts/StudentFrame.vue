<template>
  <div class="app-layout">
    <slot name="watermark" />
    <div v-if="mobile && open" class="mobile-sidebar-backdrop" @click="$emit('close')" />
    <aside id="app-sidebar" :aria-label="menuLabel" :class="{ 'sidebar-hidden': mobile && !open }">
      <slot name="sidebar" />
    </aside>
    <main id="app-main" :aria-label="contentLabel">
      <div id="app-header"><slot name="header" /></div>
      <div id="app-content"><slot /></div>
    </main>
    <div id="app-global"><slot name="global" /></div>
    <slot name="assistant" />
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    mobile: boolean;
    open: boolean;
    menuLabel?: string;
    contentLabel?: string;
  }>(),
  { menuLabel: "主菜单导航", contentLabel: "主要内容区域" }
);
defineEmits<{ close: [] }>();
</script>

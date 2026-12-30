<template>
  <div
    class="study-workspace"
    :class="{ 'study-workspace--hide-side': hideSide }"
    :style="{
      '--study-workspace-side-w': `${sideWidth}px`,
      '--study-workspace-side-h': `${sideHeight}px`,
    }"
  >
    <div class="study-workspace__side">
      <slot name="side" />
    </div>
    <div class="study-workspace__main" :class="{ 'study-workspace__main--card-surface': cardSurface }">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: "StudyWorkspace" });

withDefaults(
  defineProps<{
    /** 左栏宽度（水平布局） */
    sideWidth?: number;
    /** 窄屏上下布局时上栏高度 */
    sideHeight?: number;
    /** 右侧表格卡片需要独立卡片表面（边框/背景/阴影） */
    cardSurface?: boolean;
    /** 窄屏隐藏左栏（移动端侧栏页面） */
    hideSide?: boolean;
  }>(),
  {
    sideWidth: 380,
    sideHeight: 320,
    cardSurface: false,
    hideSide: false,
  }
);
</script>

<style lang="scss" scoped>
.study-workspace {
  display: flex;
  flex: 1;
  gap: 16px;
  min-height: 0;
}

.study-workspace__side {
  display: flex;
  flex: 0 0 auto;
  width: var(--study-workspace-side-w);
  min-width: 0;
  min-height: 0;
}

.study-workspace__side > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.study-workspace__main {
  box-sizing: border-box;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.study-workspace__main > * {
  flex: 1 1 auto;
  min-height: 0;
}

/* 1280 仍是常见桌面宽度：左栏 + 主区并排足够放得下；1024 以下再上下排列 */
@media (width <= 800px) {
  .study-workspace--hide-side .study-workspace__side {
    display: none;
  }
}

@media (width <= 1024px) {
  .study-workspace {
    flex-direction: column;
  }

  .study-workspace__side {
    width: 100%;
    height: var(--study-workspace-side-h);
  }
}
</style>

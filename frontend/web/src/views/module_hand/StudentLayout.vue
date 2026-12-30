<template>
  <StudentFrame
    class="student"
    :mobile="mobile"
    :open="open"
    :menu-label="t('nav.brand')"
    :content-label="t('nav.learn')"
    @close="open = false"
  >
    <template #sidebar>
      <RouterLink class="school" to="/"><b>ASL</b> {{ t("nav.brand") }}</RouterLink>
      <ElMenu :default-active="route.path" router @select="open = false">
        <ElMenuItem v-for="[path, label, icon] in items" :index="path" :key="path">
          <ElIcon><component :is="icon" /></ElIcon>{{ t(label) }}
        </ElMenuItem>
      </ElMenu>
      <footer>
        <RouterLink to="/about">{{ t("nav.about") }}</RouterLink>
        <RouterLink to="/privacy">{{ t("nav.privacy") }}</RouterLink>
      </footer>
    </template>
    <template #header>
      <div class="student-bar">
        <button v-if="mobile" @click="open = !open" :aria-label="t('nav.brand')">☰</button>
        <strong>{{ t(route.meta.titleKey || "nav.brand") }}</strong>
        <span class="spacer"></span>
        <button @click="setLocale(locale === 'en' ? 'zh-CN' : 'en')">
          {{ locale === "en" ? "中文" : "EN" }}
        </button>
        <RouterLink v-if="user" to="/profile" :title="user.username">{{ user.username }}</RouterLink>
        <button v-if="user" @click="signOut">{{ t("auth.logout") }}</button>
        <RouterLink v-else to="/login">{{ t("auth.login") }}</RouterLink>
      </div>
    </template>
    <RouterView v-if="!route.meta.requiresAuth || user" :key="user?.account_id || 'guest'" />
    <template #global><QuickSignDictionaryOrb v-if="route.path !== '/review'" /></template>
  </StudentFrame>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from "vue";
import { ElMenu, ElMenuItem, ElIcon } from "element-plus";
import {
  House,
  Reading,
  Memo,
  Search,
  VideoCamera,
  Aim,
  ChatDotRound,
  Trophy,
  UserFilled,
  ChatLineSquare,
  Goods,
} from "@element-plus/icons-vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import StudentFrame from "../../layouts/StudentFrame.vue";
import QuickSignDictionaryOrb from "./components/QuickSignDictionaryOrb.vue";
import { user, logout } from "./services/session.js";
import { setLocale } from "./i18n/index.js";
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const open = ref(false);
const narrow = matchMedia("(max-width: 800px)");
const mobile = ref(narrow.matches);
function resize() {
  mobile.value = narrow.matches;
  open.value = false;
}
narrow.addEventListener("change", resize);
onBeforeUnmount(() => narrow.removeEventListener("change", resize));
watch(
  () => route.path,
  () => {
    open.value = false;
  }
);
watch(user, (next, previous) => {
  if (previous && previous.account_id !== next?.account_id) {
    sessionStorage.removeItem("hand-project-ai-key:" + previous.account_id);
    if (!next && route.meta.requiresAuth) router.replace("/login");
  }
});
async function signOut() {
  await logout();
  await router.replace("/");
}
const items = [
  ["/", "nav.home", House],
  ["/review", "study.title", Memo],
  ["/learn", "nav.learn", Reading],
  ["/trans", "nav.translate", Search],
  ["/al_trans", "nav.camera", VideoCamera],
  ["/gesture_quiz", "learn.gestureQuiz", Aim],
  ["/ai_sparring", "nav.aiSparring", ChatDotRound],
  ["/duel", "learn.duel", UserFilled],
  ["/ranking", "learn.ranking", Trophy],
  ["/community", "nav.community", ChatLineSquare],
  ["/shop", "nav.shop", Goods],
];
</script>
<style>
.student {
  --el-color-primary: var(--primary);
  display: flex;
  min-height: 100dvh;
}
.student #app-sidebar {
  background: white;
  width: 230px;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  height: 100dvh;
  overflow: auto;
  border-right: 1px solid var(--border);
}
.student #app-main {
  flex: 1;
  min-width: 0;
}
.student #app-content {
  padding: clamp(12px, 2vw, 32px);
  padding-bottom: calc(6rem + env(safe-area-inset-bottom));
  max-width: 1440px;
  margin: auto;
}
.student #app-header {
  background: white;
  border-bottom: 1px solid var(--border);
}
.student-bar,
.school,
.student footer {
  display: flex;
  align-items: center;
  padding: 12px 18px;
  gap: 14px;
}
.student-bar a {
  max-width: min(28vw, 18rem);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.student-bar .spacer {
  flex: 1;
}
.student-bar {
  min-height: 70px;
  flex-wrap: wrap;
}
.school {
  min-height: 70px;
  text-decoration: none;
  font-weight: 700;
  line-height: 1.15;
  color: var(--text);
}
.school b {
  padding: 10px 8px;
  border-radius: 10px;
  background: var(--primary);
  color: white;
}
.student .mobile-sidebar-backdrop {
  position: fixed;
  inset: 0;
  background: #102a3860;
  z-index: 1998;
}
@media (max-width: 800px) {
  .student #app-sidebar {
    position: fixed;
    z-index: 1999;
  }
  .student .sidebar-hidden {
    display: none;
  }
  .student-bar {
    gap: 8px;
    font-size: 14px;
    padding: 8px;
  }
  .student-bar button {
    padding: 6px;
  }
}
</style>

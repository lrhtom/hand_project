import { createRouter, createWebHistory } from 'vue-router';
import { applyDocumentTitle } from '../i18n/index.js';
import { restoreSession } from '../services/session.js';

import Home from '../views/Home.vue';
import Learn from '../views/Learn.vue';
import Community from '../views/Community.vue';
import Profile from '../views/Profile.vue';
import trans from '../views/trans.vue';
import login from '../views/login.vue';
import sign from '../views/sign.vue';
import quiz from '../views/quiz.vue';
import quiz_endless from '../views/quiz_endless.vue';
import shop from '../views/shop.vue';
import daily_5 from '../views/daily_5.vue';
import marathon from '../views/marathon.vue';
import ranking from '../views/ranking.vue';
import Duel from '../views/Duel.vue';
import InfoPage from '../views/InfoPage.vue';

const routes = [
  { path: '/review', name: 'Review', component: () => import('../views/Review.vue'), meta: { requiresAuth: true, titleKey: 'study.title' } },
  {
    path: '/',
    name: 'Home',
    component: Home,
    meta: { titleKey: 'nav.home' },
  },
  {
    path: '/learn',
    name: 'Learn',
    component: Learn,
    meta: { titleKey: 'nav.learn', requiresAuth: true },
  },
  {
    path: '/community',
    name: 'Community',
    component: Community,
    meta: { titleKey: 'nav.community', requiresAuth: true },
  },
  {
    path: '/profile',
    name: 'Profile',
    component: Profile,
    meta: { titleKey: 'nav.profile', requiresAuth: true },
  },
  {
    path: '/trans',
    name: 'trans',
    component: trans,
    meta: { titleKey: 'nav.translate', requiresAuth: true },
  },
  {
    path: '/login',
    name: 'login',
    component: login,
    meta: { titleKey: 'auth.login', guestOnly: true },
  },
  {
    path: '/sign',
    name: 'sign',
    component: sign,
    meta: { titleKey: 'auth.register', guestOnly: true },
  },
  {
    path: '/quiz',
    name: 'quiz',
    component: quiz,
    meta: { titleKey: 'learn.quiz', requiresAuth: true },
  },
  {
    path: '/quiz_endless',
    name: 'quiz_endless',
    component: quiz_endless,
    meta: { titleKey: 'learn.endless', requiresAuth: true },
  },
  {
    path: '/al_trans',
    name: 'al_trans',
    component: () => import('../views/al_trans.vue'),
    meta: { titleKey: 'nav.camera', requiresAuth: true },
  },
  {
    path: '/gesture_quiz',
    name: 'gesture_quiz',
    component: () => import('../views/GestureQuiz.vue'),
    meta: { titleKey: 'learn.gestureQuiz', requiresAuth: true },
  },
  {
    path: '/ai_sparring',
    name: 'ai_sparring',
    component: () => import('../views/AiSparring.vue'),
    meta: { titleKey: 'nav.aiSparring', requiresAuth: true },
  },
  {
    path: '/shop',
    name: 'shop',
    component: shop,
    meta: { titleKey: 'nav.shop', requiresAuth: true },
  },
  {
    path: '/daily_5',
    name: 'daily_5',
    component: daily_5,
    meta: { titleKey: 'learn.daily', requiresAuth: true },
  },
  {
    path: '/marathon',
    name: 'marathon',
    component: marathon,
    meta: { titleKey: 'learn.marathon', requiresAuth: true },
  },
  {
    path: '/ranking',
    name: 'ranking',
    component: ranking,
    meta: { titleKey: 'learn.ranking', requiresAuth: true },
  },
  {
    path: '/duel',
    name: 'duel',
    component: Duel,
    meta: { titleKey: 'learn.duel', requiresAuth: true },
  },
  {
    path: '/about',
    name: 'about',
    component: InfoPage,
    props: { kind: 'about' },
    meta: { titleKey: 'nav.about' },
  },
  {
    path: '/privacy',
    name: 'privacy',
    component: InfoPage,
    props: { kind: 'privacy' },
    meta: { titleKey: 'nav.privacy' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: InfoPage,
    props: { kind: 'missing' },
    meta: { titleKey: 'nav.missing' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  const loggedIn = await restoreSession();
  if (to.meta.requiresAuth && !loggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (to.meta.guestOnly && loggedIn) return { name: 'Home' };
});

router.afterEach((to) => {
  applyDocumentTitle(to.meta?.titleKey);
});

export default router;

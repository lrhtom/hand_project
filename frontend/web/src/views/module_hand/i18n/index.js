import { createI18n } from 'vue-i18n';
import { messages } from './messages.js';

export const supportedLocales = ['zh-CN', 'en'];
const storageKey = 'hand-project-locale';
const defaultLocale = 'en';
let currentTitleKey = null;

function initialLocale() {
  try {
    const selected = localStorage.getItem(storageKey);
    return supportedLocales.includes(selected) ? selected : defaultLocale;
  } catch {
    return defaultLocale;
  }
}

const startingLocale = initialLocale();
if (typeof document !== 'undefined') {
  document.documentElement.lang = startingLocale;
}

export const i18n = createI18n({
  legacy: false,
  locale: startingLocale,
  fallbackLocale: defaultLocale,
  messages,
  flatJson: true,
});

export function applyDocumentTitle(titleKey = currentTitleKey) {
  currentTitleKey = titleKey ?? null;
  if (typeof document === 'undefined') return;
  const brand = i18n.global.t('nav.brand');
  if (currentTitleKey && i18n.global.te(currentTitleKey)) {
    const pageTitle = i18n.global.t(currentTitleKey);
    document.title = currentTitleKey === 'nav.home' ? brand : `${pageTitle} — ${brand}`;
  } else {
    document.title = brand;
  }
}

export function setLocale(locale) {
  if (!supportedLocales.includes(locale)) return;
  i18n.global.locale.value = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
  try { localStorage.setItem(storageKey, locale); } catch { /* The locale still applies to this page. */ }
  applyDocumentTitle();
}

export function localized(value, locale = i18n.global.locale.value) {
  return typeof value === 'string' ? value : value?.[locale] ?? value?.[defaultLocale] ?? '';
}

export function errorKey(error, fallback = 'common.requestError') {
  const key = 'error.' + error?.response?.data?.code;
  return i18n.global.te(key) ? key : fallback;
}

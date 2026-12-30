<template>
  <StudyWorkspace :side-width="255" :hide-side="true" :side-height="170">
    <template #side>
      <section class="card progress">
        <h2>{{ t("study.title") }}</h2>
        <p>
          {{ t("study.due") }} <b>{{ today.due }}</b>
        </p>
        <p>
          {{ t("study.new") }} <b>{{ today.new }}</b>
        </p>
        <p>
          {{ t("study.done") }} <b>{{ history.length }}</b>
        </p>
        <button @click="download">{{ t("study.export") }}</button>
      </section>
    </template>
    <section class="card review">
      <p v-if="error" role="alert">
        {{ error }} <button @click="load">{{ t("study.reload") }}</button>
      </p>
      <p v-if="result" aria-live="polite">{{ t("study.next") }} {{ result }}</p>
      <template v-if="card">
        <h2>{{ t("study." + card.direction) }}</h2>
        <h1 v-if="card.direction === 'produce' || reveal">
          {{ localized(card.word.label, locale) }}
        </h1>
        <SignAvatar3D
          v-if="card.direction === 'recognize' || reveal"
          :key="card.concept"
          :sign-id="card.concept"
          :hide-answer="!reveal"
        />
        <button v-if="!reveal" class="btn-primary" :disabled="busy" @click="show">
          {{ t("study.show") }}
        </button>
        <template v-else>
          <p>{{ localized(card.word.instructions, locale) }}</p>
          <div class="ratings">
            <button
              v-for="(seconds, i) in reveal.intervals"
              :key="i"
              :disabled="busy"
              @click="rate(i + 1)"
            >
              {{ t("study.rate" + i) }} <small>{{ interval(seconds) }}</small>
            </button>
          </div>
        </template>
      </template>
      <template v-else-if="!busy && !error">
        <h2>{{ t("study.empty") }}</h2>
        <p v-if="today.nextDue">{{ t("study.next") }} {{ date(today.nextDue) }}</p>
        <RouterLink to="/learn">{{ t("nav.learn") }}</RouterLink>
      </template>
      <StudyInsights v-if="today.preferences" :today="today" :history="history" />
      <details v-if="history.length">
        <summary>{{ t("study.history") }}</summary>
        <p v-for="row in history.slice(0, 20)" :key="row.id">
          {{ row.concept }} · {{ t("study." + row.direction) }} ·
          {{ t("study.rate" + (row.rating - 1)) }} · {{ date(row.due) }}
        </p>
        <button @click="download">{{ t("study.export") }}</button>
      </details>
      <details v-if="today.preferences">
        <summary>{{ t("study.preferences") }}</summary>
        <form class="prefs" @submit.prevent="save">
          <label
            >{{ t("study.limit") }}
            <input
              type="number"
              min="0"
              max="20"
              required
              v-model.number="today.preferences.new_limit"
          /></label>
          <label
            >{{ t("study.timezone") }}
            <input type="text" required v-model="today.preferences.timezone"
          /></label>
          <button :disabled="busy">{{ t("study.save") }}</button>
        </form>
      </details>
      <details v-if="today.states?.length">
        <summary>{{ t("study.manage") }}</summary>
        <p v-for="row in today.states" :key="row.concept + row.direction">
          {{ row.concept }} · {{ t("study." + row.direction) }} · {{ date(row.due) }}
          <button :disabled="busy" @click="toggle(row)">
            {{ t(row.paused ? "study.resume" : "study.pause") }}
          </button>
        </p>
      </details>
    </section>
  </StudyWorkspace>
</template>
<script setup>
import { computed, ref, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { api } from "../services/session.js";
import { localized } from "../i18n/index.js";
import StudyInsights from "../components/StudyInsights.vue";
import SignAvatar3D from "../components/SignAvatar3D.vue";
import StudyWorkspace from "../components/StudyWorkspace.vue";
const { t, locale } = useI18n();
const today = ref({}),
  history = ref([]),
  busy = ref(true),
  reveal = ref(null),
  error = ref(""),
  result = ref("");
const card = computed(() => today.value.next);
const date = (value) => new Date(value).toLocaleString(locale.value);
let key;
function target() {
  const { concept, direction, revision } = card.value;
  return { concept, direction, revision };
}
function interval(s) {
  const unit = s >= 86400 ? "day" : s >= 3600 ? "hour" : "minute";
  return new Intl.RelativeTimeFormat(locale.value).format(
    Math.round(s / { day: 86400, hour: 3600, minute: 60 }[unit]),
    unit
  );
}
async function perform(action) {
  busy.value = true;
  error.value = "";
  try {
    await action();
  } catch {
    error.value = t("common.requestError");
  } finally {
    busy.value = false;
  }
}
async function refresh() {
  reveal.value = null;
  today.value = (await api.get("/api/v1/today")).data;
  history.value = (await api.get("/api/v1/reviews")).data;
  key = crypto.randomUUID();
}
function load() {
  return perform(refresh);
}
function show() {
  return perform(async () => {
    reveal.value = (await api.post("/api/v1/reviews/reveal", target())).data;
  });
}
function rate(rating) {
  return perform(async () => {
    const { data } = await api.post("/api/v1/reviews", {
      ...target(),
      rating,
      proof: reveal.value.proof,
      requestKey: key,
    });
    result.value = date(data.due);
    await refresh();
  });
}
function save() {
  return perform(async () => {
    await api.put("/api/v1/preferences", today.value.preferences);
    await refresh();
  });
}
function toggle(row) {
  return perform(async () => {
    await api.put("/api/v1/reviews/paused", { ...row, paused: !row.paused });
    await refresh();
  });
}
function download() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(history.value, null, 2)], { type: "application/json" })
  );
  link.download = "asl-reviews.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
onMounted(load);
</script>
<style scoped>
.review,
.progress {
  background: var(--surface);
  padding: clamp(14px, 2vw, 32px);
  border-radius: var(--radius);
}
.review {
  text-align: center;
  min-width: 0;
}
.ratings {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(116px, 1fr));
}
small {
  display: block;
  font-weight: 400;
}
details {
  margin-top: 26px;
}
summary {
  cursor: pointer;
}
.prefs {
  display: grid;
  justify-items: center;
  gap: 12px;
  margin-block: 14px;
}
.prefs input {
  max-width: 100%;
  border: 1px solid var(--border);
  padding: 6px;
  border-radius: 6px;
}
</style>

<template>
  <details class="insights">
    <summary>{{ t('progress.title') }}</summary>
    <div class="directions">
      <section v-for="row in breakdown" :key="row.direction">
        <h3>{{ t('study.' + row.direction) }}</h3>
        <p>{{ t('progress.numbers', row) }}</p>
        <p v-if="row.missed">{{ t('progress.again') }} · {{ row.missed }}</p>
        <p v-if="row.next">{{ t('study.next') }} {{ new Date(row.next).toLocaleString(locale) }}</p>
      </section>
    </div>
    <ol class="week">
      <li v-for="day in week" :key="day.label">
        <span>{{ day.label }}</span>
        <b :style="{height: day.height + 'px'}"></b>
        <strong>{{ day.total }}</strong>
      </li>
    </ol>
  </details>
  <details class="insights" @toggle="loadDeck">
    <summary>{{ t('deck.title') }} · {{ cards.length }}</summary>
    <p>{{ t('deck.hint') }}</p>
    <div class="words">
      <label v-for="word in words" :key="word.id">
        <input type="checkbox" :value="word.id" v-model="cards" @change="save">
        {{ localized(word.label, locale) }}
      </label>
    </div>
    <div class="actions">
      <button class="btn-secondary" :disabled="!cards.length" @click="download">{{ t('deck.export') }}</button>
      <label>{{ t('deck.import') }} <input type="file" accept=".json" @change="merge"></label>
    </div>
    <p role="status">{{ notice }}</p>
    <template v-if="current">
      <h3>{{ localized(current.label, locale) }}</h3>
      <SignAvatar3D :key="current.id" :sign-id="current.id" />
      <button class="btn-primary" @click="index++">{{ t('deck.next') }}</button>
    </template>
  </details>
</template>
<script setup>
import {computed,ref} from 'vue';
import {useI18n} from 'vue-i18n';
import {localized} from '../i18n/index.js';
import {api,user} from '../services/session.js';
import SignAvatar3D from './SignAvatar3D.vue';
import {mergeDeck, summarizeWeek} from '../utils/insights.js';
const props = defineProps({today:Object, history:Array});
const { t, locale } = useI18n();
const week = computed(() => summarizeWeek(props.history, props.today.preferences.timezone));
const breakdown = computed(() => ['recognize','produce'].map(direction => {
  const events = props.history.filter(item => item.direction === direction);
  const open = props.today.states.filter(item => item.direction === direction && !item.paused);
  const again = events.filter(item => item.rating === 1);
  return {direction, total:events.length, retries:again.length, missed:again[0]?.concept,
    due: open.filter(item => Date.parse(item.due) <= Date.now()).length, next:open[0]?.due};
}));
const storage = 'hand.deck.' + user.value.account_id;
const words = ref([]);
const cards = ref([]);
const index = ref(0);
const opened = ref(false);
const notice = ref('');
const current = computed(() => opened.value && words.value.find(word => word.id === cards.value[index.value % cards.value.length]));
async function loadDeck(event) {
  opened.value = event.target.open;
  if (!opened.value || words.value.length) return;
  try {
    words.value = (await api.get('/api/learning/catalog')).data.vocabulary;
    const raw = localStorage.getItem(storage);
    if (raw) cards.value = mergeDeck(JSON.parse(raw), [], words.value).cards;
  } catch { notice.value = t('deck.error'); }
}
function pack() { return JSON.stringify({version:1, language:'ASL', concepts:cards.value}, null, 2); }
function save() {
  index.value = 0;
  try { localStorage.setItem(storage, pack()); }
  catch { notice.value = t('deck.error'); }
}
function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([pack()], {type:'application/json'}));
  a.download = 'asl-deck.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function merge(event) {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    if (file.size > 65536 || !words.value.length) throw new Error();
    const result = mergeDeck(JSON.parse(await file.text()), cards.value, words.value);
    cards.value = result.cards;
    notice.value = t('deck.result', result);
    save();
  } catch { notice.value = t('deck.error'); }
}
</script>
<style scoped>
.insights { text-align:left; margin:14px 0; overflow-wrap:anywhere }
summary { cursor:pointer;font-weight:600 }
.directions,.words,.actions { display:flex; flex-wrap:wrap; gap:14px; margin:16px 0; align-items:center }
.directions section { flex:1 1 200px; border-left:3px solid var(--primary); padding:0 14px }
.directions p,.directions h3 { margin:6px 0 }
.week { display:grid;grid-template-columns:repeat(7,1fr);align-items:end;padding:0;list-style:none;text-align:center;font-size:12px }
.week b { display:block;background:var(--primary);max-width:20px;border-radius:4px 4px 0 0;margin:5px auto }
.actions input { display:block;max-width:100% }
.actions label { min-width:0 }
</style>

import {framingHint} from '../src/views/module_hand/utils/framing.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeDeck,summarizeWeek} from '../src/views/module_hand/utils/insights.js';
import {textToSignSequence,sampleTimeline} from '../src/views/module_hand/utils/signSequencer.js';
import {resolveSignClip} from '../src/views/module_hand/utils/signPoses.js';

test('import deduplicates valid course IDs and never imports unfamiliar content', () => {
  const payload = {version:1, language:'ASL', concepts:['hello','help','help','other']};
  const merged = mergeDeck(payload,['hello'],[{id:'hello'},{id:'help'}]);
  assert.deepEqual(merged,{added:1,missing:1,repeated:2,cards:['hello','help']});
  assert.throws(() => mergeDeck({...payload,language:'other'},[],[]));
  assert.throws(() => mergeDeck({...payload,concepts:[{}]},[],[]));
});

test('calendar day totals follow the learner time zone, including spring forward', () => {
  const events = ['2026-03-08T04:10Z','2026-03-08T05:10Z','2026-03-09T03:55Z'].map(reviewedAt => ({reviewedAt}));
  const week = summarizeWeek(events,'America/New_York',new Date('2026-03-09T04:15Z'));
  assert.deepEqual(week.slice(-3).map(d=>d.total),[1,2,0]);
});

test('family signs have distinct contact heights and smooth transfers in bilingual phrases', () => {
  const height = id => resolveSignClip(id).keyframes[1].pose.upperBody.rightHand[4][1];
  assert.ok(height('dad') > height('mom') + 0.12);
  const timeline = textToSignSequence('妈妈 Dad 牛奶');
  assert.deepEqual(timeline.tokens.map(t=>t.clipId), ['mother','father','milk']);
  let prev;
  for(let ms=0;ms<timeline.totalMs;ms+=8){
    const wrist = sampleTimeline(timeline,ms).pose.upperBody.rightHand[0];
    if(prev) assert.ok(Math.hypot(...wrist.map((x,i)=>x-prev[i])) < 0.024);
    prev=wrist;
  }
});

test('clipped, missing and tiny hands do not enter scoring', () => {
  assert.equal(framingHint([]),'camera.centerHands');
  const hand = Array.from({length:21},()=>({x:0.5,y:0.45}));
  assert.equal(framingHint([hand]),'camera.moveCloser');
  hand[9].y=0.32;
  assert.equal(framingHint([hand]),'');
  hand[4].x=-0.02;
  assert.equal(framingHint([hand]),'camera.centerHands');
});

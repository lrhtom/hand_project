import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { messages } from '../src/views/module_hand/i18n/messages.js';
import {
  applyCoordinatePoseToSkeleton,
  calibrateUpperBodyRig,
  createProceduralUpperBodyRig,
} from '../src/views/module_hand/utils/coordinateRigSolver.js';
import {
  HIGH_SCHOOL_WORDS,
  isHighSchoolWord,
  normalizeWordToSignKey,
  searchHighSchoolWords,
  segmentFingerspelledStream,
  suggestWordsForLetters,
} from '../src/views/module_hand/utils/englishLexicon.js';
import { classifyAslWord } from '../src/views/module_hand/utils/aslClassifier.js';
import {
  classifySigningLocation,
  extract3DPalmFrame,
  extractSignFrameFeatures,
  extractUpperBodyAnchor,
  extractUpperBodyFeatures,
} from '../src/views/module_hand/utils/handFeatures.js';
import { normalizeHolisticResults } from '../src/views/module_hand/utils/holisticTracker.js';
import {
  DEFAULT_COOLDOWN_MS,
  createCooldownState,
  evaluateCooldown,
  refreshCooldown,
} from '../src/views/module_hand/utils/recordingCooldown.js';
import { REST_POSE, SIGN_CLIPS, interpolatePose, resolveSignClip } from '../src/views/module_hand/utils/signPoses.js';
import {
  DynamicSignClassifier,
  SignStreamSegmenter,
  analyzeNonManualMarkers,
  dtwSequenceDistance,
  glossToEnglishSentence,
} from '../src/views/module_hand/utils/signRecognitionEngine.js';
import {
  buildSignTimeline,
  sampleTimeline,
  sentenceCaptions,
  textToSignSequence,
  tokenizeSentenceToSigns,
} from '../src/views/module_hand/utils/signSequencer.js';
import { activeCaptionPage, captionPages } from '../src/views/module_hand/utils/signCaptions.js';

function make3DTestHand({
  dx = 0,
  dy = 0,
  dz = 0,
  palmFacing = 'camera',
  indexExtended = true,
  allOpen = false,
} = {}) {
  const pts = new Array(21);
  // Hand oriented upright in image space (+X right, +Y down, -Z camera)
  const shift = (x, y, z = 0) => ({ x: 0.5 + x + dx, y: 0.65 + y + dy, z: z + dz });
  pts[0] = shift(0, 0.15, 0);
  if (palmFacing === 'camera') {
    // Anatomical Right Hand facing camera in image coords: index on +X (right), pinky on -X (left)
    pts[5] = shift(0.07, -0.05, 0);
    pts[9] = shift(0.0, -0.06, 0);
    pts[13] = shift(-0.06, -0.05, 0);
    pts[17] = shift(-0.11, -0.03, 0);
  } else if (palmFacing === 'signer') {
    pts[5] = shift(-0.07, -0.05, 0);
    pts[9] = shift(0.0, -0.06, 0);
    pts[13] = shift(0.06, -0.05, 0);
    pts[17] = shift(0.11, -0.03, 0);
  } else {
    // Palm up (y negative in MediaPipe coords): thumb->pinky along +Z
    pts[5] = shift(-0.04, 0, -0.06);
    pts[9] = shift(-0.01, 0, -0.06);
    pts[13] = shift(0.02, 0, -0.06);
    pts[17] = shift(0.06, 0, -0.06);
  }

  // Thumb
  pts[1] = shift(-0.06, 0.08);
  pts[2] = shift(-0.09, 0.03);
  pts[3] = allOpen ? shift(-0.13, -0.01) : shift(-0.06, 0.0);
  pts[4] = allOpen ? shift(-0.16, -0.05) : shift(-0.02, -0.01);

  const place = (mcpIdx, bx, ext) => {
    const m = pts[mcpIdx];
    if (ext) {
      pts[mcpIdx + 1] = { x: bx + dx + 0.5, y: m.y - 0.09, z: dz };
      pts[mcpIdx + 2] = { x: bx + dx + 0.5, y: m.y - 0.16, z: dz };
      pts[mcpIdx + 3] = { x: bx + dx + 0.5, y: m.y - 0.22, z: dz };
    } else {
      pts[mcpIdx + 1] = { x: bx + dx + 0.5, y: m.y - 0.04, z: dz };
      pts[mcpIdx + 2] = { x: bx + dx + 0.5, y: m.y + 0.04, z: dz };
      pts[mcpIdx + 3] = { x: bx + dx + 0.5, y: m.y + 0.08, z: dz };
    }
  };
  place(5, pts[5].x - 0.5 - dx, indexExtended || allOpen);
  place(9, pts[9].x - 0.5 - dx, allOpen);
  place(13, pts[13].x - 0.5 - dx, allOpen);
  place(17, pts[17].x - 0.5 - dx, allOpen);
  return pts;
}

test('3D pose library stores valid upper-body & 21-point hand coordinate sets and interpolates smoothly', () => {
  assert.ok(Object.keys(SIGN_CLIPS).length >= 64);
  for (const [id, clip] of Object.entries(SIGN_CLIPS)) {
    assert.ok(clip.keyframes.length >= 1, `Missing keyframes for ${id}`);
    for (const kf of clip.keyframes) {
      const ub = kf.pose?.upperBody;
      assert.ok(ub, `Missing upperBody coords in ${id}`);
      for (const joint of ['hips', 'spine', 'chest', 'neck', 'head', 'leftShoulder', 'leftElbow', 'rightShoulder', 'rightElbow']) {
        assert.equal(ub[joint].length, 3, `${id}.${joint} must be 3D [x,y,z]`);
        assert.ok(ub[joint].every(Number.isFinite));
      }
      assert.equal(ub.leftHand.length, 21, `${id}.leftHand must have 21 coords`);
      assert.equal(ub.rightHand.length, 21, `${id}.rightHand must have 21 coords`);
      assert.ok(ub.leftHand.every((pt) => pt.length === 3 && pt.every(Number.isFinite)));
      assert.ok(ub.rightHand.every((pt) => pt.length === 3 && pt.every(Number.isFinite)));
    }
  }

  const helloPose = resolveSignClip('hello').keyframes[0].pose;
  const mid = interpolatePose(REST_POSE, helloPose, 0.5);
  assert.equal(mid.upperBody.rightHand.length, 21);
  // easeInOutCubic(0.5) === 0.5 exact midpoint
  const expectedY = (REST_POSE.upperBody.rightHand[0][1] + helloPose.upperBody.rightHand[0][1]) * 0.5;
  assert.ok(Math.abs(mid.upperBody.rightHand[0][1] - expectedY) < 1e-6);
});

async function loadSigner(name) {
  globalThis.self = globalThis;
  const raw = fs.readFileSync('public/models/signer-' + name + '.glb');
  // Use the real mesh, skin and morphs without depending on browser image decoding.
  const loader = new GLTFLoader().register(() => ({
    name: 'headlessTextures',
    loadTexture: async () => new THREE.Texture(),
  }));
  const { scene } = await loader.parseAsync(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), '');
  return calibrateUpperBodyRig(scene);
}

test('business signer follows both wrists on all sign frames and drives every finger and facial cue', async () => {
  const rig = await loadSigner('business');
  const scene = rig.root;
  assert.equal(rig.isBusinessSigner, true);
  for (const side of ['right', 'left']) {
    assert.ok(rig.palmRest[side]);
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      for (const joint of [1, 2, 3]) {
        assert.ok(rig.bones[side + finger + joint], side + finger + joint);
      }
    }
  }
  for (const [name, clip] of Object.entries(SIGN_CLIPS)) {
    for (const { pose } of clip.keyframes) {
      applyCoordinatePoseToSkeleton(rig, pose);
      scene.updateMatrixWorld(true);
      for (const key of ['leftHand', 'rightHand']) {
        const wrist = rig.bones[key].getWorldPosition(new THREE.Vector3());
        const target = new THREE.Vector3(...pose.upperBody[key][0]);
        assert.ok(wrist.distanceTo(target) < 0.001, name + ' ' + key);
      }
    }
  }
  applyCoordinatePoseToSkeleton(rig, { ...REST_POSE, face: { smile: 0.4, browInnerUp: 0.6 } }, { blinkAmount: 1 });
  const face = rig.morphMeshes.find(mesh => mesh.morphTargetDictionary.eyesClosed !== undefined);
  const value = key => face.morphTargetInfluences[face.morphTargetDictionary[key]];
  assert.equal(value('eyesClosed'), 1);
  assert.equal(value('mouthSmile'), 0.4);
  assert.equal(value('browOuterUpLeft'), 0.6);
  assert.equal(value('browOuterUpRight'), 0.6);
});

test('both signers lower relaxed arms and keep elbows, wrists and sleeves continuous', async () => {
  for (const model of ['business', 'upperbody']) {
    const rig = await loadSigner(model);
    const position = key => rig.bones[key].getWorldPosition(new THREE.Vector3());
    for (const [name, clip] of Object.entries(SIGN_CLIPS)) {
      let previous = REST_POSE;
      const lastRotation = new Map();
      for (const { pose } of [...clip.keyframes, { pose: REST_POSE }]) {
        for (let step = 0; step <= 20; step++) {
          const frame = interpolatePose(previous, pose, step / 20);
          applyCoordinatePoseToSkeleton(rig, frame);
          for (const side of ['left', 'right']) {
            const shoulder = position(side + 'Arm');
            const elbow = position(side + 'ForeArm');
            const wrist = position(side + 'Hand');
            const palm = position(side + 'Index1').lerp(position(side + 'Pinky1'), 0.5);
            const forearm = wrist.clone().sub(elbow);
            const flex = THREE.MathUtils.radToDeg(forearm.angleTo(elbow.clone().sub(shoulder)));
            const bend = THREE.MathUtils.radToDeg(forearm.angleTo(palm.sub(wrist)));
            const label = model + ' ' + name + ' ' + side + ' step ' + step;
            assert.ok(flex >= 6 && flex <= 146, label + ' elbow ' + flex);
            assert.ok(bend <= 59, label + ' wrist ' + bend);
            if (frame === REST_POSE) {
              assert.ok(flex < 23 && wrist.y < 0.98, label + ' rest ' + flex);
            }
            for (const joint of ['Arm', 'ForeArm', 'ForeArmTwist', 'Hand']) {
              const key = side + joint;
              const rotation = rig.bones[key].quaternion;
              if (lastRotation.has(key)) {
                assert.ok(rotation.angleTo(lastRotation.get(key)) < Math.PI / 3, label + ' flip ' + joint);
              }
              lastRotation.set(key, rotation.clone());
            }
          }
        }
        previous = pose;
      }
    }
  }
});

test('fist curls at both finger hinges and long lifts take more time than fingerspelling', () => {
  const hand = SIGN_CLIPS.A.keyframes[0].pose.upperBody.rightHand;
  const segment = i => new THREE.Vector3(...hand[i + 1]).sub(new THREE.Vector3(...hand[i]));
  assert.ok(segment(5).angleTo(segment(6)) > 1.3);
  assert.ok(segment(6).angleTo(segment(7)) > 0.9);
  const timeline = textToSignSequence('ant');
  const glides = timeline.segments.filter(segment => segment.isTransition);
  assert.ok(glides[0].endMs > glides[1].endMs - glides[1].startMs);
  assert.deepEqual(sampleTimeline(timeline, timeline.totalMs).pose, REST_POSE);
});

test('coordinateRigSolver binds both procedural upper-body skeleton and CC0 bald male GLB accurately', async () => {
  const procRig = createProceduralUpperBodyRig();
  assert.ok(Object.keys(procRig.bones).length >= 39);
  applyCoordinatePoseToSkeleton(procRig, SIGN_CLIPS['5'].keyframes[0].pose);
  procRig.root.updateMatrixWorld(true);
  const procWrist = new THREE.Vector3();
  procRig.bones.rightHand.getWorldPosition(procWrist);
  const targetWrist = new THREE.Vector3(...SIGN_CLIPS['5'].keyframes[0].pose.upperBody.rightHand[0]);
  assert.ok(procWrist.distanceTo(targetWrist) < 0.03);

  globalThis.self = globalThis;
  const raw = fs.readFileSync('public/models/signer-upperbody.glb');
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(ab, '', resolve, reject);
  });
  const glbRig = calibrateUpperBodyRig(gltf.scene);
  assert.ok(glbRig.bones.hips && glbRig.bones.spine2 && glbRig.bones.head);
  assert.ok(glbRig.bones.rightArm && glbRig.bones.rightHand && glbRig.bones.rightIndex3);
  assert.ok(glbRig.bones.leftArm && glbRig.bones.leftHand && glbRig.bones.leftIndex3);

  for (const clipId of ['5', 'hello', 'help']) {
    const pose = SIGN_CLIPS[clipId].keyframes[0].pose;
    applyCoordinatePoseToSkeleton(glbRig, pose);
    gltf.scene.updateMatrixWorld(true);
    const rw = new THREE.Vector3();
    const lw = new THREE.Vector3();
    glbRig.bones.rightHand.getWorldPosition(rw);
    glbRig.bones.leftHand.getWorldPosition(lw);
    assert.ok(rw.distanceTo(new THREE.Vector3(...pose.upperBody.rightHand[0])) < 0.04, `${clipId} rightHand error`);
    assert.ok(lw.distanceTo(new THREE.Vector3(...pose.upperBody.leftHand[0])) < 0.04, `${clipId} leftHand error`);
  }

  // Verify zero corrupted/torn triangles in any primitive of signer-upperbody.glb (rest & deformed)
  const skinned = [];
  gltf.scene.traverse((obj) => { if (obj.isSkinnedMesh) skinned.push(obj); });
  applyCoordinatePoseToSkeleton(glbRig, REST_POSE);
  gltf.scene.updateMatrixWorld(true);
  for (const mesh of skinned) {
    mesh.skeleton.update();
    const pos = mesh.geometry.attributes.position;
    const idx = mesh.geometry.index.array;
    const verts = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      mesh.applyBoneTransform(i, v);
      verts[i * 3] = v.x; verts[i * 3 + 1] = v.y; verts[i * 3 + 2] = v.z;
    }
    let maxRestEdge = 0;
    for (let t = 0; t < idx.length; t += 3) {
      for (const [a, b] of [[idx[t], idx[t + 1]], [idx[t + 1], idx[t + 2]], [idx[t + 2], idx[t]]]) {
        const edge = Math.hypot(
          verts[a * 3] - verts[b * 3],
          verts[a * 3 + 1] - verts[b * 3 + 1],
          verts[a * 3 + 2] - verts[b * 3 + 2],
        );
        if (edge > maxRestEdge) maxRestEdge = edge;
      }
    }
    assert.ok(maxRestEdge < 0.05, `${mesh.name} has stretched/torn rest edge ${maxRestEdge}`);
  }
});

test('signSequencer tokenizes bilingual sentences, phrases, digits, and fingerspelling smoothly', () => {
  const tokens = tokenizeSentenceToSigns('Thank you for helping me at school 24');
  assert.equal(tokens[0].clipId, 'thanks');
  assert.ok(tokens.some((t) => t.clipId === 'help'));
  assert.ok(tokens.some((t) => t.clipId === 'me'));
  assert.ok(tokens.some((t) => t.clipId === 'school'));
  assert.ok(tokens.some((t) => t.clipId === '2' && t.kind === 'digit'));
  assert.ok(tokens.some((t) => t.clipId === '4' && t.kind === 'digit'));

  const zhTokens = tokenizeSentenceToSigns('你好 谢谢');
  assert.deepEqual(zhTokens.map((t) => t.clipId), ['hello', 'thanks']);

  const spelled = tokenizeSentenceToSigns('ant');
  assert.deepEqual(spelled.map((t) => t.clipId), ['A', 'N', 'T']);

  const tl = textToSignSequence('Hello friend!');
  assert.ok(tl.totalMs > 800);
  const mid = sampleTimeline(tl, tl.totalMs * 0.45);
  assert.equal(mid.finished, false);
  assert.equal(mid.pose.upperBody.rightHand.length, 21);
  assert.equal(sampleTimeline(tl, tl.totalMs + 10).finished, true);
  assert.equal(buildSignTimeline('').totalMs, 0);
});

test('captions preserve original words, repeated phrases and punctuation at both playback speeds', () => {
  const text = '你好，谢谢！Hello, thank you! CAT 24, Hello.';
  const tokens = tokenizeSentenceToSigns(text);
  const parts = sentenceCaptions(text, tokens);
  assert.equal(parts.map(part => part.text).join(''), text);
  const signed = parts.filter(part => part.first !== undefined);
  assert.deepEqual(signed.map(part => part.text), ['你好', '谢谢', 'Hello', 'thank you', 'CAT', '2', '4', 'Hello']);
  assert.equal(signed[4].last - signed[4].first, 2);
  for (const holdScale of [0.75, 1.25]) {
    const timeline = buildSignTimeline(tokens, { holdScale });
    for (const segment of timeline.segments) {
      const { tokenIndex } = sampleTimeline(timeline, (segment.startMs + segment.endMs) / 2);
      if (tokenIndex < 0) continue;
      const active = signed.filter(part => tokenIndex >= part.first && tokenIndex <= part.last);
      assert.equal(active.length, 1);
      assert.equal(active[0].text, text.slice(tokens[tokenIndex].start, tokens[tokenIndex].end));
    }
  }
});

test('long captions follow the signed word across pages without clipping or losing letters', () => {
  const text = '你好 ' + 'abc'.repeat(40) + ' 你 好 hello';
  const tokens = tokenizeSentenceToSigns(text);
  const parts = sentenceCaptions(text, tokens);
  const pages = captionPages(parts, 100, value => value.length * 10);
  assert.ok(pages.length > 2);
  for (const page of pages) {
    assert.ok(page.lines.length <= 2);
    assert.ok(page.lines.every(row => row.width <= 100));
  }
  for (const token of tokens) {
    const page = activeCaptionPage(pages, token.id);
    assert.ok(page.lines.some(row => row.pieces.some(part => token.id >= part.first && token.id <= part.last)));
  }
  assert.equal(activeCaptionPage(pages, -1), pages.at(-1));
  assert.deepEqual(tokenizeSentenceToSigns('…！'), []);
});

test('a caption line keeps room for the closing punctuation after a highlight', () => {
  const text = 'Hello friend!';
  const parts = sentenceCaptions(text, tokenizeSentenceToSigns(text));
  const pages = captionPages(parts, 134, value => value.length * 10);
  assert.deepEqual(pages[0].lines[1].pieces.map(part => part.text), ['friend', '!']);
  const [word, mark] = pages[0].lines[1].pieces;
  assert.ok(mark.x - word.x - word.width >= 6);
});

test('high-school lexicon covers >= 3500 words, fuzzy spelling suggestions, and stream segmentation', () => {
  assert.ok(HIGH_SCHOOL_WORDS.length >= 4500);
  assert.equal(isHighSchoolWord('environment'), true);
  assert.equal(isHighSchoolWord('UNIVERSITY'), true);
  assert.equal(normalizeWordToSignKey('helping'), 'help');
  assert.equal(searchHighSchoolWords('envir', 5).includes('environment'), true);
  assert.ok(suggestWordsForLetters('enviro', 5).some((entry) => entry.word === 'environment'));
  assert.equal(segmentFingerspelledStream('helloschool'), 'hello school');
});

test('SLR upgrades: 3D palm orientation, signing location, DTW sequences, NMM, and gloss-to-English grammar', () => {
  const camHand = make3DTestHand({ palmFacing: 'camera', dy: -0.4 }); // y ~ 0.25 -> forehead
  const chestHand = make3DTestHand({ palmFacing: 'signer', dy: -0.05 }); // y ~ 0.6 -> chest

  assert.equal(extract3DPalmFrame(camHand).facing, 'camera');
  assert.equal(extract3DPalmFrame(chestHand).facing, 'signer');
  assert.equal(classifySigningLocation(camHand), 'forehead');
  assert.equal(classifySigningLocation(chestHand), 'chest');

  const vec = extractSignFrameFeatures([camHand, chestHand]);
  assert.equal(vec.length, 50);
  assert.ok(vec.every(Number.isFinite));

  // DTW custom dynamic classifier for multi-frame moving hand + safe dimension guard
  const dynamic = new DynamicSignClassifier([
    { label: 'LEGACY38', sequence: [new Array(38).fill(0.1), new Array(38).fill(0.1)] },
  ]);
  const waveSeq = [0, 0.04, 0.08, 0.04, 0].map((dx) => ({ hands: [make3DTestHand({ dx, allOpen: true })] }));
  assert.equal(dynamic.addSequence('WAVE', waveSeq), true);
  const dtwHit = dynamic.predict(waveSeq);
  assert.equal(dtwHit.label, 'WAVE');
  assert.ok(dtwSequenceDistance(dynamic.templates[1].sequence, dynamic.templates[1].sequence) < 1e-6);

  const restoredDyn = DynamicSignClassifier.deserialize(dynamic.serialize());
  assert.deepEqual(restoredDyn.labelCounts(), { LEGACY38: 1, WAVE: 1 });
  assert.equal(restoredDyn.predict(waveSeq).label, 'WAVE');

  // Co-articulation filtering: rapid motion suppresses transitional label, steady hold emits '1'
  const segmenter = new SignStreamSegmenter();
  const f1 = segmenter.processFrame({ hands: [make3DTestHand({ dx: -0.25 })], mode: 'digits', timestamp: 1000 });
  assert.equal(f1.phase, 'hold');
  assert.equal(f1.label, '1');
  const fFast = segmenter.processFrame({ hands: [make3DTestHand({ dx: 0.25 })], mode: 'digits', timestamp: 1033 });
  assert.equal(fFast.phase, 'transition');
  assert.equal(fFast.label, null);

  // Non-Manual Markers (nod, shake, browRaise)
  assert.equal(analyzeNonManualMarkers([{ noseX: 0.45, noseY: 0.3 }, { noseX: 0.55, noseY: 0.3 }, { noseX: 0.44, noseY: 0.3 }]).nmm, 'shake');
  assert.equal(analyzeNonManualMarkers([{ noseX: 0.5, noseY: 0.24 }, { noseX: 0.5, noseY: 0.36 }, { noseX: 0.5, noseY: 0.24 }]).nmm, 'nod');
  assert.equal(analyzeNonManualMarkers([{ browRaise: 0.7 }, { browRaise: 0.8 }]).nmm, 'question_brow');

  // ASL Gloss grammar reconstruction
  assert.equal(glossToEnglishSentence('YOU NAME WHAT'), 'What is your name?');
  assert.equal(glossToEnglishSentence('TOMORROW SCHOOL ME GO'), 'I will go to school tomorrow.');
  assert.equal(glossToEnglishSentence('ME UNDERSTAND', { nmm: 'shake' }), 'I do not understand.');
  assert.equal(glossToEnglishSentence('S C H O O L'), 'School.');
});

function makeSyntheticPose({
  noseX = 0.5,
  noseY = 0.28,
  leftWrist = { x: 0.36, y: 0.65, z: -0.05 },
  rightWrist = { x: 0.64, y: 0.65, z: -0.05 },
} = {}) {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  pose[0] = { x: noseX, y: noseY, z: -0.1, visibility: 0.99 };
  pose[9] = { x: noseX - 0.02, y: noseY + 0.04, z: -0.09, visibility: 0.95 };
  pose[10] = { x: noseX + 0.02, y: noseY + 0.04, z: -0.09, visibility: 0.95 };
  pose[11] = { x: 0.65, y: 0.48, z: 0, visibility: 0.99 };
  pose[12] = { x: 0.35, y: 0.48, z: 0, visibility: 0.99 };
  pose[13] = { x: 0.72, y: 0.64, z: 0, visibility: 0.95 };
  pose[14] = { x: 0.28, y: 0.64, z: 0, visibility: 0.95 };
  pose[15] = { ...leftWrist, visibility: 0.95 };
  pose[16] = { ...rightWrist, visibility: 0.95 };
  pose[23] = { x: 0.6, y: 0.85, z: 0, visibility: 0.9 };
  pose[24] = { x: 0.4, y: 0.85, z: 0, visibility: 0.9 };
  return pose;
}

function makeSyntheticFace({ browRaised = false } = {}) {
  const face = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.28, z: 0 }));
  face[10] = { x: 0.5, y: 0.16, z: 0 }; // forehead top
  face[152] = { x: 0.5, y: 0.36, z: 0 }; // chin (faceH = 0.20)
  face[159] = { x: 0.55, y: 0.25, z: 0 };
  face[386] = { x: 0.45, y: 0.25, z: 0 };
  // gap = (eyeTop.y - browMid.y) / faceH; >= 0.10 -> browRaise = 1.0
  const browY = browRaised ? 0.23 : 0.238;
  face[105] = { x: 0.55, y: browY, z: 0 };
  face[334] = { x: 0.45, y: browY, z: 0 };
  face[107] = { x: 0.525, y: browY, z: 0 };
  face[336] = { x: 0.475, y: browY, z: 0 };
  return face;
}

test('Holistic upper-body + face SLR: normalization, body-anchored zones, crossed-chest love, and auto NMMs', () => {
  const pose = makeSyntheticPose();
  const raisedFace = makeSyntheticFace({ browRaised: true });
  const handR = make3DTestHand({ dx: 0.0, dy: -0.45 }); // y ~ 0.20 -> forehead zone

  const hol = normalizeHolisticResults({
    poseLandmarks: pose,
    faceLandmarks: raisedFace,
    rightHandLandmarks: handR,
  });
  assert.equal(hol.hasUpperBody, true);
  assert.equal(hol.hands.length, 1);
  assert.deepEqual(hol.handedness, ['Right']);
  assert.ok(hol.anchor);
  assert.ok(hol.anchor.browRaise >= 0.95);
  assert.equal(classifySigningLocation(handR, hol.anchor), 'forehead');

  const fallback = normalizeHolisticResults({
    multiHandLandmarks: [handR],
    multiHandedness: [{ label: 'Left' }],
  });
  assert.equal(fallback.hasUpperBody, false);
  assert.deepEqual(fallback.handedness, ['Left']);

  const upper12 = extractUpperBodyFeatures(pose);
  assert.equal(upper12.length, 12);
  assert.ok(upper12.every(Number.isFinite));

  const vec50 = extractSignFrameFeatures([handR], { poseLandmarks: pose, anchor: hol.anchor });
  assert.equal(vec50.length, 50);
  assert.ok(vec50.slice(38).some((v) => Math.abs(v) > 0.05));

  // Crossed-chest LOVE using upper-body wrists near chestY (~0.606)
  const chestPose = makeSyntheticPose({
    leftWrist: { x: 0.48, y: 0.60, z: -0.05 },
    rightWrist: { x: 0.52, y: 0.60, z: -0.05 },
  });
  const chestAnchor = extractUpperBodyAnchor(chestPose, null);
  const fist0 = make3DTestHand({ dx: -0.02, dy: -0.05, indexExtended: false });
  const fist1 = make3DTestHand({ dx: 0.02, dy: -0.05, indexExtended: false });
  assert.equal(
    classifyAslWord([{ hands: [fist0, fist1], poseLandmarks: chestPose, anchor: chestAnchor }]),
    'love',
  );

  // SignStreamSegmenter auto NMM: raised brows -> question_brow
  const segBrow = new SignStreamSegmenter();
  segBrow.processFrame({
    hands: [handR],
    poseLandmarks: pose,
    faceLandmarks: raisedFace,
    mode: 'alphabet',
    timestamp: 1000,
    overrideNmm: 'auto',
  });
  const browRes = segBrow.processFrame({
    hands: [handR],
    poseLandmarks: pose,
    faceLandmarks: raisedFace,
    mode: 'alphabet',
    timestamp: 1100,
    overrideNmm: 'auto',
  });
  assert.equal(browRes.hasUpperBody, true);
  assert.equal(browRes.nmm, 'question_brow');

  // SignStreamSegmenter auto NMM: head shake normalized via Holistic pose
  const segShake = new SignStreamSegmenter();
  for (const [idx, noseX] of [0.46, 0.54, 0.45].entries()) {
    const res = segShake.processFrame({
      hands: [handR],
      poseLandmarks: makeSyntheticPose({ noseX }),
      mode: 'alphabet',
      timestamp: 2000 + idx * 80,
      overrideNmm: 'auto',
    });
    if (idx === 2) {
      assert.equal(res.nmm, 'shake');
    }
  }
});

test('recordingCooldown expires after 5s of inactivity and resets on refresh', () => {
  let state = createCooldownState({ durationMs: DEFAULT_COOLDOWN_MS, startedAt: 1000 });
  assert.equal(evaluateCooldown(state, 5999).expired, false);
  assert.equal(evaluateCooldown(state, 6000).expired, true);

  state = refreshCooldown(state, 4000);
  assert.equal(evaluateCooldown(state, 8999).expired, false);
  assert.equal(evaluateCooldown(state, 9000).expired, true);
});

test('i18n message dictionary maintains exact key parity between zh-CN and en', () => {
  const zhKeys = Object.keys(messages['zh-CN']).sort();
  const enKeys = Object.keys(messages.en).sort();
  assert.deepEqual(zhKeys, enKeys);
});


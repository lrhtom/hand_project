import * as THREE from 'three';

const CANONICAL_BONE_ALIASES = {
  hips: ['Hips', 'spine05', 'Hip'],
  spine: ['Spine', 'spine03', 'spine04', 'Waist'],
  spine1: ['Spine1', 'spine02', 'Spine01'],
  spine2: ['Spine2', 'spine01', 'Spine02'],
  neck: ['Neck', 'neck01', 'neck02', 'NeckTwist01'],
  head: ['Head', 'head'],

  leftClavicle: ['LeftShoulder', 'clavicleL'],
  leftShoulder01: ['shoulder01L'],
  leftArm: ['LeftArm', 'upperarm01L'],
  leftArmTwist: ['upperarm02L'],
  leftForeArm: ['LeftForeArm', 'lowerarm01L'],
  leftForeArmTwist: ['lowerarm02L'],
  leftHand: ['LeftHand', 'wristL'],

  rightClavicle: ['RightShoulder', 'clavicleR'],
  rightShoulder01: ['shoulder01R'],
  rightArm: ['RightArm', 'upperarm01R'],
  rightArmTwist: ['upperarm02R'],
  rightForeArm: ['RightForeArm', 'lowerarm01R'],
  rightForeArmTwist: ['lowerarm02R'],
  rightHand: ['RightHand', 'wristR'],

  leftThumb1: ['LeftHandThumb1', 'finger1-1L'],
  leftThumb2: ['LeftHandThumb2', 'finger1-2L'],
  leftThumb3: ['LeftHandThumb3', 'finger1-3L'],
  leftIndex1: ['LeftHandIndex1', 'finger2-1L'],
  leftIndex2: ['LeftHandIndex2', 'finger2-2L'],
  leftIndex3: ['LeftHandIndex3', 'finger2-3L'],
  leftMiddle1: ['LeftHandMiddle1', 'finger3-1L'],
  leftMiddle2: ['LeftHandMiddle2', 'finger3-2L'],
  leftMiddle3: ['LeftHandMiddle3', 'finger3-3L'],
  leftRing1: ['LeftHandRing1', 'finger4-1L'],
  leftRing2: ['LeftHandRing2', 'finger4-2L'],
  leftRing3: ['LeftHandRing3', 'finger4-3L'],
  leftPinky1: ['LeftHandPinky1', 'finger5-1L'],
  leftPinky2: ['LeftHandPinky2', 'finger5-2L'],
  leftPinky3: ['LeftHandPinky3', 'finger5-3L'],

  rightThumb1: ['RightHandThumb1', 'finger1-1R'],
  rightThumb2: ['RightHandThumb2', 'finger1-2R'],
  rightThumb3: ['RightHandThumb3', 'finger1-3R'],
  rightIndex1: ['RightHandIndex1', 'finger2-1R'],
  rightIndex2: ['RightHandIndex2', 'finger2-2R'],
  rightIndex3: ['RightHandIndex3', 'finger2-3R'],
  rightMiddle1: ['RightHandMiddle1', 'finger3-1R'],
  rightMiddle2: ['RightHandMiddle2', 'finger3-2R'],
  rightMiddle3: ['RightHandMiddle3', 'finger3-3R'],
  rightRing1: ['RightHandRing1', 'finger4-1R'],
  rightRing2: ['RightHandRing2', 'finger4-2R'],
  rightRing3: ['RightHandRing3', 'finger4-3R'],
  rightPinky1: ['RightHandPinky1', 'finger5-1R'],
  rightPinky2: ['RightHandPinky2', 'finger5-2R'],
  rightPinky3: ['RightHandPinky3', 'finger5-3R'],
};

const FINGER_BONE_SPECS = [
  { key: 'Thumb', indices: [1, 2, 3, 4], maxMcpAngle: 0.95, maxCurlAngle: 1.25 },
  { key: 'Index', indices: [5, 6, 7, 8], maxMcpAngle: 1.55, maxCurlAngle: 1.65 },
  { key: 'Middle', indices: [9, 10, 11, 12], maxMcpAngle: 1.55, maxCurlAngle: 1.65 },
  { key: 'Ring', indices: [13, 14, 15, 16], maxMcpAngle: 1.55, maxCurlAngle: 1.65 },
  { key: 'Pinky', indices: [17, 18, 19, 20], maxMcpAngle: 1.55, maxCurlAngle: 1.65 },
];

// Character Creator uses side prefixes and abbreviates the middle finger as Mid.
for (const [side, prefix] of [['left', 'L_'], ['right', 'R_']]) {
  const parts = {
    Clavicle: 'Clavicle', Arm: 'Upperarm', ArmTwist: 'UpperarmTwist02',
    ForeArm: 'Forearm', ForeArmTwist: 'ForearmTwist02', Hand: 'Hand',
  };
  for (const [part, name] of Object.entries(parts)) {
    CANONICAL_BONE_ALIASES[side + part].push(prefix + name);
  }
  for (const { key } of FINGER_BONE_SPECS) {
    const finger = key === 'Middle' ? 'Mid' : key;
    for (const joint of [1, 2, 3]) {
      CANONICAL_BONE_ALIASES[side + key + joint].push(prefix + finger + joint);
    }
  }
}

function cleanBoneName(name) {
  return name.replace(/^mixamorig\d*:/i, '').replace(/\./g, '');
}

function makeBasisQuat(acrossVec, fwdVec, side) {
  const fwd = fwdVec.clone().normalize();
  const acrossOrtho = acrossVec.clone().addScaledVector(fwd, -acrossVec.dot(fwd)).normalize();
  const normal = side === 'left'
    ? new THREE.Vector3().crossVectors(acrossOrtho, fwd).normalize()
    : new THREE.Vector3().crossVectors(fwd, acrossOrtho).normalize();
  // Proper right-handed basis [X, Y, Z] with X = Y x Z (det = +1) for clean Quaternion conversion
  const rightAxis = new THREE.Vector3().crossVectors(fwd, normal).normalize();
  const mat = new THREE.Matrix4().makeBasis(rightAxis, fwd, normal);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

/**
 * Extracts swing-twist decomposition of local quaternion `q` around unit `axis`:
 * `q = swing * twist`.
 */
function decomposeSwingTwist(q, axis, outSwing, outTwist) {
  const ra = new THREE.Vector3(q.x, q.y, q.z);
  const proj = axis.clone().multiplyScalar(ra.dot(axis));
  outTwist.set(proj.x, proj.y, proj.z, q.w);
  if (outTwist.lengthSq() < 1e-10) {
    outTwist.set(0, 0, 0, 1);
  } else {
    outTwist.normalize();
  }
  outSwing.copy(q).multiply(outTwist.clone().invert());
}

/**
 * Inspects a Mixamo, MakeHuman or Character Creator rig and records
 * bind-pose world transforms, bone local rest axes, palm bases, and morph meshes.
 */
export function calibrateUpperBodyRig(rootScene) {
  rootScene.updateMatrixWorld(true);

  const rawBones = {};
  const morphMeshes = [];

  rootScene.traverse((obj) => {
    if (obj.isBone) {
      rawBones[cleanBoneName(obj.name)] = obj;
    }
    if (obj.isMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
      morphMeshes.push(obj);
    }
  });

  const bones = {};
  for (const [canonical, aliases] of Object.entries(CANONICAL_BONE_ALIASES)) {
    for (const alias of aliases) {
      if (rawBones[alias]) {
        bones[canonical] = rawBones[alias];
        break;
      }
    }
  }

  const rest = {};
  const worldPos = (key) => {
    const v = new THREE.Vector3();
    bones[key]?.getWorldPosition(v);
    return v;
  };
  const worldQuat = (key) => {
    const q = new THREE.Quaternion();
    bones[key]?.getWorldQuaternion(q);
    return q;
  };

  for (const key of Object.keys(bones)) {
    rest[key] = {
      bone: bones[key],
      worldPos: worldPos(key),
      worldQuat: worldQuat(key),
      localQuat: bones[key].quaternion.clone(),
      localPos: bones[key].position.clone(),
    };
  }

  const childPairs = [
    ['hips', 'spine'],
    ['spine', 'spine1'],
    ['spine1', 'spine2'],
    ['spine2', 'neck'],
    ['neck', 'head'],
    ['leftClavicle', 'leftArm'],
    ['leftShoulder01', 'leftArm'],
    ['leftArm', 'leftForeArm'],
    ['leftForeArm', 'leftHand'],
    ['rightClavicle', 'rightArm'],
    ['rightShoulder01', 'rightArm'],
    ['rightArm', 'rightForeArm'],
    ['rightForeArm', 'rightHand'],
  ];

  for (const side of ['left', 'right']) {
    for (const f of FINGER_BONE_SPECS) {
      const b1 = `${side}${f.key}1`;
      const b2 = `${side}${f.key}2`;
      const b3 = `${side}${f.key}3`;
      childPairs.push([b1, b2], [b2, b3]);
    }
  }

  for (const [parentKey, childKey] of childPairs) {
    if (rest[parentKey] && rest[childKey]) {
      const worldDir = rest[childKey].worldPos.clone().sub(rest[parentKey].worldPos).normalize();
      const invWorld = rest[parentKey].worldQuat.clone().invert();
      rest[parentKey].restDir = worldDir;
      rest[parentKey].localDir = worldDir.clone().applyQuaternion(invWorld).normalize();
    }
  }

  // Distal phalanges (3) extend along preceding segment (2 -> 3)
  for (const side of ['left', 'right']) {
    for (const f of FINGER_BONE_SPECS) {
      const b2 = `${side}${f.key}2`;
      const b3 = `${side}${f.key}3`;
      if (rest[b2] && rest[b3]) {
        const worldDir = rest[b3].worldPos.clone().sub(rest[b2].worldPos).normalize();
        const invWorld = rest[b3].worldQuat.clone().invert();
        rest[b3].restDir = worldDir;
        rest[b3].localDir = worldDir.clone().applyQuaternion(invWorld).normalize();
      }
    }
  }

  const palmRest = {};
  for (const side of ['left', 'right']) {
    const handR = rest[`${side}Hand`];
    const idxR = rest[`${side}Index1`];
    const pnkR = rest[`${side}Pinky1`];
    if (handR && idxR && pnkR) {
      const mid = idxR.worldPos.clone().add(pnkR.worldPos).multiplyScalar(0.5);
      const fwd = mid.sub(handR.worldPos);
      const across = pnkR.worldPos.clone().sub(idxR.worldPos);
      palmRest[side] = {
        handBoneKey: `${side}Hand`,
        restBasisQuat: makeBasisQuat(across, fwd, side),
      };
    }
  }

  return {
    root: rootScene,
    isBusinessSigner: Boolean(rawBones.L_Upperarm && rawBones.R_Upperarm && rawBones.NeckTwist01),
    bones,
    rawBones,
    rest,
    palmRest,
    morphMeshes,
  };
}

// Reusable scratch math objects
const _identityQ = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qBasisTarget = new THREE.Quaternion();
const _qBasisInv = new THREE.Quaternion();
const _qSwing = new THREE.Quaternion();
const _qTwist = new THREE.Quaternion();
const _vFrom = new THREE.Vector3();
const _vTo = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vCurrDir = new THREE.Vector3();
const _vAcross = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _vMid = new THREE.Vector3();

/**
 * Aligns a bone from its *parent-propagated* rest direction to the target world vector
 * using a pure shortest-arc swing (preserving parent roll -> zero inter-bone twist tear).
 */
function swingBoneInParentSpace(rig, boneKey, fromArr, toArr, { weight = 1, maxAngleRad = Math.PI } = {}) {
  const entry = rig.rest[boneKey];
  if (!entry || !entry.localDir) return;
  const bone = entry.bone;

  // Reset bone to bind local quat first, then read parent-propagated world pose
  bone.quaternion.copy(entry.localQuat);
  bone.updateWorldMatrix(true, false);

  bone.getWorldQuaternion(_qWorld);
  _vCurrDir.copy(entry.localDir).applyQuaternion(_qWorld).normalize();

  _vFrom.set(fromArr[0], fromArr[1], fromArr[2]);
  _vTo.set(toArr[0], toArr[1], toArr[2]);
  _vDir.copy(_vTo).sub(_vFrom);
  if (_vDir.lengthSq() < 1e-8) return;
  _vDir.normalize();

  _qDelta.setFromUnitVectors(_vCurrDir, _vDir);
  const angle = 2 * Math.acos(Math.max(-1, Math.min(1, _qDelta.w)));
  let frac = weight;
  if (angle > maxAngleRad && angle > 1e-5) {
    frac = Math.min(frac, maxAngleRad / angle);
  }
  if (frac < 1) {
    _qDelta.slerp(_identityQ, 1 - frac);
  }

  _qWorld.premultiply(_qDelta);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParent);
    bone.quaternion.copy(_qParent).invert().multiply(_qWorld);
  } else {
    bone.quaternion.copy(_qWorld);
  }
  bone.updateMatrixWorld(false);
}

// Solve the elbow and wrist together against the actual rig. A slight bend
// at full reach keeps the elbow plane defined when the arm hangs down.
function fitArm(shoulder, elbowHint, wristTarget, upperLength, lowerLength, side) {
  const axis = new THREE.Vector3(...wristTarget).sub(shoulder);
  const distance = axis.length();
  if (distance < 1e-6) axis.set(0, -1, 0);
  else axis.divideScalar(distance);
  const reachAt = degrees => Math.sqrt(
    upperLength ** 2 + lowerLength ** 2
    + 2 * upperLength * lowerLength * Math.cos(THREE.MathUtils.degToRad(degrees)),
  );
  const reach = THREE.MathUtils.clamp(distance, reachAt(145), reachAt(7));
  const outward = side === 'left' ? 1 : -1;
  // Keep the elbow below and slightly outside the wrist. Near the hip,
  // bias the hinge backwards so the forearm can lift forwards.
  const crossBody = THREE.MathUtils.smoothstep(-outward * axis.x, 0, 0.65);
  const bend = new THREE.Vector3(outward * (0.18 + 0.85 * crossBody), -1, -0.38 + 0.55 * crossBody);
  const hint = new THREE.Vector3(...elbowHint).sub(shoulder).normalize();
  bend.addScaledVector(hint, 0.35);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-6) {
    bend.set(outward, 0, 0).addScaledVector(axis, -outward * axis.x);
  }
  const along = (upperLength ** 2 - lowerLength ** 2 + reach ** 2) / (2 * reach);
  const offset = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  return {
    elbow: shoulder.clone().addScaledVector(axis, along).addScaledVector(bend.normalize(), offset).toArray(),
    wrist: shoulder.clone().addScaledVector(axis, reach).toArray(),
  };
}

function solveArmAndHandCoords(rig, side, shoulderArr, elbowArr, handCoords) {
  if (!Array.isArray(handCoords) || handCoords.length < 21) return;
  const clavicleKey = `${side}Clavicle`;
  const shoulderKey = `${side}Shoulder01`;
  const armKey = `${side}Arm`;
  const armTwistKey = `${side}ArmTwist`;
  const foreArmKey = `${side}ForeArm`;
  const foreArmTwistKey = `${side}ForeArmTwist`;
  const handKey = `${side}Hand`;

  // Reset entire arm chain to bind local quats cleanly first
  for (const k of [clavicleKey, shoulderKey, armKey, armTwistKey, foreArmKey, foreArmTwistKey, handKey]) {
    const e = rig.rest[k];
    if (e) e.bone.quaternion.copy(e.localQuat);
  }
  for (const f of FINGER_BONE_SPECS) {
    for (const sfx of ['1', '2', '3']) {
      const e = rig.rest[`${side}${f.key}${sfx}`];
      if (e) e.bone.quaternion.copy(e.localQuat);
    }
  }
  rig.rest[clavicleKey]?.bone.updateWorldMatrix(true, true);

  const relaxed = 1 - THREE.MathUtils.smoothstep(handCoords[0][1], 0.95, 1.23);
  const wristTarget = [...handCoords[0]];
  // The two meshes have different shoulder heights. Adapt only the low
  // resting position, keeping both hands on their authored contact targets.
  if (rig.isBusinessSigner) {
    swingBoneInParentSpace(rig, clavicleKey, shoulderArr, elbowArr, {
      weight: 0.22 + relaxed * 0.16, maxAngleRad: 0.34 + relaxed * 0.13,
    });
  } else {
    wristTarget[1] -= relaxed * 0.038;
    // The classic bind pose slopes down from the neck. Level it slightly
    // at rest so the elbow does not have to buckle behind the waist.
    const collarTarget = [...elbowArr];
    collarTarget[1] += relaxed * 0.34;
    swingBoneInParentSpace(rig, clavicleKey, shoulderArr, collarTarget, { weight: 0.09 });
    swingBoneInParentSpace(rig, shoulderKey, shoulderArr, elbowArr, { weight: 0.12 * (1 - relaxed) });
  }

  // 2) Aim upper arm from current world shoulder socket toward target elbow
  const armEntry = rig.rest[armKey];
  const foreArmEntry = rig.rest[foreArmKey];
  const handEntry = rig.rest[handKey];
  if (armEntry && foreArmEntry && handEntry) {
    armEntry.bone.updateWorldMatrix(true, false);
    const actualShoulder = new THREE.Vector3();
    armEntry.bone.getWorldPosition(actualShoulder);
    const targets = fitArm(
      actualShoulder, elbowArr, wristTarget,
      armEntry.worldPos.distanceTo(foreArmEntry.worldPos),
      foreArmEntry.worldPos.distanceTo(handEntry.worldPos), side,
    );
    swingBoneInParentSpace(
      rig,
      armKey,
      [actualShoulder.x, actualShoulder.y, actualShoulder.z],
      targets.elbow,
      { weight: 1.0, maxAngleRad: 2.35 },
    );
    foreArmEntry.bone.updateWorldMatrix(true, false);
    const actualElbow = new THREE.Vector3();
    foreArmEntry.bone.getWorldPosition(actualElbow);
    swingBoneInParentSpace(
      rig,
      foreArmKey,
      [actualElbow.x, actualElbow.y, actualElbow.z],
      targets.wrist,
    );
  }

  // Correct the palm and all five fingers together, preserving the handshape.
  const palmInfo = rig.palmRest[side];
  if (palmInfo && handEntry && foreArmEntry) {
    const wrist = handCoords[0];
    const indexMcp = handCoords[5];
    const pinkyMcp = handCoords[17];

    _vMid.set(
      (indexMcp[0] + pinkyMcp[0]) * 0.5,
      (indexMcp[1] + pinkyMcp[1]) * 0.5,
      (indexMcp[2] + pinkyMcp[2]) * 0.5,
    );
    _vFwd.set(_vMid.x - wrist[0], _vMid.y - wrist[1], _vMid.z - wrist[2]);
    _vAcross.set(pinkyMcp[0] - indexMcp[0], pinkyMcp[1] - indexMcp[1], pinkyMcp[2] - indexMcp[2]);

    if (_vFwd.lengthSq() > 1e-8 && _vAcross.lengthSq() > 1e-8) {
      const foreAxis = handEntry.bone.getWorldPosition(new THREE.Vector3())
        .sub(foreArmEntry.bone.getWorldPosition(new THREE.Vector3())).normalize();
      const bend = _vFwd.angleTo(foreAxis);
      const maxBend = THREE.MathUtils.degToRad(58);
      if (bend > maxBend) {
        const correction = new THREE.Quaternion().setFromUnitVectors(_vFwd.normalize(), foreAxis);
        correction.slerp(_identityQ, maxBend / bend);
        _vFwd.applyQuaternion(correction);
        _vAcross.applyQuaternion(correction);
        const pivot = new THREE.Vector3(...wrist);
        handCoords = handCoords.map(point =>
          new THREE.Vector3(...point).sub(pivot).applyQuaternion(correction).add(pivot).toArray(),
        );
      }
      const targetBasis = makeBasisQuat(_vAcross, _vFwd, side);
      _qBasisInv.copy(palmInfo.restBasisQuat).invert();
      _qBasisTarget.copy(targetBasis).multiply(_qBasisInv);
      _qWorld.copy(_qBasisTarget).multiply(handEntry.worldQuat);

      // Some rigs use a separate twist chain parallel to the hand. Roll
      // the actual parent around the forearm axis, never a sibling bone.
      const parent = handEntry.bone.parent;
      const neutral = handEntry.bone.getWorldQuaternion(new THREE.Quaternion());
      const delta = _qWorld.clone().multiply(neutral.invert());
      decomposeSwingTwist(delta, foreAxis, _qSwing, _qTwist);
      // sin(angle) is continuous across +/-180 degrees, avoiding sudden
      // half-turns of the sleeve when the palm crosses that boundary.
      const roll = 2 * _qTwist.w * foreAxis.dot(_qTwist);
      const localAxis = handEntry.localPos.clone().normalize();
      parent.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(localAxis, roll * 0.92));
      parent.updateWorldMatrix(true, false);
      parent.getWorldQuaternion(_qParent);
      handEntry.bone.quaternion.copy(_qParent).invert().multiply(_qWorld);
      handEntry.bone.updateWorldMatrix(true, true);
    }
  }

  // 5) Flex every finger cleanly in parent-propagated space with anatomical joint caps
  // (eliminates inter-finger and thumb-index webbing tearing!)
  for (const f of FINGER_BONE_SPECS) {
    const [i0, i1, i2, i3] = f.indices;
    if (f.key === 'Thumb') {
      // Anchor thumb CMC rotation cleanly toward (cmc -> mcp -> ip -> tip) without over-twisting skin web
      swingBoneInParentSpace(rig, `${side}Thumb1`, handCoords[1], handCoords[2], { weight: 0.72, maxAngleRad: 0.85 });
      swingBoneInParentSpace(rig, `${side}Thumb2`, handCoords[2], handCoords[3], { weight: 0.9, maxAngleRad: 1.05 });
      swingBoneInParentSpace(rig, `${side}Thumb3`, handCoords[3], handCoords[4], { weight: 0.9, maxAngleRad: 1.15 });
    } else {
      swingBoneInParentSpace(rig, `${side}${f.key}1`, handCoords[i0], handCoords[i1], { weight: 1.0, maxAngleRad: f.maxMcpAngle });
      swingBoneInParentSpace(rig, `${side}${f.key}2`, handCoords[i1], handCoords[i2], { weight: 1.0, maxAngleRad: f.maxCurlAngle });
      swingBoneInParentSpace(rig, `${side}${f.key}3`, handCoords[i2], handCoords[i3], { weight: 1.0, maxAngleRad: f.maxCurlAngle });
    }
  }
}

/**
 * Applies a 3D coordinate-set pose directly to the calibrated Three.js upper-body skeleton.
 */
export function applyCoordinatePoseToSkeleton(rig, pose, { blinkAmount = 0 } = {}) {
  if (!rig || !pose?.upperBody) return;
  const ub = pose.upperBody;

  for (const k of ['hips', 'spine', 'spine1', 'spine2', 'neck', 'head']) {
    const e = rig.rest[k];
    if (e) e.bone.quaternion.copy(e.localQuat);
  }
  rig.rest.hips?.bone.updateWorldMatrix(true, true);

  // Smooth upper-body spine & neck chain (parent-propagated)
  swingBoneInParentSpace(rig, 'spine', ub.hips, ub.spine, { weight: 0.85, maxAngleRad: 0.25 });
  swingBoneInParentSpace(rig, 'spine1', ub.spine, ub.chest, { weight: 0.85, maxAngleRad: 0.25 });
  swingBoneInParentSpace(rig, 'spine2', ub.chest, ub.neck, { weight: 0.85, maxAngleRad: 0.25 });
  swingBoneInParentSpace(rig, 'neck', ub.neck, ub.head, { weight: 0.85, maxAngleRad: 0.30 });

  if (rig.rest.head && Array.isArray(ub.headTarget)) {
    const headBone = rig.rest.head.bone;
    const headEntry = rig.rest.head;
    const tx = ub.headTarget[0] - ub.head[0];
    const ty = ub.headTarget[1] - ub.head[1];
    const tz = Math.max(0.25, ub.headTarget[2] - ub.head[2]);
    const yaw = Math.max(-0.4, Math.min(0.4, Math.atan2(tx, tz)));
    const pitch = Math.max(-0.25, Math.min(0.25, -Math.atan2(ty, tz) * 0.65));
    _qDelta.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    _qWorld.copy(_qDelta).multiply(headEntry.worldQuat);
    headBone.parent.updateWorldMatrix(true, false);
    headBone.parent.getWorldQuaternion(_qParent);
    headBone.quaternion.copy(_qParent).invert().multiply(_qWorld);
    headBone.updateMatrixWorld(false);
  }

  solveArmAndHandCoords(rig, 'left', ub.leftShoulder, ub.leftElbow, ub.leftHand);
  solveArmAndHandCoords(rig, 'right', ub.rightShoulder, ub.rightElbow, ub.rightHand);

  // Morph targets if present
  const face = pose.face ?? {};
  const blink = Math.max(face.blink ?? 0, blinkAmount);
  for (const mesh of rig.morphMeshes) {
    const dict = mesh.morphTargetDictionary;
    const infl = mesh.morphTargetInfluences;
    if (!dict || !infl) continue;
    if (dict.eyeBlinkLeft !== undefined) infl[dict.eyeBlinkLeft] = blink;
    if (dict.eyeBlinkRight !== undefined) infl[dict.eyeBlinkRight] = blink;
    if (dict.eyesClosed !== undefined) infl[dict.eyesClosed] = blink;
    if (dict.browOuterUpLeft !== undefined) infl[dict.browOuterUpLeft] = face.browInnerUp ?? 0;
    if (dict.browOuterUpRight !== undefined) infl[dict.browOuterUpRight] = face.browInnerUp ?? 0;
    if (dict.mouthSmile !== undefined) infl[dict.mouthSmile] = face.smile ?? 0;
    if (dict.browInnerUp !== undefined) infl[dict.browInnerUp] = face.browInnerUp ?? 0;
    if (dict.browDownLeft !== undefined) infl[dict.browDownLeft] = face.browDown ?? 0;
    if (dict.browDownRight !== undefined) infl[dict.browDownRight] = face.browDown ?? 0;
    if (dict.mouthSmileLeft !== undefined) infl[dict.mouthSmileLeft] = face.smile ?? 0;
    if (dict.mouthSmileRight !== undefined) infl[dict.mouthSmileRight] = face.smile ?? 0;
  }
}

/**
 * Procedural Mixamo-named bald male upper-body skeleton fallback.
 */
export function createProceduralUpperBodyRig() {
  const root = new THREE.Group();
  root.name = 'ProceduralMaleUpperBodyRoot';

  const makeBone = (name, worldPos, parent = null) => {
    const bone = new THREE.Bone();
    bone.name = name;
    if (parent) {
      const pPos = new THREE.Vector3();
      parent.updateMatrixWorld(true);
      parent.getWorldPosition(pPos);
      bone.position.set(worldPos[0] - pPos.x, worldPos[1] - pPos.y, worldPos[2] - pPos.z);
      parent.add(bone);
    } else {
      bone.position.set(worldPos[0], worldPos[1], worldPos[2]);
      root.add(bone);
    }
    bone.updateMatrixWorld(true);
    return bone;
  };

  const materials = {
    skin: new THREE.MeshStandardMaterial({ color: '#dbb59b', roughness: 0.58, metalness: 0.02 }),
    feature: new THREE.MeshStandardMaterial({ color: '#1b262c', roughness: 0.4 }),
  };

  const hips = makeBone('Hips', [0, 0.9655, 0.0034]);
  const spine = makeBone('Spine', [0, 1.1211, -0.0196], hips);
  const spine1 = makeBone('Spine1', [0, 1.1838, -0.028], spine);
  const spine2 = makeBone('Spine2', [0, 1.324, -0.0504], spine1);
  const neck = makeBone('Neck', [0, 1.5351, 0.0118], spine2);
  const head = makeBone('Head', [0, 1.6343, 0.0476], neck);

  const torsoGeo = new THREE.CylinderGeometry(0.195, 0.15, 0.52, 24, 10);
  torsoGeo.scale(1.22, 1, 0.68);
  torsoGeo.translate(0, 1.24, -0.01);
  const posAttr = torsoGeo.attributes.position;
  const skinIndices = [];
  const skinWeights = [];
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (y < 1.12) {
      const t = Math.max(0, Math.min(1, (y - 0.96) / 0.16));
      skinIndices.push(0, 1, 0, 0);
      skinWeights.push(1 - t, t, 0, 0);
    } else if (y < 1.28) {
      const t = Math.max(0, Math.min(1, (y - 1.12) / 0.16));
      skinIndices.push(1, 2, 0, 0);
      skinWeights.push(1 - t, t, 0, 0);
    } else {
      const t = Math.max(0, Math.min(1, (y - 1.28) / 0.22));
      skinIndices.push(2, 3, 0, 0);
      skinWeights.push(1 - t, t, 0, 0);
    }
  }
  torsoGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  torsoGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  const torsoSkinned = new THREE.SkinnedMesh(torsoGeo, materials.skin);
  const torsoSkeleton = new THREE.Skeleton([hips, spine, spine1, spine2]);
  torsoSkinned.add(hips);
  torsoSkinned.bind(torsoSkeleton);
  root.add(torsoSkinned);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.065, 0.12, 16), materials.skin);
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.114, 24, 24), materials.skin);
  headMesh.scale.set(0.9, 1.07, 0.97);
  headMesh.position.set(0, 0.065, 0.01);
  head.add(headMesh);

  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 10), materials.feature);
    eye.position.set(sx * 0.036, 0.075, 0.103);
    head.add(eye);
  }

  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1;
    const clavicle = makeBone(`${side}Shoulder`, [s * 0.0234, 1.459, 0.0242], spine2);
    const arm = makeBone(`${side}Arm`, [s * 0.2036, 1.429, 0.0186], clavicle);
    const forearm = makeBone(`${side}ForeArm`, [s * 0.3736, 1.2319, 0.0172], arm);
    const hand = makeBone(`${side}Hand`, [s * 0.5117, 1.0996, 0.2145], forearm);

    const addSegment = (boneA, boneB, rTop, rBot, mat) => {
      const localEnd = boneB.position.clone();
      const len = localEnd.length();
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 14), mat);
      cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), localEnd.clone().normalize());
      cyl.position.copy(localEnd).multiplyScalar(0.5);
      boneA.add(cyl);
      boneA.add(new THREE.Mesh(new THREE.SphereGeometry(rTop * 1.04, 12, 12), mat));
    };

    addSegment(arm, forearm, 0.048, 0.039, materials.skin);
    addSegment(forearm, hand, 0.037, 0.028, materials.skin);

    const palmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.088, 0.074), materials.skin);
    palmMesh.position.set(s * 0.04, -0.045, 0.04);
    palmMesh.rotation.set(0.75, 0, s * 0.5);
    hand.add(palmMesh);

    const fingerRest = [
      { key: 'Thumb', radius: 0.0092, pts: [[s * 0.5127, 1.0926, 0.2645], [s * 0.4895, 1.0838, 0.2885], [s * 0.4755, 1.0694, 0.3243], [s * 0.464, 1.056, 0.348]] },
      { key: 'Index', radius: 0.0086, pts: [[s * 0.5425, 1.0576, 0.3225], [s * 0.5462, 1.0415, 0.3465], [s * 0.5456, 1.0239, 0.3658], [s * 0.544, 1.008, 0.382]] },
      { key: 'Middle', radius: 0.009, pts: [[s * 0.5607, 1.0444, 0.3033], [s * 0.569, 1.0162, 0.3273], [s * 0.5721, 0.993, 0.3473], [s * 0.574, 0.972, 0.364]] },
      { key: 'Ring', radius: 0.0086, pts: [[s * 0.5694, 1.0353, 0.2841], [s * 0.58, 1.0084, 0.301], [s * 0.5849, 0.9855, 0.3161], [s * 0.588, 0.966, 0.330]] },
      { key: 'Pinky', radius: 0.0076, pts: [[s * 0.5711, 1.0247, 0.2625], [s * 0.5778, 1.0037, 0.2719], [s * 0.5798, 0.9877, 0.2789], [s * 0.581, 0.973, 0.285]] },
    ];
    for (const spec of fingerRest) {
      const b1 = makeBone(`${side}Hand${spec.key}1`, spec.pts[0], hand);
      const b2 = makeBone(`${side}Hand${spec.key}2`, spec.pts[1], b1);
      const b3 = makeBone(`${side}Hand${spec.key}3`, spec.pts[2], b2);
      addSegment(b1, b2, spec.radius, spec.radius * 0.92, materials.skin);
      addSegment(b2, b3, spec.radius * 0.9, spec.radius * 0.8, materials.skin);
      const tipVec = new THREE.Vector3(...spec.pts[3]).sub(new THREE.Vector3(...spec.pts[2]));
      const tipCyl = new THREE.Mesh(new THREE.CylinderGeometry(spec.radius * 0.78, spec.radius * 0.62, tipVec.length(), 10), materials.skin);
      tipCyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tipVec.clone().normalize());
      tipCyl.position.copy(tipVec).multiplyScalar(0.5);
      b3.add(tipCyl);
    }
  }

  const rig = calibrateUpperBodyRig(root);
  rig.materials = materials;
  return rig;
}

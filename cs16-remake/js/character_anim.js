// BattleBit Remastered × CS2 Rigid-Body Tactical Soldier & Analytical Animation Controller
// - 100% Pure Metric Rigid-Body THREE.Group Hierarchy (ZERO SkinnedMesh, ZERO AnimationMixer, ZERO GLB assets!)
// - Merged Multi-Tone Vertex-Colored BattleBit Blocky-Tactical Parts (~13 draw calls/soldier, 1 shared matte material!)
// - Exact Analytical Foot-Grounded Bipedal Gait (Idle/Walk/Run/Backpedal/Strafe/Turn-in-Place/Crouch/Jump/Land/Stop-Settle)
// - 3P Cheek-Weld ADS Stance (driven by actor.adsBlend) + Exact 2-Bone Analytical Arm IK + Grounded Multi-Joint Death Collapse
// - 7 Tight Anatomical Bone-Tracked Hitboxes (zero chest->head overlap, live even when 1P visuals are hidden)
import * as THREE from '../vendor/three.module.min.js';
import { TEAMS } from './constants.js';
import { createSculptedWeapon, disposeWeaponGeometries } from './weapon_meshes.js';

// Reusable scratch math objects (ZERO per-frame heap allocations!)
const _mTmp = new THREE.Matrix4();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qRoot = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _dqWorld = new THREE.Quaternion();
const _axisLocal = new THREE.Vector3();

// IK scratch vectors
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vAT = new THREE.Vector3();
const _vDirAT = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vDes = new THREE.Vector3();
const _vTargetR = new THREE.Vector3();
const _vTargetL = new THREE.Vector3();

const CHAR_RIGHT = new THREE.Vector3(1, 0, 0);
const CHAR_UP    = new THREE.Vector3(0, 1, 0);
const CHAR_FWD   = new THREE.Vector3(0, 0, -1);

const POLE_R_HIP  = new THREE.Vector3(0.75, -0.58, 0.35);
const POLE_L_HIP  = new THREE.Vector3(-0.70, -0.62, 0.32);
const POLE_R_ADS  = new THREE.Vector3(0.45, -0.78, 0.36);
const POLE_L_ADS  = new THREE.Vector3(-0.36, -0.84, 0.28);
const _poleTmp    = new THREE.Vector3();

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// =========================================================================
// BattleBit Remastered Class Palettes (4 Iconic CT + 4 Iconic T Silhouettes)
// =========================================================================
const TEAM_PALETTES = {
  CT: [
    {
      name: 'SEAL',
      uniform: 0x3b4d48, pants: 0x32403c, vest: 0x26312d, pouch: 0x3c4a42,
      helmet: 0x2b3934, visor: 0x1a3852, skin: 0x202428, trim: 0x4b5c52,
      boot: 0x1b1d20, glove: 0x1e2124, headgear: 'helmet_nvg'
    },
    {
      name: 'GSG9',
      uniform: 0x2e4562, pants: 0x26364c, vest: 0x1e2736, pouch: 0x313e52,
      helmet: 0x25374e, visor: 0x214a70, skin: 0x22262c, trim: 0x526b88,
      boot: 0x1a1c20, glove: 0x1d2026, headgear: 'helmet_visor'
    },
    {
      name: 'SAS',
      uniform: 0x283648, pants: 0x212c3b, vest: 0x1c222c, pouch: 0x2e3947,
      helmet: 0x1b2028, visor: 0x224966, skin: 0x1c2026, trim: 0x415268,
      boot: 0x181a1e, glove: 0x1b1d22, headgear: 'gasmask'
    },
    {
      name: 'GIGN',
      uniform: 0x2b4e7d, pants: 0x244068, vest: 0x1d2d45, pouch: 0x334d6e,
      helmet: 0x24446e, visor: 0x2d6896, skin: 0x21262e, trim: 0x5d82b0,
      boot: 0x181b20, glove: 0x1d222a, headgear: 'helmet_visor'
    }
  ],
  T: [
    {
      name: 'PHOENIX',
      uniform: 0x5f5542, pants: 0x453e32, vest: 0x342f26, pouch: 0x6b5c44,
      helmet: 0x22201d, visor: 0x1a1918, skin: 0xd0a27a, trim: 0x876f4c,
      boot: 0x24201c, glove: 0x28231e, headgear: 'balaclava'
    },
    {
      name: 'LEET',
      uniform: 0x7e6d50, pants: 0x544b3b, vest: 0x3e3528, pouch: 0x766244,
      helmet: 0x4a3d2b, visor: 0x181716, skin: 0xd6a67d, trim: 0x9c845d,
      boot: 0x27211b, glove: 0x2a241d, headgear: 'shades'
    },
    {
      name: 'ARCTIC',
      uniform: 0xd4dce2, pants: 0xbec9d2, vest: 0x566068, pouch: 0x7c8790,
      helmet: 0xdde4ea, visor: 0x20262c, skin: 0x2a2f35, trim: 0x8fa0ad,
      boot: 0x2b3036, glove: 0x2a2f35, headgear: 'arctic_hood'
    },
    {
      name: 'GUERILLA',
      uniform: 0x6a5c44, pants: 0x4a4234, vest: 0x3c3428, pouch: 0x786548,
      helmet: 0xb82424, visor: 0x221d1a, skin: 0xcf9b72, trim: 0x96322c,
      boot: 0x25201b, glove: 0x29231d, headgear: 'headband'
    }
  ]
};

// =========================================================================
// Shared Module-Level Geometry Builder & Cache (ZERO duplicate GPU buffers!)
// =========================================================================
let _SHARED_SOLDIER_MAT = null;
let _SHARED_HITBOX_MAT = null;
let _SHARED_FLASH_GEO = null;
let _SHARED_FLASH_MAT = null;
let _SHARED_HITBOX_GEOS = null;
const _CLASS_GEO_CACHE = new Map();

function getSharedSoldierMat() {
  if (!_SHARED_SOLDIER_MAT) {
    _SHARED_SOLDIER_MAT = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.08,
      envMapIntensity: 0.36
    });
  }
  return _SHARED_SOLDIER_MAT;
}

function getSharedHitboxResources() {
  if (!_SHARED_HITBOX_MAT) {
    _SHARED_HITBOX_MAT = new THREE.MeshBasicMaterial({ visible: false });
    _SHARED_HITBOX_GEOS = {
      head:   new THREE.BoxGeometry(0.24, 0.25, 0.24),
      chest2: new THREE.BoxGeometry(0.36, 0.25, 0.23),
      chest1: new THREE.BoxGeometry(0.34, 0.26, 0.22),
      thigh:  new THREE.BoxGeometry(0.19, 0.43, 0.20),
      shin:   new THREE.BoxGeometry(0.17, 0.42, 0.19)
    };
  }
  return { mat: _SHARED_HITBOX_MAT, geos: _SHARED_HITBOX_GEOS };
}

function getSharedFlashResources() {
  if (!_SHARED_FLASH_GEO) {
    _SHARED_FLASH_GEO = new THREE.SphereGeometry(0.105, 8, 8);
    _SHARED_FLASH_MAT = new THREE.MeshBasicMaterial({ color: 0xffd86b, transparent: true, opacity: 0.92 });
  }
  return { geo: _SHARED_FLASH_GEO, mat: _SHARED_FLASH_MAT };
}

// Merge an array of blocky tactical box specs into ONE crisp indexed vertex-colored BufferGeometry
function buildMergedBlockyGeo(boxes) {
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const mat4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();
  let vertOffset = 0;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const tmp = new THREE.BoxGeometry(b.w, b.h, b.d);
    if (b.rx || b.ry || b.rz || b.x || b.y || b.z) {
      euler.set(b.rx || 0, b.ry || 0, b.rz || 0, 'XYZ');
      q.setFromEuler(euler);
      pos.set(b.x || 0, b.y || 0, b.z || 0);
      mat4.compose(pos, q, scl);
      tmp.applyMatrix4(mat4);
    }
    const pAttr = tmp.attributes.position;
    const nAttr = tmp.attributes.normal;
    col.setHex(b.color !== undefined ? b.color : 0xffffff);
    for (let v = 0; v < pAttr.count; v++) {
      positions.push(pAttr.getX(v), pAttr.getY(v), pAttr.getZ(v));
      normals.push(nAttr.getX(v), nAttr.getY(v), nAttr.getZ(v));
      colors.push(col.r, col.g, col.b);
    }
    const idx = tmp.index;
    for (let k = 0; k < idx.count; k++) {
      indices.push(idx.getX(k) + vertOffset);
    }
    vertOffset += pAttr.count;
    tmp.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  out.setIndex(indices);
  out.computeBoundingSphere();
  return out;
}

function getClassGeometries(team, classIndex) {
  const isCT = team === TEAMS.CT;
  const pool = isCT ? TEAM_PALETTES.CT : TEAM_PALETTES.T;
  const idx = classIndex % pool.length;
  const key = `${isCT ? 'CT' : 'T'}_${idx}`;
  if (_CLASS_GEO_CACHE.has(key)) return _CLASS_GEO_CACHE.get(key);

  const p = pool[idx];

  // 1. Pelvis / Belt / Holster (centered around Hips)
  const hipsGeo = buildMergedBlockyGeo([
    { w: 0.31, h: 0.14, d: 0.20, y: 0.01, color: p.pants },
    { w: 0.33, h: 0.048, d: 0.22, y: 0.065, color: p.boot },
    { w: 0.065, h: 0.052, d: 0.03, y: 0.065, z: -0.105, color: 0x585c60 }, // Belt buckle
    { w: 0.055, h: 0.11, d: 0.085, x: 0.165, y: 0.015, z: -0.01, color: p.vest } // Side utility pouch
  ]);

  // 1b. Lower Abdomen / Waist Bridge (mounted on Spine at y=0.98m -> bridges y=0.93m..1.19m seamlessly into Hips & Spine2!)
  const waistGeo = buildMergedBlockyGeo([
    { w: 0.318, h: 0.26, d: 0.202, y: 0.08, color: p.uniform },
    { w: 0.326, h: 0.15, d: 0.214, y: 0.11, color: p.vest }
  ]);

  // 2. Upper Torso + Plate Carrier / Chest Rig + Mag Pouches + Back Pack (mounted on Spine2)
  const torsoBoxes = [
    { w: 0.34, h: 0.40, d: 0.21, y: 0.00, color: p.uniform },                // Core blocky jacket
    { w: 0.38, h: 0.13, d: 0.205, y: 0.125, color: p.uniform },              // Upper shoulder yoke (eliminates shoulder seams!)
    { w: 0.16, h: 0.065, d: 0.15, y: 0.205, color: p.vest },                 // Tactical collar
    { w: 0.355, h: 0.30, d: 0.245, y: 0.010, color: p.vest },                // Ballistic plate carrier / rig
    { w: 0.068, h: 0.11, d: 0.045, x: -0.095, y: -0.045, z: -0.135, color: p.pouch },
    { w: 0.068, h: 0.11, d: 0.045, x: 0.0,    y: -0.045, z: -0.135, color: p.pouch },
    { w: 0.068, h: 0.11, d: 0.045, x: 0.095,  y: -0.045, z: -0.135, color: p.pouch },
    { w: 0.12, h: 0.055, d: 0.035, x: -0.06, y: 0.085, z: -0.13, color: p.trim } // Chest ID/patch
  ];
  if (isCT) {
    // CT Heavy tactical back pack + shoulder armor pads + radio antenna
    torsoBoxes.push(
      { w: 0.23, h: 0.25, d: 0.095, x: 0, y: 0.02, z: 0.155, color: p.pouch },
      { w: 0.075, h: 0.085, d: 0.19, x: -0.185, y: 0.13, z: 0, color: p.vest },
      { w: 0.075, h: 0.085, d: 0.19, x: 0.185,  y: 0.13, z: 0, color: p.vest },
      { w: 0.018, h: 0.15, d: 0.018, x: -0.10, y: 0.20, z: 0.16, color: 0x1a1d20 }
    );
  } else {
    // T Lean chest harness straps + compact utility satchel on back
    torsoBoxes.push(
      { w: 0.055, h: 0.26, d: 0.255, x: -0.11, y: 0.05, z: 0, color: p.trim },
      { w: 0.055, h: 0.26, d: 0.255, x: 0.11,  y: 0.05, z: 0, color: p.trim },
      { w: 0.19, h: 0.16, d: 0.075, x: 0, y: -0.02, z: 0.135, color: p.pouch }
    );
  }
  const torsoGeo = buildMergedBlockyGeo(torsoBoxes);

  // 3. Iconic BattleBit Blocky Head + Distinct Class Headgear (mounted on Head, spans y = -0.05..0.24 -> zero neck gap!)
  const headBoxes = [
    { w: 0.118, h: 0.095, d: 0.118, y: -0.005, color: isCT ? p.skin : 0xc69670 }, // Deep-seated neck column
    { w: 0.205, h: 0.215, d: 0.205, y: 0.125, color: p.skin }                     // Core blocky BattleBit head
  ];
  if (p.headgear === 'helmet_nvg') {
    headBoxes.push(
      { w: 0.235, h: 0.125, d: 0.242, y: 0.195, z: 0.008, color: p.helmet }, // FAST ballistic helmet shell
      { w: 0.22, h: 0.045, d: 0.055, y: 0.158, z: -0.112, color: p.visor },  // Tactical ballistic goggles
      { w: 0.075, h: 0.048, d: 0.048, y: 0.218, z: -0.125, color: 0x181b1e },// NVG mount shroud
      { w: 0.036, h: 0.075, d: 0.085, x: -0.118, y: 0.145, z: 0.01, color: 0x26292d }, // Comms headset L
      { w: 0.036, h: 0.075, d: 0.085, x: 0.118,  y: 0.145, z: 0.01, color: 0x26292d }  // Comms headset R
    );
  } else if (p.headgear === 'helmet_visor') {
    headBoxes.push(
      { w: 0.242, h: 0.135, d: 0.248, y: 0.195, z: 0.008, color: p.helmet }, // Heavy PASGT / GIGN dome
      { w: 0.215, h: 0.078, d: 0.042, y: 0.148, z: -0.115, color: p.visor }, // Tinted riot visor
      { w: 0.232, h: 0.024, d: 0.035, y: 0.190, z: -0.120, color: 0x1a1e24 } // Visor hinge bar
    );
  } else if (p.headgear === 'gasmask') {
    headBoxes.push(
      { w: 0.228, h: 0.115, d: 0.232, y: 0.195, z: 0.006, color: p.helmet }, // Hooded SAS cap
      { w: 0.068, h: 0.058, d: 0.035, x: -0.052, y: 0.148, z: -0.108, color: p.visor }, // Dual gasmask lens L
      { w: 0.068, h: 0.058, d: 0.035, x: 0.052,  y: 0.148, z: -0.108, color: p.visor }, // Dual gasmask lens R
      { w: 0.068, h: 0.064, d: 0.065, x: 0, y: 0.085, z: -0.125, color: 0x16191e },     // Respirator snout
      { w: 0.058, h: 0.058, d: 0.052, x: 0.065, y: 0.078, z: -0.112, color: 0x262c34 }  // Side filter canister
    );
  } else if (p.headgear === 'balaclava') {
    headBoxes.push(
      { w: 0.215, h: 0.222, d: 0.215, y: 0.128, color: 0x22201d },            // Full dark ski mask
      { w: 0.145, h: 0.048, d: 0.018, y: 0.148, z: -0.105, color: p.skin },   // Eye slit skin
      { w: 0.036, h: 0.022, d: 0.020, x: -0.042, y: 0.148, z: -0.109, color: 0x1a1816 },
      { w: 0.036, h: 0.022, d: 0.020, x: 0.042,  y: 0.148, z: -0.109, color: 0x1a1816 },
      { w: 0.222, h: 0.045, d: 0.222, y: 0.218, color: 0x3b352c }             // Beanie rim
    );
  } else if (p.headgear === 'shades') {
    headBoxes.push(
      { w: 0.218, h: 0.075, d: 0.220, y: 0.212, color: 0x2b241d },            // Short dark hair / cap
      { w: 0.185, h: 0.044, d: 0.032, y: 0.150, z: -0.106, color: 0x151414 }, // Iconic Leet tactical shades
      { w: 0.212, h: 0.062, d: 0.214, y: 0.065, color: 0x5c4b36 }             // Desert neck scarf
    );
  } else if (p.headgear === 'arctic_hood') {
    headBoxes.push(
      { w: 0.222, h: 0.225, d: 0.222, y: 0.128, color: p.helmet },            // White snow balaclava
      { w: 0.175, h: 0.052, d: 0.036, y: 0.152, z: -0.112, color: 0x1e262e }, // Snow goggles
      { w: 0.228, h: 0.032, d: 0.228, y: 0.152, color: 0x2a3138 }             // Goggle strap
    );
  } else {
    // GUERILLA iconic red headband + scarf
    headBoxes.push(
      { w: 0.216, h: 0.072, d: 0.218, y: 0.214, color: 0x2a231c },            // Hair
      { w: 0.226, h: 0.046, d: 0.226, y: 0.188, color: 0xc22626 },            // Bright red headband
      { w: 0.045, h: 0.095, d: 0.022, x: 0.075, y: 0.145, z: 0.115, color: 0xa81f1f }, // Headband tail
      { w: 0.038, h: 0.022, d: 0.018, x: -0.044, y: 0.146, z: -0.104, color: 0x1e1814 },
      { w: 0.038, h: 0.022, d: 0.018, x: 0.044,  y: 0.146, z: -0.104, color: 0x1e1814 },
      { w: 0.212, h: 0.052, d: 0.212, y: 0.058, color: 0x3b3328 }             // Chin beard / scarf
    );
  }
  const headGeo = buildMergedBlockyGeo(headBoxes);

  // 4. Thighs (Left & Right, pivot at top y = 0, extends to y = -0.42)
  const thighLGeo = buildMergedBlockyGeo([
    { w: 0.142, h: 0.42, d: 0.152, y: -0.21, color: p.pants },
    { w: 0.032, h: 0.14, d: 0.11, x: -0.078, y: -0.19, color: p.pouch }       // Cargo pocket
  ]);
  const thighRGeo = buildMergedBlockyGeo([
    { w: 0.142, h: 0.42, d: 0.152, y: -0.21, color: p.pants },
    { w: 0.036, h: 0.15, d: 0.11, x: 0.078, y: -0.19, color: p.vest }         // Drop-leg holster
  ]);

  // 5. Shins + Tactical Knee Pads (pivot at knee y = 0, slight +2.5cm knee cap overlap, extends to ankle y = -0.38)
  const shinGeo = buildMergedBlockyGeo([
    { w: 0.128, h: 0.405, d: 0.136, y: -0.178, color: p.pants },
    { w: 0.136, h: 0.095, d: 0.042, y: -0.055, z: -0.068, color: p.boot }     // Tactical knee pad
  ]);

  // 6. Chunky BattleBit Combat Boot (pivot at ankle y = 0, sole flush at y = -0.08 -> world y = 0.00m!)
  const bootGeo = buildMergedBlockyGeo([
    { w: 0.132, h: 0.08, d: 0.225, y: -0.04, z: -0.038, color: p.boot },
    { w: 0.136, h: 0.022, d: 0.232, y: -0.069, z: -0.038, color: 0x111316 }   // Tread sole
  ]);

  // 7. Upper Arm Sleeve + Shoulder Cap + Patch (pivot at shoulder y = 0, +3cm top overlap -> zero shoulder gap!)
  const upperArmGeo = buildMergedBlockyGeo([
    { w: 0.124, h: 0.31, d: 0.126, y: -0.125, color: p.uniform },
    { w: 0.130, h: 0.075, d: 0.132, y: -0.055, color: p.trim }                // Shoulder patch/band
  ]);

  // 8. Forearm Sleeve + Tactical Cuff + Fingerless Glove (pivot at elbow y = 0, +2.5cm elbow overlap, extends to y = -0.27)
  const foreArmGeo = buildMergedBlockyGeo([
    { w: 0.106, h: 0.200, d: 0.108, y: -0.076, color: p.uniform },            // Forearm sleeve
    { w: 0.112, h: 0.036, d: 0.114, y: -0.185, color: p.boot },               // Wrist strap
    { w: 0.098, h: 0.085, d: 0.104, y: -0.240, color: p.glove }               // Blocky tactical glove/hand
  ]);

  const pack = { hipsGeo, waistGeo, torsoGeo, headGeo, thighLGeo, thighRGeo, shinGeo, bootGeo, upperArmGeo, foreArmGeo };
  _CLASS_GEO_CACHE.set(key, pack);
  return pack;
}

// =========================================================================
// CharacterAnimController: Metric Rigid-Body BattleBit Soldier + Full IK
// =========================================================================
export class CharacterAnimController {
  constructor(actor, assets = null) {
    this.actor = actor;
    this.assets = assets;
    this.root = new THREE.Group();
    this.hitboxes = [];
    this.visualMeshes = [];
    this.bones = {};
    this.modelRoot = null;
    this.gunMount = null;
    this.flash = null;
    this.c4Back = null;
    this.heldWeaponMesh = null;
    this._builtWeaponId = null;
    this._visualsVisible = !actor.isPlayer;

    // Locomotion & stance state
    this.gaitPhase = Math.random() * Math.PI * 2;
    this.gaitAmp = 0.0;
    this.strideSign = 1.0;
    this.mvFwdSign = 1;
    this.smoothVelX = 0.0;
    this.smoothVelZ = 0.0;
    this.strafeYaw = 0.0;
    this.lowerBodyYaw = 0.0;
    this.hipLagYaw = 0.0;
    this.turnStepActive = false;
    this.turnStepW = 0.0;
    this._yawInit = false;
    this.smoothYawVel = 0.0;
    this.prevYaw = 0.0;
    this.smoothPitch = 0.0;
    this.prevHSpeed = 0.0;
    this.stopSettlePos = 0.0;
    this.stopSettleVel = 0.0;
    this.stopLean = 0.0;

    this.crouchW = 0.0;
    this.airW = 0.0;
    this.prevOnGround = true;
    this.prevVelY = 0.0;
    this.landPos = 0.0;
    this.landVel = 0.0;
    this.workW = 0.0;
    this.reloadW = 0.0;
    this.reloadVisualProg = 0.0;
    this.equipPhase = 1.0;
    this.equipDuration = 0.42;
    this.adsW = 0.0;
    this.fireRecoil = 0.0;
    this.fireRecoilVel = 0.0;
    this.throwW = 0.0;
    this.throwPhase = 0.0;
    this.cookW = 0.0;
    this.cookMode = 'far';
    this.flinchW = 0.0;
    this.flinchHead = false;
    this.flinchSign = 1.0;
    this.deathW = 0.0;
    this.deathFallSign = -1;
    this.deathRollSign = 1;
    this.breathPhase = Math.random() * Math.PI * 2;
    this.pistolStanceW = 0.0;
    this.meleeStanceW = 0.0;

    // Metric Spine2-local smooth IK targets (zero per-frame allocations)
    this.ikHandR = new THREE.Vector3(0.12, 0.04, -0.15);
    this.ikHandL = new THREE.Vector3(0.08, 0.07, -0.37);
    this.ikInitialized = false;

    this._buildBattleBitSoldier();
  }

  _addPartMesh(parent, geo, mat, castShadow = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    this.visualMeshes.push(m);
    return m;
  }

  _buildBattleBitSoldier() {
    const geos = getClassGeometries(this.actor.team, this.actor.classIndex);
    const mat = getSharedSoldierMat();

    this.modelRoot = new THREE.Group();
    this.root.add(this.modelRoot);

    const makeBone = (name, parent, x, y, z) => {
      const g = new THREE.Group();
      g.name = name;
      g.position.set(x, y, z);
      parent.add(g);
      this.bones[name] = g;
      return g;
    };

    // Metric skeleton: feet soles flush at y = 0.00m, eyes ~1.63m, crown 1.76m
    const hips   = makeBone('Hips',   this.modelRoot, 0, 0.90, 0);
    const spine  = makeBone('Spine',  hips,   0, 0.08, 0);
    const spine1 = makeBone('Spine1', spine,  0, 0.14, 0);
    const spine2 = makeBone('Spine2', spine1, 0, 0.16, 0);
    const neck   = makeBone('Neck',   spine2, 0, 0.21, 0);
    const head   = makeBone('Head',   neck,   0, 0.04, 0);

    const lUpLeg = makeBone('LeftUpLeg',  hips,   -0.105, -0.02, 0);
    const lLeg   = makeBone('LeftLeg',    lUpLeg,  0,     -0.42, 0);
    const lFoot  = makeBone('LeftFoot',   lLeg,    0,     -0.38, 0);

    const rUpLeg = makeBone('RightUpLeg', hips,    0.105, -0.02, 0);
    const rLeg   = makeBone('RightLeg',   rUpLeg,  0,     -0.42, 0);
    const rFoot  = makeBone('RightFoot',  rLeg,    0,     -0.38, 0);

    const lShld  = makeBone('LeftShoulder',  spine2, -0.175,  0.14, 0);
    const lArm   = makeBone('LeftArm',       lShld,  -0.055, -0.01, 0);
    const lFArm  = makeBone('LeftForeArm',   lArm,    0,     -0.28, 0);
    makeBone('LeftHand', lFArm, 0, -0.27, 0);

    const rShld  = makeBone('RightShoulder', spine2,  0.175,  0.14, 0);
    const rArm   = makeBone('RightArm',      rShld,   0.055, -0.01, 0);
    const rFArm  = makeBone('RightForeArm',  rArm,    0,     -0.28, 0);
    makeBone('RightHand', rFArm, 0, -0.27, 0);

    // Attach 14 crisp merged BattleBit rigid-body parts (0 SkinnedMesh, 1 shared matte material, seamless waist/neck/shoulder bridges!)
    this._addPartMesh(hips,   geos.hipsGeo,     mat, true);
    this._addPartMesh(spine,  geos.waistGeo,    mat, true);
    this._addPartMesh(spine2, geos.torsoGeo,    mat, true);
    this._addPartMesh(head,   geos.headGeo,     mat, true);
    this._addPartMesh(lUpLeg, geos.thighLGeo,   mat, true);
    this._addPartMesh(rUpLeg, geos.thighRGeo,   mat, true);
    this._addPartMesh(lLeg,   geos.shinGeo,     mat, true);
    this._addPartMesh(rLeg,   geos.shinGeo,     mat, true);
    this._addPartMesh(lFoot,  geos.bootGeo,     mat, false);
    this._addPartMesh(rFoot,  geos.bootGeo,     mat, false);
    this._addPartMesh(lArm,   geos.upperArmGeo, mat, true);
    this._addPartMesh(rArm,   geos.upperArmGeo, mat, true);
    this._addPartMesh(lFArm,  geos.foreArmGeo,  mat, false);
    this._addPartMesh(rFArm,  geos.foreArmGeo,  mat, false);

    // Back-mounted C4 pack on Spine2 (+Z = character back, clears back utility satchel!)
    const c4Pack = createSculptedWeapon('c4');
    c4Pack.scale.setScalar(1.08);
    c4Pack.position.set(0, 0.02, 0.185);
    c4Pack.rotation.set(Math.PI * 0.5, 0, 0);
    c4Pack.visible = false;
    c4Pack.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    spine2.add(c4Pack);
    this.c4Back = c4Pack;

    this._mountWeaponSocket();
    this._mountBoneHitboxes();
    this.updateWeaponVisual();
    this.setVisualsVisible(!this.actor.isPlayer);
  }

  _mountWeaponSocket() {
    const spine2 = this.bones.Spine2;
    if (!spine2) return;

    this.gunMount = new THREE.Group();
    // Metric Spine2 space: +X = Right, +Y = Up, -Z = Forward (weapons already point -Z!)
    this.gunMount.position.set(0.11, 0.09, -0.24);
    this.gunMount.rotation.set(0, 0, 0);

    const flashRes = getSharedFlashResources();
    const flash = new THREE.Mesh(flashRes.geo, flashRes.mat);
    flash.position.set(0, 0.02, -0.62);
    flash.visible = false;
    this.gunMount.add(flash);
    this.flash = flash;

    spine2.add(this.gunMount);
  }

  _mountBoneHitboxes() {
    const { mat, geos } = getSharedHitboxResources();
    const addHit = (parent, zone, geo, x, y, z) => {
      if (!parent) return;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.userData.entity = this.actor;
      m.userData.hitZone = zone;
      parent.add(m);
      this.hitboxes.push(m);
    };

    // Exact 7 tight anatomical hitboxes! Spine2 chest top = +0.185m (strictly below Neck +0.21m -> chest NEVER steals headshots!)
    addHit(this.bones.Head,       'head',  geos.head,   0,  0.125,  0.00);
    addHit(this.bones.Spine2,     'chest', geos.chest2, 0,  0.045,  0.00);
    addHit(this.bones.Spine,      'chest', geos.chest1, 0,  0.085,  0.00);
    addHit(this.bones.LeftUpLeg,  'legs',  geos.thigh,  0, -0.215,  0.00);
    addHit(this.bones.RightUpLeg, 'legs',  geos.thigh,  0, -0.215,  0.00);
    addHit(this.bones.LeftLeg,    'legs',  geos.shin,   0, -0.205,  0.00);
    addHit(this.bones.RightLeg,   'legs',  geos.shin,   0, -0.205,  0.00);
  }

  // Toggle visual visibility independently from root (so 1P player stays invisible while keeping live animated hitboxes!)
  setVisualsVisible(vis) {
    this._visualsVisible = !!vis;
    for (let i = 0; i < this.visualMeshes.length; i++) {
      this.visualMeshes[i].visible = this._visualsVisible;
    }
    if (this.gunMount) this.gunMount.visible = this._visualsVisible && this.actor.alive;
    if (this.c4Back) {
      this.c4Back.visible = this._visualsVisible && this.actor.alive && !!this.actor.inventory.hasC4 && this.actor.activeSlot !== 5;
    }
  }

  updateWeaponVisual() {
    if (!this.gunMount) return;
    const st = this.actor.getActiveWeaponState();
    const def = this.actor.getActiveWeaponDef();
    if (this.c4Back) {
      const showBack = this._visualsVisible && this.actor.alive && !!this.actor.inventory.hasC4 && this.actor.activeSlot !== 5;
      this.c4Back.visible = showBack;
    }

    if (this._builtWeaponId === def.id) {
      // Keep 3P detachable silencer visibility synced when KeyV toggles M4A1/USP suppressor!
      if (this.heldWeaponMesh?.userData?.silencer) {
        this.heldWeaponMesh.userData.silencer.visible = !!st.silenced;
      }
      return;
    }
    const isWeaponSwitch = this._builtWeaponId !== null;
    if (this.heldWeaponMesh) {
      this.gunMount.remove(this.heldWeaponMesh);
      disposeWeaponGeometries(this.heldWeaponMesh);
      this.heldWeaponMesh = null;
    }

    const wm = createSculptedWeapon(def.id);
    const extraScale = 1.04;
    wm.scale.setScalar(extraScale);
    wm.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    if (wm.userData.silencer) wm.userData.silencer.visible = !!st.silenced;
    this.gunMount.add(wm);
    this.heldWeaponMesh = wm;
    this._builtWeaponId = def.id;

    // Trigger smooth 3P weapon-equip dip/raise draw transition whenever switching slots alive!
    if (isWeaponSwitch && this.actor.alive) {
      this.equipPhase = 0.0;
      this.equipDuration = clamp((def.drawTime || 0.45) * 0.85, 0.30, 0.56);
    }

    if (this.flash && wm.userData.muzzlePos) {
      this.flash.position.copy(wm.userData.muzzlePos).multiplyScalar(extraScale);
    }
  }

  dispose() {
    if (this.heldWeaponMesh) {
      if (this.gunMount) this.gunMount.remove(this.heldWeaponMesh);
      disposeWeaponGeometries(this.heldWeaponMesh);
      this.heldWeaponMesh = null;
    }
    if (this.c4Back) {
      if (this.c4Back.parent) this.c4Back.parent.remove(this.c4Back);
      disposeWeaponGeometries(this.c4Back);
      this.c4Back = null;
    }
    this._builtWeaponId = null;
  }

  triggerFire(strength = 1.0) {
    this.fireRecoilVel = Math.min(18, this.fireRecoilVel + 10.5 * strength);
  }

  triggerThrow() {
    this.throwPhase = 1.0;
  }

  triggerHitFlinch(isHead, hitDir) {
    this.flinchW = 1.0;
    this.flinchHead = !!isHead;
    if (hitDir) {
      const rightX = Math.cos(this.actor.yaw);
      const rightZ = -Math.sin(this.actor.yaw);
      const side = hitDir.x * rightX + hitDir.z * rightZ;
      this.flinchSign = side >= 0 ? 1 : -1;
    }
  }

  _resetBonesNeutral() {
    const b = this.bones;
    for (const k in b) {
      b[k].rotation.set(0, 0, 0);
    }
    if (b.Hips) b.Hips.position.set(0, 0.90, 0);
  }

  resetPose() {
    this.gaitAmp = 0.0;
    this.strideSign = 1.0;
    this.mvFwdSign = 1;
    this.smoothVelX = 0.0;
    this.smoothVelZ = 0.0;
    this.strafeYaw = 0.0;
    this.lowerBodyYaw = this.actor.yaw;
    this.hipLagYaw = 0.0;
    this.turnStepActive = false;
    this.turnStepW = 0.0;
    this._yawInit = true;
    this.smoothYawVel = 0.0;
    this.prevYaw = this.actor.yaw;
    this.smoothPitch = 0.0;
    this.prevHSpeed = 0.0;
    this.stopSettlePos = 0.0;
    this.stopSettleVel = 0.0;
    this.stopLean = 0.0;
    this.crouchW = 0.0;
    this.airW = 0.0;
    this.prevOnGround = true;
    this.prevVelY = 0.0;
    this.landPos = 0.0;
    this.landVel = 0.0;
    this.workW = 0.0;
    this.reloadW = 0.0;
    this.reloadVisualProg = 0.0;
    this.equipPhase = 1.0;
    this.adsW = 0.0;
    this.fireRecoil = 0.0;
    this.fireRecoilVel = 0.0;
    this.throwW = 0.0;
    this.throwPhase = 0.0;
    this.cookW = 0.0;
    this.cookMode = 'far';
    this.flinchW = 0.0;
    this.flinchHead = false;
    this.flinchSign = 1.0;
    this.pistolStanceW = 0.0;
    this.meleeStanceW = 0.0;
    this.deathW = 0.0;
    this.ikInitialized = false;

    this._resetBonesNeutral();
    if (this.modelRoot) {
      this.modelRoot.position.set(0, 0, 0);
      this.modelRoot.rotation.set(0, 0, 0);
    }
    this.root.position.copy(this.actor.pos);
    this.root.rotation.set(0, this.actor.yaw, 0);

    if (this.flash) this.flash.visible = false;
    if (this.gunMount) {
      this.gunMount.visible = this._visualsVisible && this.actor.alive;
      this.gunMount.position.set(0.11, 0.09, -0.24);
      this.gunMount.rotation.set(0, 0, 0);
    }
    this.root.updateMatrixWorld(true);
  }

  _rotateBoneCharFast(bone, axisChar, angleRad) {
    if (!bone || !bone.parent || Math.abs(angleRad) < 0.0005) return;
    _mTmp.extractRotation(bone.parent.matrixWorld);
    _qParent.setFromRotationMatrix(_mTmp);
    _qRel.copy(_qParent).invert().multiply(_qRoot);
    _axisLocal.copy(axisChar).applyQuaternion(_qRel).normalize();
    _dq.setFromAxisAngle(_axisLocal, angleRad);
    bone.quaternion.premultiply(_dq);
    bone.updateMatrix();
    bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  }

  _syncBoneWorld(bone) {
    if (!bone || !bone.parent) return;
    bone.updateMatrix();
    bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  }

  // Exact 2-Bone Analytical Limb IK (Law of Cosines) — ZERO iteration, ZERO allocations!
  _solveTwoBoneIK(upperBone, lowerBone, handBone, targetWorld, poleCharSpace) {
    if (!upperBone || !lowerBone || !handBone || !upperBone.parent) return;

    this._syncBoneWorld(upperBone);
    this._syncBoneWorld(lowerBone);
    this._syncBoneWorld(handBone);

    _vA.setFromMatrixPosition(upperBone.matrixWorld);
    _vB.setFromMatrixPosition(lowerBone.matrixWorld);
    _vC.setFromMatrixPosition(handBone.matrixWorld);

    const L1 = _vA.distanceTo(_vB);
    const L2 = _vB.distanceTo(_vC);
    if (L1 < 0.01 || L2 < 0.01) return;

    _vAT.subVectors(targetWorld, _vA);
    const rawDist = _vAT.length();
    if (rawDist < 0.001) return;
    const minReach = Math.abs(L1 - L2) + 0.025;
    const maxReach = (L1 + L2) * 0.988;
    const d = clamp(rawDist, minReach, maxReach);
    _vDirAT.copy(_vAT).divideScalar(rawDist);

    const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    _vPole.copy(poleCharSpace).applyQuaternion(_qRoot);
    _vBend.copy(_vPole).addScaledVector(_vDirAT, -_vPole.dot(_vDirAT));
    if (_vBend.lengthSq() < 1e-5) _vBend.set(0, -1, 0);
    else _vBend.normalize();

    _vE.copy(_vA).addScaledVector(_vDirAT, L1 * cosAlpha).addScaledVector(_vBend, L1 * sinAlpha);

    // 1. Align Upper Arm (A -> B) to (A -> E)
    _vCur.subVectors(_vB, _vA).normalize();
    _vDes.subVectors(_vE, _vA).normalize();
    _dqWorld.setFromUnitVectors(_vCur, _vDes);
    _mTmp.extractRotation(upperBone.parent.matrixWorld);
    _qParent.setFromRotationMatrix(_mTmp);
    _qParentInv.copy(_qParent).invert();
    _dq.copy(_qParentInv).multiply(_dqWorld).multiply(_qParent);
    upperBone.quaternion.premultiply(_dq);
    this._syncBoneWorld(upperBone);
    this._syncBoneWorld(lowerBone);
    this._syncBoneWorld(handBone);

    // 2. Align Forearm (E -> C') to (E -> T)
    _vB.setFromMatrixPosition(lowerBone.matrixWorld);
    _vC.setFromMatrixPosition(handBone.matrixWorld);
    _vCur.subVectors(_vC, _vB).normalize();
    _vDes.subVectors(targetWorld, _vB).normalize();
    _dqWorld.setFromUnitVectors(_vCur, _vDes);
    _mTmp.extractRotation(lowerBone.parent.matrixWorld);
    _qParent.setFromRotationMatrix(_mTmp);
    _qParentInv.copy(_qParent).invert();
    _dq.copy(_qParentInv).multiply(_dqWorld).multiply(_qParent);
    lowerBone.quaternion.premultiply(_dq);
    this._syncBoneWorld(lowerBone);
    this._syncBoneWorld(handBone);
  }

  _syncAttachedMatrices() {
    if (this.gunMount && this.gunMount.parent) {
      this.gunMount.updateMatrix();
      this.gunMount.matrixWorld.multiplyMatrices(this.gunMount.parent.matrixWorld, this.gunMount.matrix);
    }
    for (let i = 0; i < this.hitboxes.length; i++) {
      const hb = this.hitboxes[i];
      if (hb.parent) {
        hb.updateMatrix();
        hb.matrixWorld.multiplyMatrices(hb.parent.matrixWorld, hb.matrix);
      }
    }
  }

  _applyDeathCollapsePose(w) {
    const ease = 1 - Math.pow(1 - clamp(w, 0, 1), 3);
    const b = this.bones;

    this._resetBonesNeutral();
    // Rest cleanly ON ground (never buried underground, never T-pose starfish!)
    this.modelRoot.position.set(0, 0.13 * ease, 0);
    this.modelRoot.rotation.set(
      this.deathFallSign * (Math.PI * 0.485) * ease,
      0,
      this.deathRollSign * 0.14 * ease
    );

    const forwardFall = this.deathFallSign < 0;
    if (b.Hips) b.Hips.position.y = 0.90 - 0.08 * ease;
    if (b.Spine)  b.Spine.rotation.set((forwardFall ? -0.22 : 0.16) * ease, 0, this.deathRollSign * 0.08 * ease);
    if (b.Spine2) b.Spine2.rotation.set((forwardFall ? -0.18 : 0.14) * ease, 0, this.deathRollSign * 0.10 * ease);
    if (b.Head)   b.Head.rotation.set((forwardFall ? -0.24 : 0.30) * ease, this.deathRollSign * 0.48 * ease, this.deathRollSign * 0.16 * ease);

    // Asymmetric relaxed legs (one slightly bent, one relaxed straight)
    if (b.LeftUpLeg)  b.LeftUpLeg.rotation.set((forwardFall ? 0.34 : 0.24) * ease, 0, -0.12 * ease);
    if (b.LeftLeg)    b.LeftLeg.rotation.set((forwardFall ? -0.62 : -0.44) * ease, 0, 0);
    if (b.LeftFoot)   b.LeftFoot.rotation.set(-0.22 * ease, 0, 0);
    if (b.RightUpLeg) b.RightUpLeg.rotation.set((forwardFall ? 0.16 : 0.08) * ease, 0, 0.16 * ease);
    if (b.RightLeg)   b.RightLeg.rotation.set((forwardFall ? -0.28 : -0.18) * ease, 0, 0);
    if (b.RightFoot)  b.RightFoot.rotation.set(-0.18 * ease, 0, 0);

    // Relaxed fallen arms resting beside torso
    if (b.LeftArm)      b.LeftArm.rotation.set((forwardFall ? 0.55 : -0.22) * ease, 0, -0.58 * ease);
    if (b.LeftForeArm)  b.LeftForeArm.rotation.set(0.52 * ease, 0, 0.18 * ease);
    if (b.RightArm)     b.RightArm.rotation.set((forwardFall ? 0.38 : -0.14) * ease, 0, 0.46 * ease);
    if (b.RightForeArm) b.RightForeArm.rotation.set(0.42 * ease, 0, -0.15 * ease);

    this.root.updateMatrixWorld(true);
    this._syncAttachedMatrices();
  }

  update(dt, visualsHidden = false) {
    const a = this.actor;
    if (!this.modelRoot) return;

    this.root.position.copy(a.pos);
    this.root.rotation.set(0, a.yaw, 0);
    _qRoot.copy(this.root.quaternion);

    // Fast path for 1P player when visuals are hidden: keep bone hitboxes 100% live, grounded & crouch/plant-accurate!
    if (visualsHidden) {
      this.prevYaw = a.yaw;
      this.lowerBodyYaw = a.yaw;
      this._yawInit = true;
      this.smoothVelX = a.vel.x;
      this.smoothVelZ = a.vel.z;
      const wantLow = a.crouching || a.planting || a.defusing;
      this.crouchW = damp(this.crouchW, wantLow ? 1.0 : 0.0, 14, dt);
      this._resetBonesNeutral();
      const b = this.bones;
      // Fold thigh/knee hitboxes properly so crouching 1P leg hitboxes NEVER sink underground!
      const thighA = this.crouchW * 1.12;
      const kneeA = -this.crouchW * 1.84;
      const reach = 0.42 * Math.cos(thighA) + 0.38 * Math.cos(thighA + kneeA);
      if (b.Hips) b.Hips.position.y = clamp(reach + 0.10, 0.48, 0.90);
      if (b.LeftUpLeg)  b.LeftUpLeg.rotation.x = thighA;
      if (b.RightUpLeg) b.RightUpLeg.rotation.x = thighA;
      if (b.LeftLeg)    b.LeftLeg.rotation.x = kneeA;
      if (b.RightLeg)   b.RightLeg.rotation.x = kneeA;
      this.modelRoot.position.set(0, 0, 0);
      this.modelRoot.rotation.set(0, 0, 0);
      this.root.updateMatrixWorld(true);
      this._syncAttachedMatrices();
      return;
    }

    // =====================================================================
    // 1. MULTI-JOINT GROUNDED DEATH COLLAPSE
    // =====================================================================
    if (!a.alive) {
      if (this.deathW === 0) {
        const fwdX = -Math.sin(a.yaw), fwdZ = -Math.cos(a.yaw);
        const rightX = Math.cos(a.yaw), rightZ = -Math.sin(a.yaw);
        const dotFwd = a.deathDir.x * fwdX + a.deathDir.z * fwdZ;
        const dotRight = a.deathDir.x * rightX + a.deathDir.z * rightZ;
        this.deathFallSign = dotFwd >= 0 ? -1 : 1;
        this.deathRollSign = dotRight >= 0 ? 1 : -1;
        this.adsW = 0;
        if (this.gunMount) this.gunMount.visible = false;
        if (this.c4Back) this.c4Back.visible = false;
      }
      this.deathW = Math.min(1.0, this.deathW + dt * 2.9);
      this._applyDeathCollapsePose(this.deathW);
      if (this.flash) this.flash.visible = false;
      return;
    }

    this.deathW = 0;
    if (this.gunMount) this.gunMount.visible = this._visualsVisible;

    // =====================================================================
    // 2. KINEMATICS, TURN-IN-PLACE, SPRINGS & STANCE WEIGHTS
    // =====================================================================
    const rawHSpeed = Math.hypot(a.vel.x, a.vel.z);
    const velLambda = rawHSpeed < 0.25 ? 20.0 : 14.5;
    this.smoothVelX = damp(this.smoothVelX, a.vel.x, velLambda, dt);
    this.smoothVelZ = damp(this.smoothVelZ, a.vel.z, velLambda, dt);
    const hSpeed = Math.hypot(this.smoothVelX, this.smoothVelZ);
    const fwdX = -Math.sin(a.yaw), fwdZ = -Math.cos(a.yaw);
    const rightX = Math.cos(a.yaw), rightZ = -Math.sin(a.yaw);

    if (!this._yawInit) {
      this.prevYaw = a.yaw;
      this.lowerBodyYaw = a.yaw;
      this._yawInit = true;
    }
    const dYaw = wrapAngle(a.yaw - this.prevYaw);
    this.prevYaw = a.yaw;
    const instYawVel = dt > 0.0001 ? clamp(dYaw / dt, -8, 8) : 0;
    this.smoothYawVel = damp(this.smoothYawVel, instYawVel, 12, dt);
    this.smoothPitch  = damp(this.smoothPitch, clamp(a.pitch || 0, -0.82, 0.82), 16, dt);

    // CS2 Turn-in-Place Lower-Body Follow (hips lag naturally up to ±35° while upper torso aims instantly!)
    let hipLag = wrapAngle(this.lowerBodyYaw - a.yaw);
    if (hSpeed >= 0.35 || !a.onGround) {
      this.turnStepActive = false;
      hipLag = damp(hipLag, 0, 12.0, dt);
      this.lowerBodyYaw = wrapAngle(a.yaw + hipLag);
    } else {
      if (Math.abs(hipLag) > 0.61) {
        this.turnStepActive = true;
        hipLag = clamp(hipLag, -0.72, 0.72);
        this.lowerBodyYaw = wrapAngle(a.yaw + hipLag);
      }
      if (this.turnStepActive) {
        hipLag = damp(hipLag, 0, 9.5, dt);
        this.lowerBodyYaw = wrapAngle(a.yaw + hipLag);
        if (Math.abs(hipLag) < 0.045) this.turnStepActive = false;
      }
    }
    this.hipLagYaw = hipLag;
    this.turnStepW = damp(this.turnStepW, (this.turnStepActive && hSpeed < 0.35 && a.onGround) ? 0.32 : 0.0, 14.0, dt);

    // 2nd-order landing absorption spring
    if (!this.prevOnGround && a.onGround && this.prevVelY < -2.2) {
      this.landVel += clamp(-this.prevVelY * 0.62, 1.0, 4.5);
    }
    this.prevOnGround = a.onGround;
    this.prevVelY = a.vel.y;
    const landAcc = -115 * this.landPos - 19 * this.landVel;
    this.landVel += landAcc * dt;
    this.landPos = clamp(this.landPos + this.landVel * dt, -0.04, 0.28);

    // Sub-stepped 2nd-order firing recoil spring
    const recSubSteps = dt > 0.022 ? 2 : 1;
    const recDt = dt / recSubSteps;
    for (let s = 0; s < recSubSteps; s++) {
      const recAcc = -205 * this.fireRecoil - 27.5 * this.fireRecoilVel;
      this.fireRecoilVel += recAcc * recDt;
      this.fireRecoil = clamp(this.fireRecoil + this.fireRecoilVel * recDt, -0.04, 1.2);
    }

    // Stride-to-stop athletic foot-plant settle spring
    const safeDt = Math.max(0.004, dt);
    const speedDrop = (this.prevHSpeed - hSpeed) / safeDt;
    if (a.onGround && !a.planting && !a.defusing && this.prevHSpeed > 1.35 && speedDrop > 6.5) {
      this.stopSettleVel = Math.min(2.6, this.stopSettleVel + clamp((speedDrop - 6.5) * 0.08, 0.22, 1.35));
      this.stopLean = clamp(this.stopLean + 0.038, 0, 0.085);
    }
    this.prevHSpeed = hSpeed;
    const stopAcc = -160 * this.stopSettlePos - 25.0 * this.stopSettleVel;
    this.stopSettleVel += stopAcc * dt;
    this.stopSettlePos = clamp(this.stopSettlePos + this.stopSettleVel * dt, -0.02, 0.16);
    this.stopLean = damp(this.stopLean, 0, 12, dt);

    if (this.equipPhase < 1.0) {
      this.equipPhase = Math.min(1.0, this.equipPhase + dt / Math.max(0.20, this.equipDuration));
    }

    const wantWork = a.planting || a.defusing;
    const wantCrouch = a.crouching || wantWork;
    this.crouchW = damp(this.crouchW, wantCrouch ? 1.0 : 0.0, 12.5, dt);
    this.workW   = damp(this.workW,   wantWork   ? 1.0 : 0.0, 9.5,  dt);
    this.airW    = damp(this.airW,    a.onGround ? 0.0 : 1.0, 11.0, dt);

    this.reloadW = damp(this.reloadW, a.reloading ? 1.0 : 0.0, 10.5, dt);
    if (a.reloading) {
      const def = a.getActiveWeaponDef();
      this.reloadVisualProg = Math.min(1, this.reloadVisualProg + dt / (def.reloadTime || 2.4));
    } else if (this.reloadW < 0.04) {
      this.reloadVisualProg = 0;
    }

    if (this.throwPhase > 0) {
      this.throwPhase = Math.max(0, this.throwPhase - dt * 2.2);
      this.throwW = damp(this.throwW, 1.0, 18, dt);
    } else {
      this.throwW = damp(this.throwW, 0.0, 12, dt);
    }

    const holdMode = a.grenadeHolding;
    if (holdMode === 'short' || holdMode === 'mid' || holdMode === 'far') this.cookMode = holdMode;
    else if (holdMode) this.cookMode = 'far';
    this.cookW = damp(this.cookW, holdMode ? 1.0 : 0.0, holdMode ? 13.0 : 18.0, dt);

    if (this.flinchW > 0) this.flinchW = Math.max(0, this.flinchW - dt * 5.2);

    const wDef = a.getActiveWeaponDef();
    const isPistol = wDef.type === 'pistol';
    const isMeleeOrUtil = wDef.type === 'melee' || wDef.type === 'grenade' || wDef.type === 'c4';
    this.pistolStanceW = damp(this.pistolStanceW, isPistol ? 1.0 : 0.0, 11, dt);
    this.meleeStanceW  = damp(this.meleeStanceW,  isMeleeOrUtil ? 1.0 : 0.0, 11, dt);

    // 3P Cheek-Weld ADS weight driven directly by actor.adsBlend (smoothly suppressed while reloading/planting/melee)
    const targetAds = (!isMeleeOrUtil && !a.reloading && !wantWork) ? clamp(a.adsBlend || 0, 0, 1) : 0;
    this.adsW = damp(this.adsW, targetAds, 15.0, dt);

    // =====================================================================
    // 3. ANALYTICAL FOOT-GROUNDED BIPEDAL GAIT & LOWER BODY POSE
    // =====================================================================
    let targetStrafeYaw = 0;
    if (hSpeed > 0.35 && a.onGround) {
      const mvFwd = (this.smoothVelX * fwdX + this.smoothVelZ * fwdZ) / hSpeed;
      const mvRight = (this.smoothVelX * rightX + this.smoothVelZ * rightZ) / hSpeed;
      if (mvFwd < -0.32 && this.mvFwdSign > 0) {
        this.mvFwdSign = -1;
        this.strideSign = -0.85;
      } else if (mvFwd > 0.22 && this.mvFwdSign < 0) {
        this.mvFwdSign = 1;
        this.strideSign = 1.0;
      }
      if (this.mvFwdSign < 0) {
        targetStrafeYaw = clamp(Math.atan2(mvRight, Math.max(0.2, -mvFwd)) * 0.52, -0.55, 0.55);
      } else {
        targetStrafeYaw = clamp(-Math.atan2(mvRight, Math.max(0.2, mvFwd)) * 0.58, -0.60, 0.60);
      }
    } else if (hSpeed <= 0.20) {
      this.mvFwdSign = 1;
      this.strideSign = 1.0;
    }
    this.strafeYaw = damp(this.strafeYaw, targetStrafeYaw, hSpeed < 0.35 ? 14.0 : 9.5, dt);

    const activeMoveSpeed = (a.onGround && !wantWork) ? hSpeed : 0;
    const targetGaitAmp = activeMoveSpeed > 0.14
      ? clamp((activeMoveSpeed - 0.10) / 4.8, 0.12, 1.0) * (1.0 - this.crouchW * 0.36)
      : this.turnStepW * 0.55;
    this.gaitAmp = damp(this.gaitAmp, targetGaitAmp, activeMoveSpeed < 0.25 ? 16.0 : 11.5, dt);

    const strideFreq = activeMoveSpeed > 0.14
      ? clamp(activeMoveSpeed * 2.15, 2.2, 11.5) * (1.0 - this.crouchW * 0.16)
      : (this.turnStepW > 0.02 ? 6.2 : 0.0);
    this.gaitPhase = (this.gaitPhase + dt * strideFreq * this.strideSign) % (Math.PI * 2);

    const sPh = Math.sin(this.gaitPhase);
    const cPh = Math.cos(this.gaitPhase);
    const amp = this.gaitAmp * (1.0 - this.airW);

    const b = this.bones;
    this._resetBonesNeutral();

    // Leg flexion angles (+X = thigh forward toward -Z; -X = knee bends backward toward +Z)
    const crouchBend = this.crouchW + this.landPos * 1.15 + this.stopSettlePos * 0.65;
    const airTuck = this.airW;

    // Standing slight athletic knee softness + crouch fold + gait swing + airborne jump tuck
    const thighL = (sPh * 0.68 * amp) + (crouchBend * 1.12) + (airTuck * 0.72) + 0.06;
    const thighR = (-sPh * 0.68 * amp) + (crouchBend * 0.96) + (airTuck * 0.44) + 0.04;

    const liftL = Math.max(0, -cPh * this.strideSign) * amp;
    const liftR = Math.max(0,  cPh * this.strideSign) * amp;
    const kneeL = -(liftL * 0.88 + Math.max(0, -sPh) * 0.32 * amp + crouchBend * 1.84 + airTuck * 1.18 + 0.12);
    const kneeR = -(liftR * 0.88 + Math.max(0,  sPh) * 0.32 * amp + crouchBend * 1.66 + airTuck * 0.86 + 0.09);

    const footL = -(thighL + kneeL) * (1.0 - airTuck * 0.75) - airTuck * 0.28;
    const footR = -(thighR + kneeR) * (1.0 - airTuck * 0.75) - airTuck * 0.20;

    // Exact analytical foot-to-ground hip height: soles stay flush on y = 0.00m across ALL poses!
    const reachL = 0.42 * Math.cos(thighL) + 0.38 * Math.cos(thighL + kneeL);
    const reachR = 0.42 * Math.cos(thighR) + 0.38 * Math.cos(thighR + kneeR);
    const groundedHipsY = Math.max(reachL, reachR) + 0.10;
    const strideBounce = Math.abs(sPh) * 0.026 * amp;
    const hipsY = clamp(groundedHipsY + strideBounce + airTuck * 0.10, 0.48, 0.96);

    this.modelRoot.position.set(0, 0, 0);
    this.modelRoot.rotation.set(0, this.strafeYaw + this.hipLagYaw, 0);

    b.Hips.position.set(0, hipsY, 0);
    b.Hips.rotation.set(0, -sPh * 0.08 * amp, cPh * 0.028 * amp);

    b.LeftUpLeg.rotation.set(thighL, 0, -0.04 * (1 - this.crouchW) - this.crouchW * 0.08);
    b.LeftLeg.rotation.set(kneeL, 0, 0);
    b.LeftFoot.rotation.set(footL, 0, 0);

    b.RightUpLeg.rotation.set(thighR, 0, 0.04 * (1 - this.crouchW) + this.crouchW * 0.08);
    b.RightLeg.rotation.set(kneeR, 0, 0);
    b.RightFoot.rotation.set(footR, 0, 0);

    // =====================================================================
    // 4. UPPER BODY AIMING, BREATHING, FLINCH, ADS CHEEK-WELD & HEAD ALIGNMENT
    // =====================================================================
    this.breathPhase += dt * (2.1 + hSpeed * 0.32);
    const breath = Math.sin(this.breathPhase) * 0.011 * (1.0 - this.adsW * 0.55);
    const flinch = Math.sin(this.flinchW * Math.PI);
    const runFrac = clamp((hSpeed - 2.2) / 3.0, 0, 1) * (1.0 - this.airW) * (1.0 - this.crouchW);

    // Counter-rotate Spine so upper body/weapon aim strictly at actor.yaw regardless of strafeYaw + hipLagYaw!
    const totalUpperCounterYaw = -(this.strafeYaw + this.hipLagYaw) - clamp(this.smoothYawVel * 0.020, -0.10, 0.10);
    // Forward combat lean is NEGATIVE around +X; looking UP (smoothPitch > 0) is POSITIVE around +X!
    const combatLean = -(0.06 + runFrac * 0.09 + this.crouchW * 0.22 + this.workW * 0.40 + this.stopLean * 0.55);
    const hitTorsoKick = this.flinchHead ? flinch * 0.08 : flinch * 0.24;
    const pitchTorso = this.smoothPitch * 0.50;
    const recoilPitch = this.fireRecoil * 0.085;

    const spinePitchTotal = combatLean + pitchTorso + recoilPitch + hitTorsoKick + breath;
    b.Spine.rotation.set(spinePitchTotal * 0.34, totalUpperCounterYaw * 0.34, 0);
    b.Spine1.rotation.set(spinePitchTotal * 0.33, totalUpperCounterYaw * 0.33, 0);
    b.Spine2.rotation.set(
      spinePitchTotal * 0.33,
      totalUpperCounterYaw * 0.33 + flinch * this.flinchSign * 0.12,
      this.adsW * 0.035 // Subtle right-shoulder tuck into rifle during 3P ADS
    );

    // Head-Pitch Eye Alignment: cancel 95% of forward torso lean + apply remaining pitch + 3P ADS cheek-weld head tilt!
    const headPitchComp = -combatLean * 0.95 + this.smoothPitch * 0.50 - this.workW * 0.38 - this.adsW * 0.045;
    const headFlinch = this.flinchHead ? flinch * 0.42 : flinch * 0.08;
    b.Neck.rotation.set(headPitchComp * 0.38, 0, 0);
    b.Head.rotation.set(
      headPitchComp * 0.62 + headFlinch,
      flinch * this.flinchSign * 0.16,
      -this.adsW * 0.115 // Cheek leans gently right onto weapon stock in 3P ADS!
    );

    // =====================================================================
    // 5. WEAPON SOCKET & 3P CHEEK-WELD ADS + EQUIP / RELOAD / COOK / THROW
    // =====================================================================
    const pW = this.pistolStanceW;
    const mW = this.meleeStanceW;
    const rW = Math.max(0, 1.0 - pW - mW);
    const ads = this.adsW;

    // Blend Hip -> 3P Cheek-Weld ADS weapon socket position in Spine2 space
    const rifleGx = 0.11 * (1 - ads) + 0.052 * ads;
    const rifleGy = 0.09 * (1 - ads) + 0.205 * ads;
    const rifleGz = -0.24 * (1 - ads) + -0.255 * ads;

    const pistolGx = 0.075 * (1 - ads) + 0.015 * ads;
    const pistolGy = 0.095 * (1 - ads) + 0.215 * ads;
    const pistolGz = -0.31 * (1 - ads) + -0.345 * ads;

    let gx = rW * rifleGx + pW * pistolGx + mW * 0.135;
    let gy = rW * rifleGy + pW * pistolGy + mW * 0.065;
    let gz = rW * rifleGz + pW * pistolGz + mW * -0.25;

    // Recoil kick strictly along bore axis (+Z backward, +X upward pitch)
    const recAmt = this.fireRecoil;
    gz += recAmt * (0.045 - ads * 0.012);
    gy += recAmt * 0.012;

    // Smooth weapon-equip dip/raise draw curve
    const eqRem = 1.0 - this.equipPhase;
    const eqCurve = eqRem > 0.001 ? Math.sin(eqRem * Math.PI * 0.85) * (0.55 + 0.45 * eqRem) : 0;
    gy -= eqCurve * 0.16;
    gz += eqCurve * 0.06;
    let gRotX = recAmt * 0.14 - eqCurve * 0.52;
    let gRotY = eqCurve * 0.24;
    let gRotZ = -eqCurve * 0.28;

    // Reload tilt (cants weapon neatly inward for magazine swap)
    if (this.reloadW > 0.01) {
      const rp = this.reloadVisualProg;
      const tilt = Math.sin(clamp(rp, 0, 1) * Math.PI);
      gx -= 0.045 * this.reloadW;
      gy -= 0.03 * this.reloadW;
      gRotZ += 0.36 * tilt * this.reloadW;
      gRotX += 0.20 * tilt * this.reloadW;
    }

    // Grenade pin-pull cook wind-up & throw whip
    if (this.cookW > 0.01) {
      const isShort = this.cookMode === 'short';
      const isMid = this.cookMode === 'mid';
      gx += (isShort ? 0.04 : 0.10) * this.cookW;
      gy += (isShort ? -0.10 : (isMid ? 0.06 : 0.18)) * this.cookW;
      gz += (isShort ? 0.04 : 0.12) * this.cookW;
      gRotX += (isShort ? -0.35 : 0.42) * this.cookW;
    }
    if (this.throwW > 0.01) {
      const tSin = Math.sin(this.throwPhase * Math.PI);
      gy += 0.15 * tSin * this.throwW;
      gz -= 0.18 * tSin * this.throwW;
      gRotX -= 0.65 * tSin * this.throwW;
    }

    // C4 plant/defuse lower-chest hold
    if (this.workW > 0.01) {
      gx = gx * (1 - this.workW) + 0.0 * this.workW;
      gy = gy * (1 - this.workW) - 0.08 * this.workW;
      gz = gz * (1 - this.workW) - 0.28 * this.workW;
      gRotX = gRotX * (1 - this.workW) - 0.55 * this.workW;
    }

    this.gunMount.position.set(gx, gy, gz);
    this.gunMount.rotation.set(gRotX, gRotY, gRotZ);

    // Sync spine + leg + gunMount world matrices before exact 2-bone arm IK!
    this.root.updateMatrixWorld(true);

    // =====================================================================
    // 6. EXACT 2-BONE ANALYTICAL ARM IK (Spine2-local blended targets -> World)
    // =====================================================================
    let tgtRx = rW * (gx + 0.012) + pW * (gx + 0.008) + mW * (gx + 0.005);
    let tgtRy = rW * (gy - 0.048) + pW * (gy - 0.038) + mW * (gy - 0.032);
    let tgtRz = rW * (gz + 0.088) + pW * (gz + 0.036) + mW * (gz + 0.025);

    let tgtLx = rW * (gx - 0.018) + pW * (gx - 0.024) + mW * -0.14;
    let tgtLy = rW * (gy - 0.018) + pW * (gy - 0.044) + mW *  0.02;
    let tgtLz = rW * (gz - 0.135) + pW * (gz + 0.028) + mW * -0.22;

    // Reload left-hand magazine drop -> hip pouch -> magwell insert trajectory!
    if (this.reloadW > 0.02) {
      const rp = this.reloadVisualProg;
      let magX = gx - 0.01, magY = gy - 0.06, magZ = gz - 0.03;
      if (rp < 0.28) {
        const u = rp / 0.28;
        magX = gx - 0.02 * u;
        magY = (gy - 0.04) * (1 - u) + (gy - 0.14) * u;
        magZ = gz - 0.05;
      } else if (rp < 0.65) {
        const u = (rp - 0.28) / 0.37;
        const arc = Math.sin(u * Math.PI);
        magX = gx - 0.09 * arc;
        magY = (gy - 0.14) - 0.11 * arc;
        magZ = (gz - 0.05) + 0.12 * arc;
      } else {
        const u = (rp - 0.65) / 0.35;
        magX = gx - 0.015;
        magY = (gy - 0.12) * (1 - u) + (gy - 0.02) * u;
        magZ = (gz - 0.04) * (1 - u) + (gz - 0.12) * u;
      }
      tgtLx = tgtLx * (1 - this.reloadW) + magX * this.reloadW;
      tgtLy = tgtLy * (1 - this.reloadW) + magY * this.reloadW;
      tgtLz = tgtLz * (1 - this.reloadW) + magZ * this.reloadW;
    }

    // Grenade pin-pull: left hand pulls safety pin near grenade
    if (this.cookW > 0.02) {
      tgtLx = tgtLx * (1 - this.cookW) + (gx - 0.08) * this.cookW;
      tgtLy = tgtLy * (1 - this.cookW) + (gy - 0.02) * this.cookW;
      tgtLz = tgtLz * (1 - this.cookW) + (gz - 0.04) * this.cookW;
    }

    // C4 plant/defuse: rhythmic keypad typing on C4 box
    if (this.workW > 0.02) {
      const tap = Math.sin(this.breathPhase * 3.8) * 0.025;
      tgtRx = tgtRx * (1 - this.workW) + (0.05 + tap) * this.workW;
      tgtRy = tgtRy * (1 - this.workW) + (-0.04 + Math.abs(tap)) * this.workW;
      tgtRz = tgtRz * (1 - this.workW) + (-0.28) * this.workW;
      tgtLx = tgtLx * (1 - this.workW) + (-0.07) * this.workW;
      tgtLy = tgtLy * (1 - this.workW) + (-0.07) * this.workW;
      tgtLz = tgtLz * (1 - this.workW) + (-0.27) * this.workW;
    }

    if (!this.ikInitialized) {
      this.ikHandR.set(tgtRx, tgtRy, tgtRz);
      this.ikHandL.set(tgtLx, tgtLy, tgtLz);
      this.ikInitialized = true;
    } else {
      const ikLambda = 24.0;
      this.ikHandR.x = damp(this.ikHandR.x, tgtRx, ikLambda, dt);
      this.ikHandR.y = damp(this.ikHandR.y, tgtRy, ikLambda, dt);
      this.ikHandR.z = damp(this.ikHandR.z, tgtRz, ikLambda, dt);
      this.ikHandL.x = damp(this.ikHandL.x, tgtLx, ikLambda, dt);
      this.ikHandL.y = damp(this.ikHandL.y, tgtLy, ikLambda, dt);
      this.ikHandL.z = damp(this.ikHandL.z, tgtLz, ikLambda, dt);
    }

    _vTargetR.copy(this.ikHandR).applyMatrix4(b.Spine2.matrixWorld);
    _vTargetL.copy(this.ikHandL).applyMatrix4(b.Spine2.matrixWorld);

    _poleTmp.lerpVectors(POLE_R_HIP, POLE_R_ADS, ads);
    this._solveTwoBoneIK(b.RightArm, b.RightForeArm, b.RightHand, _vTargetR, _poleTmp);
    _poleTmp.lerpVectors(POLE_L_HIP, POLE_L_ADS, ads);
    this._solveTwoBoneIK(b.LeftArm,  b.LeftForeArm,  b.LeftHand,  _vTargetL, _poleTmp);

    this._syncAttachedMatrices();

    // Sync 3P detachable silencer visibility & muzzle flash
    if (this.heldWeaponMesh?.userData?.silencer) {
      this.heldWeaponMesh.userData.silencer.visible = !!a.getActiveWeaponState().silenced;
    }
    if (this.flash) {
      if (a.muzzleFlashTimer > 0) {
        a.muzzleFlashTimer -= dt;
        this.flash.visible = this._visualsVisible && !a.getActiveWeaponState().silenced;
      } else {
        this.flash.visible = false;
      }
    }
  }
}

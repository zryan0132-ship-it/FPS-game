// BattleBit Remastered x CS2 First-Person ViewModel Manager
// Single procedural low-poly pipeline: pixel-accurate universal iron/holo/scope ADS alignment,
// crisp BattleBit blocky-tactical sleeves & fingerless gloves, 125Hz+ critically-damped bore-axis springs,
// subtle shot FOV kick, camera-punch parallax coupling, low-pass mouse sway, CS2 inspect & 3-mode grenade pin-pull!
import * as THREE from '../vendor/three.module.min.js';
import { createSculptedWeapon } from './weapon_meshes.js';

const DEG2RAD = Math.PI / 180;

// Per-weapon tactile recoil character profiles (crisp bore kick, damped settle, zero micro-jitter!)
const WEAPON_RECOIL_PROFILES = {
  ak47:    { z: 0.96, pitch: 1.04, roll: 0.38, yaw: 0.18, fovKick: 0.80, omega: 20.5 },
  galil:   { z: 0.86, pitch: 0.94, roll: 0.34, yaw: 0.16, fovKick: 0.72, omega: 21.5 },
  m4a1:    { z: 0.74, pitch: 0.74, roll: 0.22, yaw: 0.12, fovKick: 0.65, omega: 23.0 },
  famas:   { z: 0.76, pitch: 0.80, roll: 0.26, yaw: 0.14, fovKick: 0.66, omega: 22.5 },
  mp5:     { z: 0.56, pitch: 0.54, roll: 0.18, yaw: 0.10, fovKick: 0.48, omega: 25.0 },
  p90:     { z: 0.48, pitch: 0.48, roll: 0.16, yaw: 0.12, fovKick: 0.42, omega: 26.5 },
  usp:     { z: 0.54, pitch: 0.76, roll: 0.18, yaw: 0.10, fovKick: 0.46, omega: 25.5 },
  glock18: { z: 0.50, pitch: 0.70, roll: 0.16, yaw: 0.10, fovKick: 0.42, omega: 26.0 },
  deagle:  { z: 1.24, pitch: 1.72, roll: 0.44, yaw: 0.16, fovKick: 1.08, omega: 17.5 },
  m3:      { z: 1.52, pitch: 1.58, roll: 0.42, yaw: 0.18, fovKick: 1.48, omega: 16.5 },
  awp:     { z: 1.62, pitch: 1.50, roll: 0.36, yaw: 0.14, fovKick: 1.55, omega: 16.0 },
  scout:   { z: 1.04, pitch: 1.06, roll: 0.26, yaw: 0.12, fovKick: 1.05, omega: 19.5 }
};
const DEFAULT_RECOIL_PROFILE = { z: 0.82, pitch: 0.88, roll: 0.28, yaw: 0.14, fovKick: 0.65, omega: 22.0 };

function damp(cur, target, lambda, dt) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function makeSleeveCamoTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  // Crisp matte BattleBit tactical olive-slate digital camo blocks
  ctx.fillStyle = '#485446';
  ctx.fillRect(0, 0, 128, 128);
  const blocks = [
    ['#364034', 0, 0, 44, 30], ['#5b6856', 64, 10, 48, 28],
    ['#30382e', 76, 62, 46, 36], ['#68614c', 18, 72, 42, 26],
    ['#3b4439', 48, 100, 56, 26], ['#525e4d', 88, 96, 38, 28]
  ];
  for (const [col, x, y, w, h] of blocks) {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
  }
  ctx.strokeStyle = 'rgba(20, 24, 20, 0.20)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeatherGloveTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#343a42';
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect((i * 19) % 64, (i * 29) % 64, 2, 2);
  }
  ctx.strokeStyle = '#505862';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(6, 6, 52, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMuzzleFlashTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const rad = ctx.createRadialGradient(64, 64, 3, 64, 64, 60);
  rad.addColorStop(0.00, 'rgba(255, 255, 255, 1.0)');
  rad.addColorStop(0.22, 'rgba(255, 240, 175, 0.92)');
  rad.addColorStop(0.55, 'rgba(255, 165, 50, 0.42)');
  rad.addColorStop(1.00, 'rgba(255, 100, 10, 0.0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    const sg = ctx.createLinearGradient(0, 0, 58, 0);
    sg.addColorStop(0, 'rgba(255, 252, 225, 0.95)');
    sg.addColorStop(0.5, 'rgba(255, 185, 65, 0.55)');
    sg.addColorStop(1, 'rgba(255, 120, 20, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(58, 0); ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHeatWispTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  const g1 = ctx.createRadialGradient(30, 34, 2, 32, 32, 26);
  g1.addColorStop(0.0, 'rgba(235, 240, 244, 0.72)');
  g1.addColorStop(0.45, 'rgba(200, 210, 218, 0.34)');
  g1.addColorStop(1.0, 'rgba(180, 192, 202, 0.0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, 64, 64);
  const g2 = ctx.createRadialGradient(38, 24, 1, 36, 26, 18);
  g2.addColorStop(0.0, 'rgba(255, 250, 242, 0.45)');
  g2.addColorStop(1.0, 'rgba(220, 226, 232, 0.0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ViewModelManager {
  constructor(camera, textureLib = null, assetManager = null) {
    this.camera = camera;
    this.tex = textureLib;
    this.assets = assetManager;
    this.root = new THREE.Group();
    this.camera.add(this.root);

    this.models = {};
    this.currentId = null;
    this.currentGroup = null;
    this.silenced = false;
    this.adsBlend = 0;

    // Smooth First-Person Physical Spring & Kinematics State (CS2 x BattleBit Feel)
    this.bobPhase = 0;
    this.bobBlend = 0;
    this.recoilZ = 0;
    this.recoilZVel = 0;
    this.recoilPitch = 0;
    this.recoilPitchVel = 0;
    this.recoilRoll = 0;
    this.recoilRollVel = 0;
    this.recoilYaw = 0;
    this.recoilYawVel = 0;
    this.recoilOmega = 21.5;
    this._recoilRollSign = 1;

    // Subtle critically-damped shot FOV kick (0..1.6 deg) & Camera-Punch parallax coupling
    this.fovKick = 0;
    this.fovKickVel = 0;
    this.camPunchTargetPitch = 0;
    this.camPunchTargetYaw = 0;
    this.camPunchPitch = 0;
    this.camPunchYaw = 0;

    this.drawProgress = 1;
    this.drawDuration = 0.45;
    this.reloadProgress = 0;
    this.reloadDuration = 2.4;
    this.isReloading = false;
    this.knifeSwing = 0;
    this.knifeAlt = false;
    this.silencerAnim = 0;
    this.slideKick = 0;
    this.boltDelay = 0;
    this.boltCycle = 0;
    this.pumpCycle = 0;
    this.muzzleTimer = 0;
    this.rawMouseX = 0;
    this.rawMouseY = 0;
    this.smoothMouseX = 0;
    this.smoothMouseY = 0;
    this.swayX = 0;
    this.swayXVel = 0;
    this.swayY = 0;
    this.swayYVel = 0;
    this.flickTargetX = 0;
    this.flickTargetY = 0;
    this.flickLagX = 0;
    this.flickLagY = 0;
    this.strafeTilt = 0;
    this.crouchCant = 0;
    this.prevMoveSpeed = 0;
    this.prevStrafeInput = 0;
    this.inertiaX = 0;
    this.inertiaXVel = 0;
    this.inertiaZ = 0;
    this.inertiaZVel = 0;
    this.jumpPos = 0;
    this.jumpVel = 0;
    this.prevOnGround = true;
    this.mdlOverrides = {};

    // CS2 Weapon Inspect state (~2.6s presentation, instant smooth cancel on combat/ADS)
    this.inspectDuration = 2.6;
    this.inspectTimer = 0;
    this.inspectBlend = 0;
    this.inspectPose = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };

    // CS2 3-Mode Grenade Pin-Pull Pose state ('far' | 'mid' | 'short')
    this.grenadePinActive = false;
    this.grenadePinMode = 'far';
    this.grenadePinBlend = 0;
    this.grenadeReleaseSnap = 0;
    this.grenadeReleaseMode = 'far';
    this.pinPose = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };

    // Post-Burst Barrel Heat / Smoke Wisp state (pre-allocated zero-GC pool!)
    this.rapidShotCount = 0;
    this._lastFireAge = 99;
    this.burstHeat = 0;
    this.heatWispTex = makeHeatWispTexture();

    // Matte BattleBit blocky-tactical sleeve & fingerless glove materials (ZERO glossy plastic!)
    this.armMats = {
      sleeve:   new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeSleeveCamoTexture(), roughness: 0.90, metalness: 0.02, envMapIntensity: 0.35 }),
      glove:    new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeLeatherGloveTexture(), roughness: 0.72, metalness: 0.05, envMapIntensity: 0.45 }),
      knuckle:  new THREE.MeshStandardMaterial({ color: 0x1e2227, roughness: 0.62, metalness: 0.16, envMapIntensity: 0.50 }),
      skin:     new THREE.MeshStandardMaterial({ color: 0xd9aa84, roughness: 0.76, metalness: 0.02, envMapIntensity: 0.28 }),
      muzzle:   new THREE.MeshBasicMaterial({
        map: makeMuzzleFlashTexture(),
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    };

    this.muzzleFlash = this._buildMuzzleFlash();
    this.muzzleLight = new THREE.PointLight(0xffb84d, 0, 7);
    this.root.add(this.muzzleLight);
    this._buildBarrelWisps();

    const vmKey = new THREE.PointLight(0xfff4e0, 0.50, 2.5);
    vmKey.position.set(-0.28, 0.32, 0.05);
    const vmRim = new THREE.PointLight(0xd8ecff, 0.26, 2.2);
    vmRim.position.set(0.35, 0.15, -0.35);
    this.root.add(vmKey, vmRim);

    this._buildAllModels();
  }

  // Single procedural BattleBit pipeline: zero GLB overrides needed (instant boot, 125Hz tactile springs!)
  upgradeWithAssets(assetManager) {
    this.assets = assetManager;
  }

  _buildMuzzleFlash() {
    const g = new THREE.Group();
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), this.armMats.muzzle);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), this.armMats.muzzle);
    p2.rotation.z = Math.PI / 4;
    const p3 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.28), this.armMats.muzzle);
    p3.rotation.y = Math.PI / 2;
    g.add(p1, p2, p3);
    g.visible = false;
    return g;
  }

  _buildBarrelWisps() {
    this.barrelWispGroup = new THREE.Group();
    this.barrelWispGroup.visible = false;
    this.barrelWisps = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.heatWispTex,
        color: 0xdce4ea,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.frustumCulled = false;
      sprite.visible = false;
      this.barrelWispGroup.add(sprite);
      this.barrelWisps.push({
        sprite,
        mat,
        phase: i / 3,
        speed: 0.72 + i * 0.14,
        swirlPhase: i * 2.15,
        baseScale: 0.030 + i * 0.008
      });
    }
  }

  // BattleBit Remastered Blocky-Tactical First-Person Arms (clean faceted matte sleeves & fingerless gloves,
  // seated strictly below sightlines so ADS view stays 100% crisp and unobstructed!)
  _buildTacticalArms(stance = 'rifle') {
    const arms = new THREE.Group();
    const M = this.armMats;

    const addBlockArm = (shoulderPt, wristPt, palmPos, palmRot, sideDir = 1) => {
      const armSub = new THREE.Group();
      const sVec = new THREE.Vector3(...shoulderPt);
      const wVec = new THREE.Vector3(...wristPt);
      const armLen = sVec.distanceTo(wVec);
      const mid = sVec.clone().add(wVec).multiplyScalar(0.5);

      // Blocky faceted BattleBit camo sleeve forearm
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.082, armLen), M.sleeve);
      sleeve.position.copy(mid);
      sleeve.lookAt(wVec);
      armSub.add(sleeve);

      // Tactical velcro wrist cuff
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.074, 0.030), M.knuckle);
      cuff.position.copy(wVec);
      cuff.lookAt(palmPos[0], palmPos[1], palmPos[2]);
      armSub.add(cuff);

      // Blocky fingerless tactical glove hand
      const hand = new THREE.Group();
      hand.position.set(...palmPos);
      hand.rotation.set(...palmRot);

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.032, 0.068), M.glove);
      palm.position.set(0, 0.006, -0.008);
      const knuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.014, 0.018), M.knuckle);
      knuckleGuard.position.set(0, 0.018, -0.032);
      hand.add(palm, knuckleGuard);

      // 4 crisp curled blocky fingerless-glove fingers (glove base + exposed skin tips)
      for (let i = 0; i < 4; i++) {
        const fx = -0.020 + i * 0.0132;
        const fBase = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.012, 0.022), M.glove);
        fBase.position.set(fx, 0.006, -0.048);
        const fTip = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.022, 0.012), M.skin);
        fTip.position.set(fx, -0.006, -0.058);
        hand.add(fBase, fTip);
      }
      // Blocky thumb wrapping side of grip/forend
      const thumbBase = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.015, 0.028), M.glove);
      thumbBase.position.set(-0.032 * sideDir, 0.010, -0.016);
      thumbBase.rotation.y = 0.35 * sideDir;
      const thumbTip = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.013, 0.020), M.skin);
      thumbTip.position.set(-0.034 * sideDir, 0.015, -0.038);
      hand.add(thumbBase, thumbTip);

      armSub.add(hand);
      arms.add(armSub);
      return armSub;
    };

    let leftArmSub = null;
    if (stance === 'rifle') {
      addBlockArm([0.14, -0.24, 0.36], [0.022, -0.100, 0.095], [0.006, -0.080, 0.062], [-0.18, 0.06, -0.06], 1);
      leftArmSub = addBlockArm([-0.30, -0.27, 0.08], [-0.042, -0.064, -0.200], [-0.014, -0.040, -0.242], [0.22, -0.26, 0.38], -1);
    } else if (stance === 'pistol') {
      addBlockArm([0.15, -0.24, 0.34], [0.022, -0.092, 0.080], [0.008, -0.072, 0.044], [-0.20, 0.06, -0.05], 1);
      leftArmSub = addBlockArm([-0.24, -0.26, 0.28], [-0.040, -0.094, 0.074], [-0.020, -0.076, 0.040], [-0.18, -0.35, 0.25], -1);
    } else if (stance === 'knife') {
      addBlockArm([0.18, -0.23, 0.30], [0.028, -0.058, 0.068], [0.008, -0.030, 0.035], [-0.05, 0.12, -0.18], 1);
    } else if (stance === 'grenade') {
      addBlockArm([0.16, -0.23, 0.32], [0.026, -0.065, 0.062], [0.008, -0.038, 0.028], [0.08, 0.10, -0.10], 1);
    } else if (stance === 'c4') {
      addBlockArm([0.24, -0.24, 0.32], [0.112, -0.058, 0.045], [0.095, -0.028, 0.01], [0.15, 0.25, -0.35], 1);
      leftArmSub = addBlockArm([-0.24, -0.24, 0.32], [-0.112, -0.058, 0.045], [-0.095, -0.028, 0.01], [0.15, -0.25, 0.35], -1);
    }

    arms.userData.leftArm = leftArmSub;
    return arms;
  }

  _buildAllModels() {
    const configs = {
      ak47:         { stance: 'rifle',   pos: [0.22, -0.165, -0.34], rot: [0.02, 0.085, -0.02] },
      m4a1:         { stance: 'rifle',   pos: [0.22, -0.175, -0.33], rot: [0.02, 0.085, -0.02] },
      awp:          { stance: 'rifle',   pos: [0.23, -0.185, -0.32], rot: [0.02, 0.075, -0.02] },
      scout:        { stance: 'rifle',   pos: [0.22, -0.175, -0.32], rot: [0.02, 0.080, -0.02] },
      galil:        { stance: 'rifle',   pos: [0.22, -0.165, -0.34], rot: [0.02, 0.085, -0.02] },
      famas:        { stance: 'rifle',   pos: [0.22, -0.185, -0.34], rot: [0.02, 0.080, -0.02] },
      mp5:          { stance: 'rifle',   pos: [0.21, -0.165, -0.33], rot: [0.02, 0.090, -0.02] },
      p90:          { stance: 'rifle',   pos: [0.21, -0.175, -0.33], rot: [0.02, 0.080, -0.02] },
      m3:           { stance: 'rifle',   pos: [0.22, -0.170, -0.34], rot: [0.02, 0.080, -0.02] },
      deagle:       { stance: 'pistol',  pos: [0.18, -0.155, -0.38], rot: [0.02, 0.110, -0.01] },
      usp:          { stance: 'pistol',  pos: [0.17, -0.155, -0.37], rot: [0.02, 0.100, -0.01] },
      glock18:      { stance: 'pistol',  pos: [0.17, -0.155, -0.37], rot: [0.02, 0.100, -0.01] },
      knife:        { stance: 'knife',   pos: [0.20, -0.160, -0.36], rot: [0.12, 0.240, 0.14] },
      hegrenade:    { stance: 'grenade', pos: [0.17, -0.170, -0.36], rot: [0.05, 0.100, 0.00] },
      flashbang:    { stance: 'grenade', pos: [0.17, -0.170, -0.36], rot: [0.05, 0.100, 0.00] },
      smokegrenade: { stance: 'grenade', pos: [0.17, -0.170, -0.36], rot: [0.05, 0.100, 0.00] },
      c4:           { stance: 'c4',      pos: [0.02, -0.190, -0.38], rot: [0.22, 0.000, 0.00] }
    };

    for (const [id, cfg] of Object.entries(configs)) {
      const wrap = new THREE.Group();
      const weapon = createSculptedWeapon(id);
      const arms = this._buildTacticalArms(cfg.stance);
      wrap.add(weapon, arms);
      wrap.userData.basePos = new THREE.Vector3(...cfg.pos);
      wrap.userData.baseRot = new THREE.Euler(...cfg.rot);
      wrap.userData.muzzlePos = weapon.userData.muzzlePos || null;
      wrap.userData.sightPos = weapon.userData.sightPos || null;
      wrap.userData.eyeRelief = weapon.userData.eyeRelief || 0.20;
      if (weapon.userData.sightPos) {
        const sp = weapon.userData.sightPos;
        const er = wrap.userData.eyeRelief;
        // Exact mathematical ADS camera alignment: sightPos + adsPos === (0, 0, -eyeRelief)!
        wrap.userData.adsPos = new THREE.Vector3(-sp.x, -sp.y, -er - sp.z);
      } else {
        wrap.userData.adsPos = null;
      }
      wrap.userData.silencer = weapon.userData.silencer || null;
      wrap.userData.silencerCyl = weapon.userData.silencerCyl || null;
      wrap.userData.mag = weapon.userData.mag || null;
      wrap.userData.magRestY = weapon.userData.mag ? weapon.userData.mag.position.y : 0;
      wrap.userData.bolt = weapon.userData.bolt || null;
      wrap.userData.slide = weapon.userData.slide || null;
      wrap.userData.pump = weapon.userData.pump || null;
      wrap.userData.leftArm = arms.userData.leftArm || null;
      wrap.userData.led = weapon.userData.led || null;
      wrap.visible = false;
      wrap.traverse((obj) => {
        if (obj.isMesh) { obj.castShadow = false; obj.receiveShadow = false; }
      });
      this.models[id] = wrap;
      this.root.add(wrap);
    }
  }

  setNativeMdlOverride(weaponId, mdlGroup) {
    if (this.mdlOverrides[weaponId]) this.root.remove(this.mdlOverrides[weaponId]);
    mdlGroup.visible = false;
    mdlGroup.userData.basePos = new THREE.Vector3(0, 0, 0);
    mdlGroup.userData.baseRot = new THREE.Euler(0, 0, 0);
    mdlGroup.userData.isNativeMdl = true;
    this.mdlOverrides[weaponId] = mdlGroup;
    this.root.add(mdlGroup);
    if (this.currentId === weaponId) this.equip(weaponId, this.silenced);
  }

  _resetModelMechanicalParts(group) {
    if (!group || !group.userData) return;
    const ud = group.userData;
    if (ud.mag) { ud.mag.position.y = ud.magRestY ?? 0; ud.mag.visible = true; }
    if (ud.bolt) { ud.bolt.position.z = 0; ud.bolt.rotation.z = 0; }
    if (ud.slide) { ud.slide.position.z = 0; }
    if (ud.pump) { ud.pump.position.z = 0; }
    if (ud.silencerCyl) { ud.silencerCyl.rotation.y = 0; ud.silencerCyl.position.y = 0; }
    if (ud.leftArm) {
      if (ud.leftArmRest) ud.leftArm.position.copy(ud.leftArmRest);
      else ud.leftArm.position.set(0, 0, 0);
    }
  }

  equip(weaponId, silenced = false, drawTime = 0.65) {
    if (this.currentGroup) {
      this._resetModelMechanicalParts(this.currentGroup);
      this.currentGroup.visible = false;
    }

    this.currentId = weaponId;
    this.silenced = silenced;
    this.currentGroup = this.mdlOverrides[weaponId] || this.models[weaponId] || this.models.knife;
    this._resetModelMechanicalParts(this.currentGroup);
    this.currentGroup.visible = true;

    this.drawProgress = 0;
    this.drawDuration = clamp((drawTime || 0.45) * 0.72, 0.22, 0.68);
    this.adsBlend = 0;
    this.isReloading = false;
    this.reloadProgress = 0;
    this.knifeSwing = 0;
    this.slideKick = 0;
    this.boltDelay = 0;
    this.boltCycle = 0;
    this.pumpCycle = 0;
    this.silencerAnim = 0;

    // Reset inspect, grenade pin-pull, physical recoil springs, FOV kick, camera punch, and barrel heat on equip
    this._cancelInspect(true);
    this.grenadePinActive = false;
    this.grenadePinBlend = 0;
    this.grenadeReleaseSnap = 0;
    this.pinPose.px = 0; this.pinPose.py = 0; this.pinPose.pz = 0;
    this.pinPose.rx = 0; this.pinPose.ry = 0; this.pinPose.rz = 0;
    this.recoilZ = 0; this.recoilZVel = 0;
    this.recoilPitch = 0; this.recoilPitchVel = 0;
    this.recoilRoll = 0; this.recoilRollVel = 0;
    this.recoilYaw = 0; this.recoilYawVel = 0;
    this.recoilOmega = (WEAPON_RECOIL_PROFILES[weaponId] || DEFAULT_RECOIL_PROFILE).omega;
    this.fovKick = 0; this.fovKickVel = 0;
    this.camPunchTargetPitch = 0; this.camPunchTargetYaw = 0;
    this.camPunchPitch = 0; this.camPunchYaw = 0;
    this.rapidShotCount = 0;
    this._lastFireAge = 99;
    this.burstHeat = 0;

    // Clear lingering muzzle flash & barrel wisps cleanly
    this.muzzleTimer = 0;
    this.muzzleFlash.visible = false;
    this.muzzleLight.intensity = 0;
    this.barrelWispGroup.visible = false;
    for (let i = 0; i < this.barrelWisps.length; i++) {
      this.barrelWisps[i].sprite.visible = false;
      this.barrelWisps[i].mat.opacity = 0;
    }

    if (this.currentGroup.userData.silencer) {
      this.currentGroup.userData.silencer.visible = !!silenced;
    }

    if (this.muzzleFlash.parent) this.muzzleFlash.parent.remove(this.muzzleFlash);
    if (this.barrelWispGroup.parent) this.barrelWispGroup.parent.remove(this.barrelWispGroup);
    if (this.currentGroup.userData.muzzlePos) {
      this.muzzleFlash.position.copy(this.currentGroup.userData.muzzlePos);
      this.muzzleLight.position.copy(this.currentGroup.userData.muzzlePos);
      this.barrelWispGroup.position.copy(this.currentGroup.userData.muzzlePos);
      if (this.silenced) this.barrelWispGroup.position.z -= 0.16;
      this.currentGroup.add(this.muzzleFlash);
      this.currentGroup.add(this.barrelWispGroup);
    }
  }

  setVisible(vis) {
    this.root.visible = vis;
  }

  setSilenced(silenced) {
    this._cancelInspect(false);
    this.silenced = silenced;
    this.silencerAnim = 1.0;
    if (this.currentGroup && this.currentGroup.userData.silencer) {
      this.currentGroup.userData.silencer.visible = !!silenced;
    }
    if (this.currentGroup && this.currentGroup.userData.muzzlePos) {
      this.barrelWispGroup.position.copy(this.currentGroup.userData.muzzlePos);
      if (this.silenced) this.barrelWispGroup.position.z -= 0.16;
    }
  }

  // CS2-Style Weapon Inspect (~2.6s smooth roll/yaw/tilt presentation, cancels seamlessly on combat/ADS)
  triggerInspect() {
    if (!this.currentGroup) return false;
    if (this.isReloading || this.knifeSwing > 0 || this.silencerAnim > 0 || this.grenadePinActive || this.adsBlend > 0.05) return false;
    if (this.drawProgress < 0.85) return false;
    this.inspectTimer = this.inspectDuration;
    return true;
  }

  // CS2 3-Mode Grenade Pin-Pull Pose ('far' = overhand, 'mid' = mid-chest, 'short' = underhand toss)
  setGrenadePinPull(active, mode = 'far') {
    const m = (mode === 'short' || mode === 'mid') ? mode : 'far';
    if (active) {
      this._cancelInspect(false);
      this.grenadePinActive = true;
      this.grenadePinMode = m;
    } else {
      if (this.grenadePinActive && this.grenadePinBlend > 0.10) {
        this.grenadeReleaseSnap = 1.0;
        this.grenadeReleaseMode = this.grenadePinMode;
      }
      this.grenadePinActive = false;
    }
  }

  _cancelInspect(immediate = false) {
    this.inspectTimer = 0;
    if (immediate) {
      this.inspectBlend = 0;
      const ip = this.inspectPose;
      ip.px = 0; ip.py = 0; ip.pz = 0;
      ip.rx = 0; ip.ry = 0; ip.rz = 0;
    }
  }

  // Couple viewmodel gently to live camera recoil punch (in degrees) for natural CS2 parallax harmony
  setCameraPunch(pitchDeg = 0, yawDeg = 0) {
    this.camPunchTargetPitch = Number.isFinite(pitchDeg) ? clamp(pitchDeg, -6, 14) : 0;
    this.camPunchTargetYaw   = Number.isFinite(yawDeg)   ? clamp(yawDeg, -8, 8)   : 0;
  }

  // Return critically-damped subtle gunshot FOV kick (0..1.6 deg, settles cleanly in ~130ms with zero overshoot)
  getFovKick() {
    return Number.isFinite(this.fovKick) ? clamp(this.fovKick, 0, 1.6) : 0;
  }

  triggerFire(kickStrength = 1.0, showMuzzle = true) {
    this._cancelInspect(false);

    const prof = WEAPON_RECOIL_PROFILES[this.currentId] || DEFAULT_RECOIL_PROFILE;
    const silMult = this.silenced ? 0.82 : 1.0;
    const adsRecScale = 1.0 - this.adsBlend * 0.25;
    const strengthNorm = clamp(kickStrength, 0.5, 2.0);
    const extScale = (this.currentId === 'awp' || this.currentId === 'scout' || this.currentId === 'm3' || this.currentId === 'deagle')
      ? clamp(strengthNorm * 0.65, 0.85, 1.25)
      : strengthNorm;
    const omega = prof.omega;
    this.recoilOmega = omega;

    // Pure velocity impulses into exact critically-damped (zeta = 1.0) springs -> ZERO 1-frame position jumps!
    const targetZ = 0.030 * prof.z * silMult * extScale * (1.0 - this.adsBlend * 0.18);
    const targetPitch = 0.038 * prof.pitch * silMult * extScale * (1.0 - this.adsBlend * 0.36);
    const targetRoll = 0.014 * prof.roll * silMult * extScale * (1.0 - this.adsBlend * 0.68);
    const targetYaw = 0.008 * prof.yaw * silMult * extScale * (1.0 - this.adsBlend * 0.72);

    const zHeadroom = clamp(1.0 - this.recoilZ / 0.068, 0.35, 1.0);
    const pHeadroom = clamp(1.0 - this.recoilPitch / 0.130, 0.32, 1.0);
    this.recoilZVel = Math.min(2.6, Math.max(this.recoilZVel * 0.45, 0) + targetZ * Math.E * omega * zHeadroom);
    this.recoilPitchVel = Math.min(3.6, Math.max(this.recoilPitchVel * 0.40, 0) + targetPitch * Math.E * omega * pHeadroom);

    this._recoilRollSign = (this.rapidShotCount % 2 === 0) ? 1 : -1;
    const rollSign = this._recoilRollSign * (0.78 + Math.random() * 0.22);
    this.recoilRollVel = clamp(this.recoilRollVel * 0.35 + rollSign * targetRoll * Math.E * omega, -1.25, 1.25);
    this.recoilYawVel = clamp(this.recoilYawVel * 0.35 + (Math.random() - 0.5) * 1.3 * targetYaw * Math.E * omega, -0.78, 0.78);

    // Critically-damped shot FOV kick (omega = 28 -> peaks ~35ms, settles cleanly in ~130ms, max 1.6 deg)
    const targetFov = clamp(prof.fovKick * silMult * extScale * adsRecScale, 0, 1.55);
    const fovHeadroom = clamp(1.0 - this.fovKick / 1.55, 0.25, 1.0);
    this.fovKickVel = Math.min(125, Math.max(this.fovKickVel * 0.35, 0) + targetFov * Math.E * 28.0 * fovHeadroom);

    // Post-burst barrel heat/smoke wisps after 3+ rapid shots
    if (this._lastFireAge < 0.38) this.rapidShotCount++;
    else this.rapidShotCount = 1;
    this._lastFireAge = 0;
    if (this.rapidShotCount >= 3 && this.currentGroup?.userData.muzzlePos) {
      this.burstHeat = Math.min(1.0, this.burstHeat + (this.rapidShotCount === 3 ? 0.56 : 0.22));
    }

    this.slideKick = 1.0;
    if (this.currentId === 'awp' || this.currentId === 'scout') {
      this.boltDelay = 0.14;
      this.boltCycle = 0;
    }
    if (this.currentId === 'm3') this.pumpCycle = 1.0;

    if (showMuzzle && !this.silenced && this.currentGroup?.userData.muzzlePos) {
      this.muzzleTimer = 0.042;
      this.muzzleFlash.visible = true;
      this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      // Slightly more compact flash during ADS so iron/holo sight picture stays crisp & readable!
      const sc = (0.85 + Math.random() * 0.35) * (1.0 - this.adsBlend * 0.32);
      this.muzzleFlash.scale.setScalar(sc);
      this.muzzleLight.intensity = 2.6;
    }
  }

  triggerKnife(isAlt = false) {
    this._cancelInspect(false);
    this.knifeSwing = 1.0;
    this.knifeAlt = isAlt;
  }

  startReload(duration) {
    this._cancelInspect(false);
    this.isReloading = true;
    this.reloadProgress = 0;
    this.reloadDuration = duration || 2.4;
  }

  cancelReload() {
    this.isReloading = false;
    this.reloadProgress = 0;
  }

  addMouseSway(dx, dy) {
    const fx = Math.abs(dx) < 1.2 ? dx * 0.35 : dx;
    const fy = Math.abs(dy) < 1.2 ? dy * 0.35 : dy;
    this.rawMouseX = clamp(this.rawMouseX - fx * 0.00014, -0.030, 0.030);
    this.rawMouseY = clamp(this.rawMouseY + fy * 0.00014, -0.020, 0.020);
    this.flickTargetX = clamp(this.flickTargetX - fx * 0.00019, -0.022, 0.022);
    this.flickTargetY = clamp(this.flickTargetY + fy * 0.00015, -0.015, 0.015);
  }

  update(dt, moveSpeed, onGround, timeSec, strafeInput = 0, crouching = false, velY = 0, adsBlend = 0) {
    if (!this.currentGroup) return;
    const ud = this.currentGroup.userData;

    // Smooth BattleBit ADS blend (0 = hip, 1 = pixel-aligned iron/holo/scope sight!)
    const rawAds = ud.adsPos ? clamp(adsBlend || 0, 0, 1) : 0;
    const adsT = smoothstep(0, 1, rawAds);
    this.adsBlend = adsT;
    if (adsT > 0.05 && this.inspectTimer > 0) this._cancelInspect(false);

    // Low-pass filter raw mouse packets -> critically-damped sway spring
    this.smoothMouseX = damp(this.smoothMouseX, this.rawMouseX, 22.0, dt);
    this.smoothMouseY = damp(this.smoothMouseY, this.rawMouseY, 22.0, dt);
    this.rawMouseX = damp(this.rawMouseX, 0, 26.0, dt);
    this.rawMouseY = damp(this.rawMouseY, 0, 26.0, dt);

    this.flickTargetX = damp(this.flickTargetX, 0, 15.0, dt);
    this.flickTargetY = damp(this.flickTargetY, 0, 15.0, dt);
    this.flickLagX = damp(this.flickLagX, this.flickTargetX, 11.5, dt);
    this.flickLagY = damp(this.flickLagY, this.flickTargetY, 11.5, dt);
    this.strafeTilt = damp(this.strafeTilt, -strafeInput * 0.036, 9.5, dt);
    // CRITICAL: Decay crouchCant strictly to 0 during ADS so crouched iron/holo sights stay dead-level!
    const targetCant = (crouching && rawAds < 0.05) ? 0.040 : 0.0;
    this.crouchCant = damp(this.crouchCant, targetCant, rawAds > 0.05 ? 24.0 : 9.0, dt);
    if (adsT >= 0.98) this.crouchCant = 0;

    // Smooth camera-punch parallax coupling
    this.camPunchPitch = damp(this.camPunchPitch, this.camPunchTargetPitch, 24.0, dt);
    this.camPunchYaw   = damp(this.camPunchYaw,   this.camPunchTargetYaw,   24.0, dt);

    // Counter-strafe & stop deceleration inertia impulses
    const safeDt = Math.max(0.004, dt);
    const speedAccel = clamp((moveSpeed - this.prevMoveSpeed) / safeDt, -45, 45);
    const strafeDelta = strafeInput - this.prevStrafeInput;
    if (onGround && speedAccel < -5.5) {
      this.inertiaZVel -= clamp((-speedAccel - 5.5) * 0.0052, 0, 0.13);
    }
    if (Math.abs(strafeDelta) > 0.35) {
      this.inertiaXVel -= clamp(strafeDelta * 0.088, -0.18, 0.18);
    }
    this.prevMoveSpeed = moveSpeed;
    this.prevStrafeInput = strafeInput;

    if (this.prevOnGround && !onGround && velY > 1.5) {
      this.jumpVel -= 0.36;
    } else if (!this.prevOnGround && onGround && velY < -2.2) {
      this.jumpVel += 0.48;
    }
    this.prevOnGround = onGround;

    // 125Hz+ sub-stepped exact critically-damped (zeta = 1.0) physical springs
    const subSteps = Math.max(2, Math.min(6, Math.ceil(dt / 0.008)));
    const sdt = dt / subSteps;
    const wRec = this.recoilOmega || 21.5;
    const kRec = wRec * wRec;
    const cRec = 2.0 * wRec;
    const wRot = wRec * 0.92;
    const kRot = wRot * wRot;
    const cRot = 2.0 * wRot;

    for (let s = 0; s < subSteps; s++) {
      const jAcc = -140 * this.jumpPos - 23.6 * this.jumpVel;
      this.jumpVel += jAcc * sdt;
      this.jumpPos = clamp(this.jumpPos + this.jumpVel * sdt, -0.05, 0.05);

      const sxAcc = 196 * (this.smoothMouseX - this.swayX) - 28.0 * this.swayXVel;
      this.swayXVel += sxAcc * sdt;
      this.swayX = clamp(this.swayX + this.swayXVel * sdt, -0.032, 0.032);

      const syAcc = 196 * (this.smoothMouseY - this.swayY) - 28.0 * this.swayYVel;
      this.swayYVel += syAcc * sdt;
      this.swayY = clamp(this.swayY + this.swayYVel * sdt, -0.022, 0.022);

      const rzAcc = -kRec * this.recoilZ - cRec * this.recoilZVel;
      this.recoilZVel += rzAcc * sdt;
      this.recoilZ = clamp(this.recoilZ + this.recoilZVel * sdt, 0.0, 0.088);

      const rpAcc = -kRec * this.recoilPitch - cRec * this.recoilPitchVel;
      this.recoilPitchVel += rpAcc * sdt;
      this.recoilPitch = clamp(this.recoilPitch + this.recoilPitchVel * sdt, 0.0, 0.175);

      const rrAcc = -kRot * this.recoilRoll - cRot * this.recoilRollVel;
      this.recoilRollVel += rrAcc * sdt;
      this.recoilRoll = clamp(this.recoilRoll + this.recoilRollVel * sdt, -0.055, 0.055);

      const ryAcc = -kRot * this.recoilYaw - cRot * this.recoilYawVel;
      this.recoilYawVel += ryAcc * sdt;
      this.recoilYaw = clamp(this.recoilYaw + this.recoilYawVel * sdt, -0.032, 0.032);

      const fovAcc = -784.0 * this.fovKick - 56.0 * this.fovKickVel;
      this.fovKickVel += fovAcc * sdt;
      this.fovKick = clamp(this.fovKick + this.fovKickVel * sdt, 0.0, 1.6);

      const ixAcc = -144 * this.inertiaX - 24.0 * this.inertiaXVel;
      this.inertiaXVel += ixAcc * sdt;
      this.inertiaX = clamp(this.inertiaX + this.inertiaXVel * sdt, -0.016, 0.016);

      const izAcc = -144 * this.inertiaZ - 24.0 * this.inertiaZVel;
      this.inertiaZVel += izAcc * sdt;
      this.inertiaZ = clamp(this.inertiaZ + this.inertiaZVel * sdt, -0.016, 0.016);
    }

    this.drawProgress = Math.min(1, this.drawProgress + dt / Math.max(0.20, this.drawDuration || 0.36));
    this.silencerAnim = Math.max(0, this.silencerAnim - dt * 1.45);
    this.slideKick = Math.max(0, this.slideKick - dt * 12.5);
    if (this.boltDelay > 0) {
      this.boltDelay -= dt;
      if (this.boltDelay <= 0) this.boltCycle = 1.0;
    } else {
      this.boltCycle = Math.max(0, this.boltCycle - dt * 0.92);
    }
    this.pumpCycle = Math.max(0, this.pumpCycle - dt * 2.0);

    // Mechanical weapon parts: slide blowback, bolt carrier, sniper bolt cycle, shotgun pump
    if (ud.slide) {
      ud.slide.position.z = this.slideKick * 0.048;
    }
    if (ud.bolt && this.currentId !== 'awp' && this.currentId !== 'scout') {
      ud.bolt.position.z = this.slideKick * 0.068;
    }
    if (ud.bolt && (this.currentId === 'awp' || this.currentId === 'scout')) {
      if (this.boltCycle > 0) {
        const p = 1 - this.boltCycle;
        const lift = p < 0.75 ? Math.sin(Math.min(1, p / 0.75) * Math.PI) : 0;
        const pull = (p > 0.2 && p < 0.7) ? Math.sin(((p - 0.2) / 0.5) * Math.PI) : 0;
        ud.bolt.rotation.z = lift * 0.75;
        ud.bolt.position.z = pull * 0.085;
      } else {
        ud.bolt.rotation.z = 0;
        ud.bolt.position.z = 0;
      }
    }
    if (ud.pump) {
      if (this.pumpCycle > 0 && this.pumpCycle < 0.78) {
        ud.pump.position.z = Math.sin((this.pumpCycle / 0.78) * Math.PI) * 0.095;
      } else {
        ud.pump.position.z = 0;
      }
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Update post-burst barrel heat/smoke wisps (zero allocations!)
    this._lastFireAge += dt;
    if (this._lastFireAge > 0.46) this.rapidShotCount = 0;
    if (this.burstHeat > 0) {
      this.burstHeat = Math.max(0, this.burstHeat - dt * (this._lastFireAge > 0.25 ? 0.36 : 0.09));
    }
    if (this.burstHeat > 0.02 && ud.muzzlePos) {
      this.barrelWispGroup.visible = true;
      const windX = -(this.swayX + this.flickLagX) * 1.35 - this.strafeTilt * 0.75;
      const wispAlphaScale = 1.0 - adsT * 0.60;
      for (let i = 0; i < this.barrelWisps.length; i++) {
        const w = this.barrelWisps[i];
        w.phase = (w.phase + dt * w.speed) % 1.0;
        const p = w.phase;
        const alpha = Math.sin(p * Math.PI) * Math.pow(1 - p, 0.55) * this.burstHeat * 0.24 * wispAlphaScale;
        if (alpha > 0.008) {
          w.sprite.visible = true;
          w.mat.opacity = alpha;
          const riseY = 0.012 + p * 0.135;
          const curlX = Math.sin(timeSec * 2.8 + w.swirlPhase + p * 4.2) * 0.016 * p + windX * p;
          const driftZ = p * 0.024;
          w.sprite.position.set(curlX, riseY, driftZ);
          const sc = w.baseScale * (0.65 + p * 2.15);
          w.sprite.scale.set(sc, sc, 1);
        } else {
          w.sprite.visible = false;
        }
      }
    } else if (this.barrelWispGroup.visible) {
      this.barrelWispGroup.visible = false;
      for (let i = 0; i < this.barrelWisps.length; i++) {
        this.barrelWisps[i].sprite.visible = false;
        this.barrelWisps[i].mat.opacity = 0;
      }
    }

    // Update CS2 Weapon Inspect pose (smooth roll/yaw/tilt showcase, instant smooth cancel on combat/ADS)
    let tIPx = 0, tIPy = 0, tIPz = 0, tIRx = 0, tIRy = 0, tIRz = 0;
    let targetInspectBlend = 0;
    if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
      const t = 1 - this.inspectTimer / this.inspectDuration;
      const env = smoothstep(0.0, 0.16, t) * (1 - smoothstep(0.80, 1.0, t));
      const flip = smoothstep(0.42, 0.64, t);
      const drift = Math.sin(t * Math.PI * 3.0) * 0.014;
      const isCompact = this.currentId === 'usp' || this.currentId === 'glock18' || this.currentId === 'deagle' || this.currentId === 'knife';
      const isUtil = this.currentId === 'hegrenade' || this.currentId === 'flashbang' || this.currentId === 'smokegrenade' || this.currentId === 'c4';
      targetInspectBlend = env;

      if (isUtil) {
        tIPx = (-0.038 + flip * 0.020) * env;
        tIPy = (0.044 + Math.sin(t * Math.PI) * 0.012) * env;
        tIPz = 0.044 * env;
        tIRx = (0.20 - flip * 0.22 + drift) * env;
        tIRy = (0.42 - flip * 0.84) * env;
        tIRz = (-0.28 + flip * 0.56) * env;
      } else if (isCompact) {
        tIPx = (-0.056 + flip * 0.024) * env;
        tIPy = (0.040 + Math.sin(t * Math.PI) * 0.015) * env;
        tIPz = 0.052 * env;
        tIRx = (0.18 - flip * 0.28 + drift) * env;
        tIRy = (0.56 - flip * 0.34 + drift * 0.7) * env;
        tIRz = (-0.44 + flip * 0.88) * env;
      } else {
        tIPx = (-0.068 + flip * 0.028) * env;
        tIPy = (0.035 + Math.sin(t * Math.PI) * 0.014) * env;
        tIPz = (0.042 + flip * 0.014) * env;
        tIRx = (0.14 - flip * 0.24 + drift) * env;
        tIRy = (0.46 - flip * 0.26 + drift * 0.8) * env;
        tIRz = (-0.36 + flip * 0.72) * env;
      }
    }
    const inspectLambda = this.inspectTimer > 0 ? 13.5 : (rawAds > 0.02 ? 36.0 : 28.0);
    const ip = this.inspectPose;
    this.inspectBlend = damp(this.inspectBlend, targetInspectBlend, inspectLambda, dt);
    ip.px = damp(ip.px, tIPx, inspectLambda, dt);
    ip.py = damp(ip.py, tIPy, inspectLambda, dt);
    ip.pz = damp(ip.pz, tIPz, inspectLambda, dt);
    ip.rx = damp(ip.rx, tIRx, inspectLambda, dt);
    ip.ry = damp(ip.ry, tIRy, inspectLambda, dt);
    ip.rz = damp(ip.rz, tIRz, inspectLambda, dt);

    // Update CS2 3-Mode Grenade Pin-Pull Pose + Tension Micro-Tremor + Crisp Release Snap
    const isGrenade = this.currentId === 'hegrenade' || this.currentId === 'flashbang' || this.currentId === 'smokegrenade';
    const pinTarget = (isGrenade && this.grenadePinActive) ? 1.0 : 0.0;
    this.grenadePinBlend = damp(this.grenadePinBlend, pinTarget, pinTarget > 0 ? 12.5 : 22.0, dt);
    if (this.grenadeReleaseSnap > 0) {
      this.grenadeReleaseSnap = Math.max(0, this.grenadeReleaseSnap - dt * 4.8);
    }
    let tGPx = 0, tGPy = 0, tGPz = 0, tGRx = 0, tGRy = 0, tGRz = 0;
    if (isGrenade && this.grenadePinBlend > 0.005) {
      const b = this.grenadePinBlend;
      const tremorAmt = Math.max(0, (b - 0.35) / 0.65) * 0.0017;
      const trX = Math.sin(timeSec * 31.0) * tremorAmt;
      const trY = Math.cos(timeSec * 39.0) * tremorAmt;
      if (this.grenadePinMode === 'short') {
        tGPx = -0.016 * b + trX; tGPy = -0.088 * b + trY; tGPz = 0.062 * b;
        tGRx = -0.38 * b;        tGRy =  0.22 * b;        tGRz = 0.36 * b;
      } else if (this.grenadePinMode === 'mid') {
        tGPx = -0.024 * b + trX; tGPy =  0.020 * b + trY; tGPz = 0.078 * b;
        tGRx =  0.16 * b;        tGRy =  0.14 * b;        tGRz = 0.12 * b;
      } else {
        tGPx =  0.066 * b + trX; tGPy =  0.072 * b + trY; tGPz = 0.115 * b;
        tGRx =  0.34 * b;        tGRy = -0.24 * b;        tGRz = -0.22 * b;
      }
    }
    const pinLambda = pinTarget > 0 ? 14.0 : 24.0;
    const pp = this.pinPose;
    pp.px = damp(pp.px, tGPx, pinLambda, dt);
    pp.py = damp(pp.py, tGPy, pinLambda, dt);
    pp.pz = damp(pp.pz, tGPz, pinLambda, dt);
    pp.rx = damp(pp.rx, tGRx, pinLambda, dt);
    pp.ry = damp(pp.ry, tGRy, pinLambda, dt);
    pp.rz = damp(pp.rz, tGRz, pinLambda, dt);

    let snapPy = 0, snapPz = 0, snapRx = 0;
    if (isGrenade && this.grenadeReleaseSnap > 0.001) {
      const s = Math.sin(this.grenadeReleaseSnap * Math.PI);
      if (this.grenadeReleaseMode === 'short') {
        snapPy = s * 0.075; snapPz = -s * 0.13; snapRx = s * 0.30;
      } else {
        snapPy = -s * 0.042; snapPz = -s * 0.16; snapRx = -s * 0.36;
      }
    }

    const targetBob = onGround ? Math.min(1, moveSpeed / 5.8) : 0;
    this.bobBlend = damp(this.bobBlend, targetBob, 9.0, dt);
    this.bobPhase += dt * (this.bobBlend > 0.08 ? (7.8 + this.bobBlend * 2.4) : 1.7);
    const bobX = Math.cos(this.bobPhase * 0.5) * 0.010 * this.bobBlend;
    const bobY = Math.abs(Math.sin(this.bobPhase * 0.5)) * -0.012 * this.bobBlend;

    // Smoothly interpolate hip-fire -> pixel-accurate ADS pose, attenuating sway/bob/tilt cleanly!
    // Attenuate visual ADS slightly during silencer screw-on or reload tilt so animations never clip camera near-plane
    const animMask = (1.0 - Math.sin(this.silencerAnim * Math.PI) * 0.75) * (this.isReloading ? 0.15 : 1.0);
    const visAdsT = adsT * animMask;
    const base = ud.basePos;
    const baseRot = ud.baseRot;
    const adsPos = ud.adsPos;
    const hipWeight = 1.0 - visAdsT;
    const adsMotionScale = 1.0 - visAdsT * 0.80;
    const adsPunchScale  = 1.0 - visAdsT * 0.72;

    const anchorX = adsPos ? (base.x * hipWeight + adsPos.x * visAdsT) : base.x;
    const anchorY = adsPos ? (base.y * hipWeight + adsPos.y * visAdsT) : base.y;
    const anchorZ = adsPos ? (base.z * hipWeight + adsPos.z * visAdsT) : base.z;
    const anchorRx = baseRot.x * hipWeight;
    const anchorRy = baseRot.y * hipWeight;
    const anchorRz = baseRot.z * hipWeight;

    const punchPitchRad = this.camPunchPitch * DEG2RAD * adsPunchScale;
    const punchYawRad   = this.camPunchYaw * DEG2RAD * adsPunchScale;

    let px = anchorX + (bobX + this.swayX + this.flickLagX * 0.50 + this.inertiaX) * adsMotionScale + ip.px * hipWeight + pp.px;
    let py = anchorY + (bobY + this.swayY + this.flickLagY * 0.45 - this.jumpPos) * adsMotionScale - punchPitchRad * 0.10 + ip.py * hipWeight + pp.py + snapPy;
    let pz = anchorZ + this.recoilZ + this.inertiaZ * adsMotionScale + punchPitchRad * 0.14 + ip.pz * hipWeight + pp.pz + snapPz;
    let rx = anchorRx + this.recoilPitch + (-this.jumpPos * 0.7 + this.flickLagY * 0.58) * adsMotionScale + punchPitchRad * 0.28 + ip.rx * hipWeight + pp.rx + snapRx;
    let ry = anchorRy + (this.swayX * 0.80 + this.flickLagX * 0.70) * adsMotionScale + this.recoilYaw - punchYawRad * 0.36 + ip.ry * hipWeight + pp.ry;
    let rz = anchorRz + (this.strafeTilt + this.inertiaX * 1.10 - this.flickLagX * 0.85) * adsMotionScale - this.crouchCant * hipWeight + this.recoilRoll - punchYawRad * 0.22 + ip.rz * hipWeight + pp.rz;

    if (this.drawProgress < 1) {
      const e = 1 - Math.pow(1 - this.drawProgress, 3);
      py -= (1 - e) * 0.22;
      rx -= (1 - e) * 0.42;
    }

    if (this.isReloading) {
      this.reloadProgress += dt / (this.reloadDuration || 2.4);
      if (this.reloadProgress >= 1) {
        this.isReloading = false;
        this.reloadProgress = 0;
        if (ud.mag) { ud.mag.position.y = ud.magRestY ?? 0; ud.mag.visible = true; }
        if (ud.leftArm) {
          if (ud.leftArmRest) ud.leftArm.position.copy(ud.leftArmRest);
          else ud.leftArm.position.set(0, 0, 0);
        }
      } else {
        const p = this.reloadProgress;
        let tilt = 0, magOff = 0, armX = 0, armY = 0, armZ = 0, rack = 0;
        if (p < 0.20) {
          const t = p / 0.20;
          tilt = t; armX = t * 0.04; armY = -t * 0.05; armZ = t * 0.14;
        } else if (p < 0.50) {
          const t = (p - 0.20) / 0.30;
          tilt = 1.0; magOff = -t * 0.22; armX = 0.04; armY = -0.05 - t * 0.14; armZ = 0.14;
        } else if (p < 0.78) {
          const t = (p - 0.50) / 0.28;
          tilt = 1.0; magOff = -(1 - t) * 0.22; armX = 0.04; armY = -0.19 + t * 0.15; armZ = 0.14;
          if (t > 0.85) py += 0.014;
        } else {
          const t = (p - 0.78) / 0.22;
          tilt = 1 - t; rack = Math.sin(t * Math.PI);
          armX = (1 - t) * 0.05; armY = rack * 0.04; armZ = (1 - t) * 0.16;
        }
        py -= tilt * 0.065; rx -= tilt * 0.22; rz += tilt * 0.48; ry += tilt * 0.14;
        if (ud.mag) {
          ud.mag.position.y = (ud.magRestY ?? 0) + magOff;
          ud.mag.visible = magOff > -0.20;
        }
        if (ud.leftArm) {
          if (ud.leftArmRest) ud.leftArm.position.set(ud.leftArmRest.x + armX, ud.leftArmRest.y + armY, ud.leftArmRest.z + armZ);
          else ud.leftArm.position.set(armX, armY, armZ);
        }
        if (ud.bolt && rack > 0) ud.bolt.position.z = rack * 0.075;
        if (ud.slide && rack > 0) ud.slide.position.z = rack * 0.055;
      }
    } else {
      if (ud.mag) { ud.mag.position.y = ud.magRestY ?? 0; ud.mag.visible = true; }
      if (ud.leftArm) {
        if (ud.leftArmRest) ud.leftArm.position.copy(ud.leftArmRest);
        else ud.leftArm.position.set(0, 0, 0);
      }
    }

    // Axial Silencer Screw-On Twist Animation (spins around cylinder axis Y along barrel!)
    if (this.silencerAnim > 0) {
      const s = Math.sin(this.silencerAnim * Math.PI);
      py -= s * 0.045;
      ry += s * 0.30;
      rx += s * 0.12;
      if (ud.silencerCyl && ud.silencer?.visible) {
        ud.silencerCyl.rotation.y = this.silencerAnim * Math.PI * 6;
        ud.silencerCyl.position.y = -this.silencerAnim * 0.055;
      }
    } else if (ud.silencerCyl) {
      ud.silencerCyl.rotation.y = 0;
      ud.silencerCyl.position.y = 0;
    }

    if (this.knifeSwing > 0) {
      this.knifeSwing = Math.max(0, this.knifeSwing - dt * (this.knifeAlt ? 2.4 : 4.2));
      const s = Math.sin(this.knifeSwing * Math.PI);
      if (this.knifeAlt) { pz -= s * 0.26; rx -= s * 0.28; }
      else { px -= s * 0.28; pz -= s * 0.12; ry += s * 0.95; rz += s * 0.65; }
    }

    if (ud.led) {
      ud.led.visible = Math.floor(timeSec * 3) % 2 === 0;
    }

    this.currentGroup.position.set(px, py, pz);
    this.currentGroup.rotation.set(rx, ry, rz);
  }
}

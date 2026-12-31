// BattleBit Remastered × CS2 Actors, Rigid-Body Tactical Soldiers, World Weapons, Grenades, Smokes, Destruction Debris, C4 & VFX
import * as THREE from '../vendor/three.module.min.js';
import { TEAMS, WEAPONS, ECONOMY } from './constants.js';
import { createSculptedWeapon, disposeWeaponGeometries } from './weapon_meshes.js';
import { CharacterAnimController } from './character_anim.js';

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();
const _tmpVecD = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _smokeOrigin = new THREE.Vector3(0, 0.4, 0);

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createShadedSmokePuffGeo() {
  // Indexed low-poly sphere (~180 tris) with C-infinity smooth analytical normals & sunlit-top / cool-shadowed-base vertex colors
  // (ZERO flat-faceted origami triangles, ZERO UV-seam creases!)
  const geo = new THREE.SphereGeometry(1.0, 12, 9);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i), uy = pos.getY(i), uz = pos.getZ(i);
    const a = ux * 2.6 + uy * 2.1;
    const b = uz * 2.5 - uy * 1.5;
    const sinA = Math.sin(a), cosA = Math.cos(a);
    const sinB = Math.sin(b), cosB = Math.cos(b);
    const amp = 0.085;
    const bump = 1.0 + amp * sinA * cosB;
    pos.setXYZ(i, ux * bump, uy * bump, uz * bump);

    // Smooth analytical surface normal from gentle organic bump gradient (completely smooth across all seams)
    const dbx = amp * 2.6 * cosA * cosB;
    const dby = amp * (2.1 * cosA * cosB + 1.5 * sinA * sinB);
    const dbz = amp * (-2.5 * sinA * sinB);
    let nx = ux - dbx * 0.35;
    let ny = uy - dby * 0.35;
    let nz = uz - dbz * 0.35;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i, nx / nLen, ny / nLen, nz / nLen);

    // Soft vertical volumetric self-shading: warm lit crown -> neutral body -> cool shadowed underside
    const h = clamp(uy * 0.5 + 0.5, 0, 1);
    const hs = h * h * (3 - 2 * h);
    colors[i * 3]     = 0.55 + hs * 0.38;
    colors[i * 3 + 1] = 0.61 + hs * 0.34;
    colors[i * 3 + 2] = 0.67 + hs * 0.27;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  norm.needsUpdate = true;
  pos.needsUpdate = true;
  return geo;
}

function createBloodDecalTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  // Core organic arterial splatter
  const blobs = [
    [64, 64, 24, 21, 0.2, 0.92],
    [52, 56, 15, 11, -0.5, 0.85],
    [77, 68, 16, 12, 0.4, 0.84],
    [60, 78, 13, 10, 0.8, 0.78],
    [72, 49, 11, 8, -0.3, 0.75],
    [40, 72, 8, 6, 0.3, 0.72],
    [89, 54, 7, 5, -0.6, 0.68],
    [50, 40, 6, 4, 0.5, 0.65],
    [84, 84, 6, 5, 0.1, 0.64],
    [34, 52, 4, 3, -0.2, 0.62],
    [95, 72, 4, 3, 0.4, 0.58],
    [66, 96, 5, 4, 0.2, 0.55]
  ];
  for (const [x, y, rx, ry, rot, a] of blobs) {
    const grad = ctx.createRadialGradient(x, y, 1, x, y, Math.max(rx, ry));
    grad.addColorStop(0.0, `rgba(92, 6, 8, ${a})`);
    grad.addColorStop(0.62, `rgba(128, 10, 12, ${a * 0.88})`);
    grad.addColorStop(1.0, 'rgba(85, 6, 8, 0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTracerTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 64;
  const ctx = c.getContext('2d');
  // Canvas y=0 maps to UV v=1 (bright leading tip), y=64 maps to UV v=0 (fading tail)
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0.00, 'rgba(255, 255, 240, 0.0)');
  g.addColorStop(0.08, 'rgba(255, 252, 224, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 220, 130, 0.88)');
  g.addColorStop(0.65, 'rgba(255, 168, 64, 0.36)');
  g.addColorStop(1.00, 'rgba(255, 130, 30, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTaperedTracerGeo() {
  // Unit-length sleek tapered streak: tip at z=0 (r=0.014, v=1), fine tail at z=-1 (r=0.002, v=0)
  const geo = new THREE.CylinderGeometry(0.014, 0.002, 1.0, 4, 1, true);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -0.5);
  return geo;
}

export class Actor {
  constructor(id, name, team, isPlayer = false, classIndex = 0) {
    this.id = id;
    this.name = name;
    this.team = team;
    this.isPlayer = isPlayer;
    this.classIndex = classIndex;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = true;
    this.crouching = false;
    this.walking = false;
    this.eyeHeight = 1.62;

    this.alive = true;
    this.hp = 100;
    this.armor = 0;
    this.hasHelmet = false;
    this.hasDefuseKit = false;
    this.money = ECONOMY.START_MONEY;
    this.kills = 0;
    this.deaths = 0;
    this.ping = isPlayer ? 5 : (12 + Math.floor(Math.random() * 32));

    this.inventory = {
      primary: null,
      pistol: null,
      knife: { id: 'knife', clip: 0, reserve: 0 },
      grenades: [],
      hasC4: false
    };
    this.activeSlot = 2;
    this.activeGrenadeIdx = 0;
    this.lastSlot = 3;
    this.lastBuyList = [];

    this.nextFireTime = 0;
    this.reloading = false;
    this.reloadEndTime = 0;
    this.drawEndTime = 0;
    this.zoomLevel = 0;
    this.adsActive = false;
    this.adsBlend = 0;
    this.adsTime = 0;
    this.currentFov = 78;
    this.shotsFired = 0;
    this.lastShotTime = 0;
    this.decreaseShotsTimer = 0;
    this.accuracy = 0.2;
    this.punchAngle = { x: 0, y: 0 }; // GoldSrc punchangle in degrees (x = up pitch, y = yaw kick)
    this.recoilDir = 1;               // ReGameDLL m_iDirection
    this.tagSlowTimer = 0;
    this.landingSlowTimer = 0;
    this.landDip = 0;
    this.scopeRezoomTimer = 0;
    this.savedZoomLevel = 0;
    this.hitFlinch = 0;
    this.hitFlinchHead = false;
    this.deathDir = new THREE.Vector3(0, 0, 1);

    this.flashBlind = 0;
    this.stepTimer = 0;
    this.spottedTimer = 0;
    this.planting = false;
    this.plantProgress = 0;
    this.defusing = false;
    this.defuseProgress = 0;
    this.deathTimer = 0;
    this.muzzleFlashTimer = 0;

    this.mesh = null;
    this.animController = null;
    this.hitboxes = [];
    this.animPhase = 0;
    this._builtWeaponId = null;
    this._wasCrouching = false;
    this.burstQueue = 0;
    this.burstNextTime = 0;
    this.grenadeHolding = null;     // null | 'far' | 'mid' | 'short' (CS2 3-mode grenade pin-pull)
    this.pendingThrowMode = null;   // Optional throw mode override for bots/scripts ('far' | 'mid' | 'short')
  }

  getActiveWeaponState() {
    if (this.activeSlot === 1 && this.inventory.primary) return this.inventory.primary;
    if (this.activeSlot === 2 && this.inventory.pistol) return this.inventory.pistol;
    if (this.activeSlot === 3) return this.inventory.knife;
    if (this.activeSlot === 4 && this.inventory.grenades.length > 0) {
      const idx = this.activeGrenadeIdx % this.inventory.grenades.length;
      return { id: this.inventory.grenades[idx], clip: 1, reserve: 0 };
    }
    if (this.activeSlot === 5 && this.inventory.hasC4) {
      return { id: 'c4', clip: 1, reserve: 0 };
    }
    return this.inventory.knife;
  }

  getActiveWeaponDef() {
    const st = this.getActiveWeaponState();
    return WEAPONS[st.id] || WEAPONS.knife;
  }

  giveWeapon(weaponId, autoEquip = false) {
    const def = WEAPONS[weaponId];
    if (!def) return false;
    if (def.slot === 1) {
      this.inventory.primary = { id: weaponId, clip: def.clipSize, reserve: def.maxReserve, silenced: false, burstMode: false };
      if (autoEquip) this.switchSlot(1);
      return true;
    }
    if (def.slot === 2) {
      this.inventory.pistol = { id: weaponId, clip: def.clipSize, reserve: def.maxReserve, silenced: false, burstMode: false };
      if (autoEquip) this.switchSlot(2);
      return true;
    }
    if (def.slot === 4) {
      const count = this.inventory.grenades.filter(g => g === weaponId).length;
      if (count >= (def.maxCarry || 1)) return false;
      this.inventory.grenades.push(weaponId);
      return true;
    }
    if (def.slot === 5) {
      this.inventory.hasC4 = true;
      return true;
    }
    return false;
  }

  switchSlot(slot, nowSec = 0) {
    if (slot === 1 && !this.inventory.primary) return false;
    if (slot === 2 && !this.inventory.pistol) return false;
    if (slot === 4) {
      if (this.inventory.grenades.length === 0) return false;
      if (this.activeSlot === 4) {
        if (this.inventory.grenades.length <= 1) return false;
        this.activeGrenadeIdx = (this.activeGrenadeIdx + 1) % this.inventory.grenades.length;
      } else {
        this.activeGrenadeIdx = 0;
      }
    } else if (slot === this.activeSlot) {
      // Pressing the currently equipped non-grenade slot must NOT cancel reload or replay draw!
      return false;
    }
    if (slot === 5 && !this.inventory.hasC4) return false;

    if (slot !== this.activeSlot) {
      // Only save lastSlot if previous slot still has a valid item (prevents dead Q key!)
      const prevValid =
        (this.activeSlot === 1 && !!this.inventory.primary) ||
        (this.activeSlot === 2 && !!this.inventory.pistol) ||
        (this.activeSlot === 3) ||
        (this.activeSlot === 4 && this.inventory.grenades.length > 0) ||
        (this.activeSlot === 5 && this.inventory.hasC4);
      if (prevValid) this.lastSlot = this.activeSlot;
      this.activeSlot = slot;
    }
    this.reloading = false;
    this.zoomLevel = 0;
    this.adsActive = false;
    this.adsBlend = 0;
    this.adsTime = 0;
    this.savedZoomLevel = 0;
    this.scopeRezoomTimer = 0;
    this.burstQueue = 0;
    this.grenadeHolding = null;
    this.pendingThrowMode = null;
    this.nextFireTime = 0; // Reset shared fire cooldown so AWP -> Deagle/Knife fires right after drawTime!
    this.shotsFired = 0;
    this.punchAngle.x = 0;
    this.punchAngle.y = 0;
    const def = this.getActiveWeaponDef();
    this.accuracy = def.baseAccuracy ?? 0.2;
    this.drawEndTime = nowSec + (def.drawTime || 0.45);
    return true;
  }

  getBestFallbackSlot(excludeSlot = -1) {
    if (excludeSlot !== 1 && this.inventory.primary) return 1;
    if (excludeSlot !== 2 && this.inventory.pistol) return 2;
    return 3;
  }

  refillAmmo() {
    if (this.inventory.primary) {
      const d = WEAPONS[this.inventory.primary.id];
      this.inventory.primary.clip = d.clipSize;
      this.inventory.primary.reserve = d.maxReserve;
    }
    if (this.inventory.pistol) {
      const d = WEAPONS[this.inventory.pistol.id];
      this.inventory.pistol.clip = d.clipSize;
      this.inventory.pistol.reserve = d.maxReserve;
    }
  }

  resetForRound(spawn, keepGear = false) {
    this.pos.set(spawn.x, spawn.y, spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = spawn.yaw || 0;
    this.pitch = 0;
    this.alive = true;
    this.hp = 100;
    this.onGround = true;
    this.crouching = false;
    this._wasCrouching = false;
    this.walking = false;
    this.eyeHeight = 1.62;
    this.reloading = false;
    this.zoomLevel = 0;
    this.adsActive = false;
    this.adsBlend = 0;
    this.adsTime = 0;
    this.currentFov = 78;
    this.savedZoomLevel = 0;
    this.scopeRezoomTimer = 0;
    this.burstQueue = 0;
    this.grenadeHolding = null;
    this.pendingThrowMode = null;
    this.nextFireTime = 0;
    this.shotsFired = 0;
    this.decreaseShotsTimer = 0;
    this.punchAngle = { x: 0, y: 0 };
    this.recoilDir = 1;
    this.tagSlowTimer = 0;
    this.landingSlowTimer = 0;
    this.landDip = 0;
    this.hitFlinch = 0;
    this.hitFlinchHead = false;
    this.muzzleFlashTimer = 0;
    this.spottedTimer = 0;
    this.flashBlind = 0;
    this.planting = false;
    this.plantProgress = 0;
    this.defusing = false;
    this.defuseProgress = 0;
    this.deathTimer = 0;
    this.inventory.hasC4 = false;

    if (!keepGear) {
      this.armor = 0;
      this.hasHelmet = false;
      this.hasDefuseKit = false;
      this.inventory.primary = null;
      this.inventory.grenades = [];
      this.giveWeapon(this.team === TEAMS.CT ? 'usp' : 'glock18', false);
    } else {
      if (!this.inventory.pistol) {
        this.giveWeapon(this.team === TEAMS.CT ? 'usp' : 'glock18', false);
      }
      this.refillAmmo();
    }

    this.activeSlot = this.inventory.primary ? 1 : 2;
    this.lastSlot = this.inventory.primary ? 2 : 3;
    this.accuracy = this.getActiveWeaponDef().baseAccuracy ?? 0.2;

    if (this.mesh) {
      this.mesh.rotation.x = 0;
      this.mesh.rotation.z = 0;
      this.mesh.position.copy(this.pos);
      if (this.animController) {
        this.mesh.visible = true; // Keep root active so 1P player hitboxes stay live!
        this.animController.resetPose();
        this.animController.setVisualsVisible(!this.isPlayer);
      } else {
        this.mesh.visible = !this.isPlayer;
      }
      this.updateWeaponVisual();
    }
  }

  buildMesh(scene, packLoader = null, assetManager = null) {
    if (this.animController) {
      this.animController.dispose();
      if (this.mesh && this.mesh.parent) this.mesh.parent.remove(this.mesh);
    }
    const nativeMdl = packLoader ? packLoader.buildNativePlayerMesh(this.team, this.classIndex) : null;
    this.animController = new CharacterAnimController(this, assetManager);
    this.mesh = this.animController.root;
    this.hitboxes = this.animController.hitboxes;
    this.mesh.visible = true; // Keep root active so 1P player hitboxes stay live!
    if (nativeMdl) {
      this.animController.setVisualsVisible(false);
      this.mesh.add(nativeMdl);
      this.mesh.userData.isNativeMdl = true;
    } else {
      this.animController.setVisualsVisible(!this.isPlayer);
    }
    scene.add(this.mesh);
    this.updateWeaponVisual();
  }

  updateWeaponVisual() {
    if (!this.mesh || !this.animController) return;
    this.animController.updateWeaponVisual();
  }

  triggerFireAnim(strength = 1.0) {
    if (this.animController) this.animController.triggerFire(strength);
  }

  triggerThrowAnim() {
    if (this.animController) this.animController.triggerThrow();
  }

  triggerHitFlinch(isHead, hitDir) {
    this.hitFlinch = 1.0;
    this.hitFlinchHead = !!isHead;
    if (this.animController) this.animController.triggerHitFlinch(isHead, hitDir);
  }

  updateMesh(dt, allowPlayerVisuals = false) {
    if (!this.mesh || !this.animController) return;
    const visualsHidden = (this.isPlayer && !allowPlayerVisuals) || !!this.mesh.userData.isNativeMdl;
    this.animController.setVisualsVisible(!visualsHidden);
    this.animController.update(dt, visualsHidden);
  }
}

// =========================================================================
// WorldManager: Decals, Tracers, Blood, Grenades, Smokes, Planted C4, Drops
// =========================================================================
export class WorldManager {
  constructor(scene, sound, textureLib = null, assetManager = null) {
    this.scene = scene;
    this.sound = sound;
    this.tex = textureLib;
    this.assets = assetManager;
    this.decals = [];
    this.particles = [];
    this.shells = [];
    this.tracers = [];
    this.grenades = [];
    this.smokes = [];
    this.droppedWeapons = [];
    this.plantedC4 = null;
    this._lastColliders = null;

    this.shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6);
    this.shellGeo.rotateZ(Math.PI / 2);
    this.brassShellMat = new THREE.MeshStandardMaterial({ color: 0xdcb44c, metalness: 0.92, roughness: 0.24 });
    this.redShellMat = new THREE.MeshStandardMaterial({ color: 0xb82222, metalness: 0.25, roughness: 0.45 });

    const dc = document.createElement('canvas');
    dc.width = 64; dc.height = 64;
    const dctx = dc.getContext('2d');
    const g = dctx.createRadialGradient(32, 32, 3, 32, 32, 28);
    g.addColorStop(0.0, 'rgba(8,8,8,1)');
    g.addColorStop(0.32, 'rgba(20,18,16,0.95)');
    g.addColorStop(0.65, 'rgba(55,48,40,0.45)');
    g.addColorStop(1.0, 'rgba(55,48,40,0)');
    dctx.fillStyle = g;
    dctx.fillRect(0, 0, 64, 64);
    const decalTex = new THREE.CanvasTexture(dc);

    this.decalGeo = new THREE.PlaneGeometry(0.14, 0.14);
    this.decalMat = new THREE.MeshBasicMaterial({
      map: decalTex, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2
    });
    // Pre-allocated bullet decal ring pool (90 reusable meshes -> ZERO per-shot allocations!)
    this.bulletDecalPool = [];
    this._bulletDecalCursor = 0;
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(this.decalGeo, this.decalMat);
      m.visible = false;
      m.frustumCulled = false;
      this.bulletDecalPool.push(m);
    }
    this.decals = this.bulletDecalPool;

    // Pooled Wall/Floor Blood Decals (shared geometry/texture/material -> ZERO per-hit allocs or VRAM leaks!)
    this.bloodDecalGeo = new THREE.PlaneGeometry(0.62, 0.62);
    this.bloodDecalTex = createBloodDecalTexture();
    this.bloodDecalMat = new THREE.MeshBasicMaterial({
      map: this.bloodDecalTex, transparent: true, opacity: 0.90, depthWrite: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3
    });
    this.bloodDecalPool = [];
    this._bloodDecalCursor = 0;
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(this.bloodDecalGeo, this.bloodDecalMat);
      m.visible = false;
      m.frustumCulled = false;
      this.bloodDecalPool.push(m);
    }

    this.bloodMat = new THREE.MeshStandardMaterial({
      color: 0x5c0608, roughness: 0.55, metalness: 0.04, envMapIntensity: 0.32
    });
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
    this.ricochetSparkMat = new THREE.MeshBasicMaterial({
      color: 0xfff3b5, transparent: true, opacity: 0.96,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    this.emberSparkMat = new THREE.MeshBasicMaterial({
      color: 0xff9b38, transparent: true, opacity: 0.90,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    this.stoneChipMat = new THREE.MeshStandardMaterial({ color: 0x9b8f7a, roughness: 0.92, envMapIntensity: 0.3 });
    this.woodChipMat = new THREE.MeshStandardMaterial({ color: 0x946637, roughness: 0.86, envMapIntensity: 0.28 });
    this.iceShardMat = new THREE.MeshStandardMaterial({ color: 0xd8f2ff, roughness: 0.25, metalness: 0.12, envMapIntensity: 0.95 });
    this.sandDustMat = new THREE.MeshLambertMaterial({ color: 0xdcc8a6, transparent: true, opacity: 0.36, depthWrite: false });
    this.stoneDustMat = new THREE.MeshLambertMaterial({ color: 0xbcb5aa, transparent: true, opacity: 0.34, depthWrite: false });
    this.sawdustMat = new THREE.MeshLambertMaterial({ color: 0xc29864, transparent: true, opacity: 0.32, depthWrite: false });
    this.snowSprayMat = new THREE.MeshLambertMaterial({ color: 0xf0f9ff, transparent: true, opacity: 0.48, depthWrite: false });
    this.fireMat = new THREE.MeshBasicMaterial({ color: 0xff9a2e });
    this.smokeDebrisMat = new THREE.MeshBasicMaterial({ color: 0x302c28 });

    // Pooled Tapered Bullet Tracer Streaks (ONE shared geometry + ONE shared additive material -> ZERO GC spikes!)
    this.tracerGeo = createTaperedTracerGeo();
    this.tracerTex = createTracerTexture();
    this.tracerMat = new THREE.MeshBasicMaterial({
      map: this.tracerTex, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    this.tracerPool = [];
    this._tracerCursor = 0;
    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.tracerPool.push({
        mesh,
        active: false,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        totalLen: 0,
        age: 0,
        duration: 0.08
      });
    }
    this.tracers = this.tracerPool;

    this.particleGeo = new THREE.BoxGeometry(0.055, 0.055, 0.055);
    this.splinterGeo = new THREE.BoxGeometry(0.016, 0.012, 0.072);
    this.dustPuffGeo = new THREE.SphereGeometry(0.075, 6, 5);
    this.bloodDropGeo = new THREE.OctahedronGeometry(0.020, 0);
    this.sparkStreakGeo = new THREE.BoxGeometry(0.015, 0.015, 0.17);
    this.smokePuffGeo = createShadedSmokePuffGeo();
    this.c4LedGeo = new THREE.SphereGeometry(0.025, 8, 8);
    this.c4LedMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });

    // Dedicated 72-slot BattleBit Destruction Debris Pool (wood planks, chunks, iron straps -> ZERO per-shatter allocs!)
    this.plankGeo = new THREE.BoxGeometry(0.42, 0.055, 0.14);
    this.chunkGeo = new THREE.BoxGeometry(0.16, 0.14, 0.16);
    this.debrisWoodMat = new THREE.MeshStandardMaterial({ color: 0xa07240, roughness: 0.90, metalness: 0.02, envMapIntensity: 0.28 });
    this.debrisDarkWoodMat = new THREE.MeshStandardMaterial({ color: 0x6b4a28, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.25 });
    this.debrisIronMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.58, metalness: 0.65, envMapIntensity: 0.55 });
    this.debrisPool = [];
    this._debrisCursor = 0;
    for (let i = 0; i < 72; i++) {
      const mesh = new THREE.Mesh(this.plankGeo, this.debrisWoodMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.debrisPool.push({
        mesh,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        active: false,
        life: 0,
        maxLife: 2.2,
        baseScaleX: 1.0,
        baseScaleY: 1.0,
        baseScaleZ: 1.0,
        halfH: 0.04,
        floorY: 0.0,
        settled: false
      });
    }

    // Pre-allocated pooled impact/blood/explosion particle ring (160 slots -> ZERO per-shot heap allocs!)
    this.particlePool = [];
    this._particleCursor = 0;
    for (let i = 0; i < 160; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, this.stoneChipMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.particlePool.push({
        mesh,
        vel: new THREE.Vector3(),
        active: false,
        life: 0,
        maxLife: 0.25,
        streak: false,
        shrink: false,
        puff: false,
        spin: false,
        drag: 0,
        baseScale: 1.0,
        gravity: 15
      });
    }
    this.particles = this.particlePool;
  }

  clearRoundObjects() {
    for (const d of this.bulletDecalPool) {
      d.visible = false;
      if (d.parent) this.scene.remove(d);
    }
    this._bulletDecalCursor = 0;
    for (const bd of this.bloodDecalPool) {
      bd.visible = false;
      if (bd.parent) this.scene.remove(bd);
    }
    this._bloodDecalCursor = 0;
    for (const p of this.particlePool) {
      p.active = false;
      p.mesh.visible = false;
      if (p.mesh.parent) this.scene.remove(p.mesh);
    }
    this._particleCursor = 0;
    for (const d of this.debrisPool) {
      d.active = false;
      d.mesh.visible = false;
      if (d.mesh.parent) this.scene.remove(d.mesh);
    }
    this._debrisCursor = 0;
    for (const sh of this.shells) this.scene.remove(sh.mesh);
    this.shells = [];
    for (const t of this.tracerPool) {
      t.active = false;
      t.mesh.visible = false;
      if (t.mesh.parent) this.scene.remove(t.mesh);
    }
    this._tracerCursor = 0;
    for (const g of this.grenades) {
      this.scene.remove(g.mesh);
      disposeWeaponGeometries(g.mesh);
    }
    this.grenades = [];
    for (const s of this.smokes) {
      this.scene.remove(s.group);
      if (s.sharedMat) s.sharedMat.dispose();
      if (s.holes) s.holes.length = 0;
    }
    this.smokes = [];
    for (const w of this.droppedWeapons) {
      this.scene.remove(w.mesh);
      disposeWeaponGeometries(w.mesh);
    }
    this.droppedWeapons = [];
    this.removePlantedC4();
  }

  dispose() {
    this.clearRoundObjects();
    this.shellGeo.dispose();
    this.brassShellMat.dispose();
    this.redShellMat.dispose();
    this.decalGeo.dispose();
    if (this.decalMat.map) this.decalMat.map.dispose();
    this.decalMat.dispose();
    this.bloodDecalGeo.dispose();
    this.bloodDecalTex.dispose();
    this.bloodDecalMat.dispose();
    this.bloodMat.dispose();
    this.sparkMat.dispose();
    this.ricochetSparkMat.dispose();
    this.emberSparkMat.dispose();
    this.stoneChipMat.dispose();
    this.woodChipMat.dispose();
    this.iceShardMat.dispose();
    this.sandDustMat.dispose();
    this.stoneDustMat.dispose();
    this.sawdustMat.dispose();
    this.snowSprayMat.dispose();
    this.fireMat.dispose();
    this.smokeDebrisMat.dispose();
    this.tracerGeo.dispose();
    this.tracerTex.dispose();
    this.tracerMat.dispose();
    this.particleGeo.dispose();
    this.splinterGeo.dispose();
    this.dustPuffGeo.dispose();
    this.bloodDropGeo.dispose();
    this.sparkStreakGeo.dispose();
    this.smokePuffGeo.dispose();
    this.c4LedGeo.dispose();
    this.c4LedMat.dispose();
    this.plankGeo.dispose();
    this.chunkGeo.dispose();
    this.debrisWoodMat.dispose();
    this.debrisDarkWoodMat.dispose();
    this.debrisIronMat.dispose();
  }

  _spawnPooledParticle(geo, mat, px, py, pz, vx, vy, vz, life, opts = null) {
    const slot = this.particlePool[this._particleCursor];
    this._particleCursor = (this._particleCursor + 1) % this.particlePool.length;
    const m = slot.mesh;
    if (m.geometry !== geo) m.geometry = geo;
    if (m.material !== mat) m.material = mat;
    m.position.set(px, py, pz);
    m.rotation.set(0, 0, 0);
    const baseScale = (opts && opts.baseScale !== undefined) ? opts.baseScale : 1.0;
    m.scale.setScalar(baseScale);
    m.visible = true;
    if (!m.parent) this.scene.add(m);

    slot.vel.set(vx, vy, vz);
    slot.active = true;
    slot.life = life;
    slot.maxLife = life;
    slot.streak = !!(opts && opts.streak);
    slot.shrink = !!(opts && opts.shrink);
    slot.puff = !!(opts && opts.puff);
    slot.spin = !!(opts && opts.spin);
    slot.drag = (opts && opts.drag !== undefined) ? opts.drag : 0;
    slot.baseScale = baseScale;
    slot.gravity = (opts && opts.gravity !== undefined) ? opts.gravity : 15;
    if (slot.spin) {
      m.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    }
    return slot;
  }

  spawnBulletDecal(point, normal, surface = 'stone') {
    const m = this.bulletDecalPool[this._bulletDecalCursor];
    this._bulletDecalCursor = (this._bulletDecalCursor + 1) % this.bulletDecalPool.length;
    _tmpVecA.copy(normal).normalize();
    const nx = _tmpVecA.x, ny = _tmpVecA.y, nz = _tmpVecA.z;
    m.position.copy(point).addScaledVector(_tmpVecA, 0.012);
    m.quaternion.setFromUnitVectors(_zAxis, _tmpVecA);
    m.rotateZ(Math.random() * Math.PI * 2);
    m.visible = true;
    if (!m.parent) this.scene.add(m);

    const ox = point.x + nx * 0.025;
    const oy = point.y + ny * 0.025;
    const oz = point.z + nz * 0.025;

    if (surface === 'wood') {
      // Crisp tumbling wood splinters + soft warm sawdust puff
      for (let i = 0; i < 5; i++) {
        const spd = 2.0 + Math.random() * 2.8;
        this._spawnPooledParticle(
          this.splinterGeo, this.woodChipMat,
          ox, oy, oz,
          nx * spd + (Math.random() - 0.5) * 3.0,
          ny * spd + 0.7 + Math.random() * 2.2,
          nz * spd + (Math.random() - 0.5) * 3.0,
          0.26 + Math.random() * 0.22,
          { spin: true, shrink: true, baseScale: 0.85 + Math.random() * 0.45, gravity: 14.5 }
        );
      }
      this._spawnPooledParticle(
        this.dustPuffGeo, this.sawdustMat,
        ox, oy, oz,
        nx * 0.9 + (Math.random() - 0.5) * 0.5,
        ny * 0.9 + 0.45,
        nz * 0.9 + (Math.random() - 0.5) * 0.5,
        0.34,
        { puff: true, drag: 3.4, baseScale: 1.0, gravity: -0.4 }
      );
      return;
    }

    if (surface === 'snow' || surface === 'ice') {
      // Crisp alpine snow spray mist + sparkling ice shards (no orange sparks on snow!)
      for (let i = 0; i < 3; i++) {
        const spd = 1.2 + Math.random() * 1.4;
        this._spawnPooledParticle(
          this.dustPuffGeo, this.snowSprayMat,
          ox, oy, oz,
          nx * spd + (Math.random() - 0.5) * 1.4,
          ny * spd + 0.55 + Math.random() * 0.9,
          nz * spd + (Math.random() - 0.5) * 1.4,
          0.32 + Math.random() * 0.14,
          { puff: true, drag: 3.6, baseScale: 1.05 + Math.random() * 0.45, gravity: 1.8 }
        );
      }
      for (let i = 0; i < 4; i++) {
        const spd = 2.4 + Math.random() * 3.0;
        this._spawnPooledParticle(
          this.bloodDropGeo, this.iceShardMat,
          ox, oy, oz,
          nx * spd + (Math.random() - 0.5) * 3.2,
          ny * spd + 1.0 + Math.random() * 2.4,
          nz * spd + (Math.random() - 0.5) * 3.2,
          0.26 + Math.random() * 0.18,
          { spin: true, shrink: true, baseScale: 0.75 + Math.random() * 0.55, gravity: 14.0 }
        );
      }
      return;
    }

    if (surface === 'metal') {
      // Brilliant high-velocity metallic ricochet sparks
      for (let i = 0; i < 8; i++) {
        const spd = 5.8 + Math.random() * 5.8;
        const nMult = 0.45 + Math.random() * 0.55;
        this._spawnPooledParticle(
          this.sparkStreakGeo, i % 3 === 0 ? this.emberSparkMat : this.ricochetSparkMat,
          ox, oy, oz,
          nx * spd * nMult + (Math.random() - 0.5) * spd * 1.15,
          ny * spd * nMult + Math.random() * spd * 0.85,
          nz * spd * nMult + (Math.random() - 0.5) * spd * 1.15,
          0.18 + Math.random() * 0.15,
          { streak: true, gravity: 12.5 }
        );
      }
      return;
    }

    // Default: sandstone / sand / stone / concrete -> warm dust puff + stone grit + subtle ricochet sparks
    const dustMat = surface === 'sand' ? this.sandDustMat : this.stoneDustMat;
    for (let i = 0; i < 2; i++) {
      const spd = 1.1 + Math.random() * 1.1;
      this._spawnPooledParticle(
        this.dustPuffGeo, dustMat,
        ox, oy, oz,
        nx * spd + (Math.random() - 0.5) * 1.1,
        ny * spd + 0.4 + Math.random() * 0.7,
        nz * spd + (Math.random() - 0.5) * 1.1,
        0.36 + Math.random() * 0.14,
        { puff: true, drag: 3.5, baseScale: 1.05 + Math.random() * 0.45, gravity: -0.3 }
      );
    }
    for (let i = 0; i < 2; i++) {
      const spd = 1.9 + Math.random() * 2.2;
      this._spawnPooledParticle(
        this.bloodDropGeo, this.stoneChipMat,
        ox, oy, oz,
        nx * spd + (Math.random() - 0.5) * 2.6,
        ny * spd + 0.6 + Math.random() * 2.0,
        nz * spd + (Math.random() - 0.5) * 2.6,
        0.24 + Math.random() * 0.18,
        { spin: true, shrink: true, baseScale: 0.75 + Math.random() * 0.45, gravity: 15.0 }
      );
    }
    for (let i = 0; i < 2; i++) {
      const spd = 4.4 + Math.random() * 3.8;
      const nMult = 0.45 + Math.random() * 0.55;
      this._spawnPooledParticle(
        this.sparkStreakGeo, i === 0 ? this.ricochetSparkMat : this.emberSparkMat,
        ox, oy, oz,
        nx * spd * nMult + (Math.random() - 0.5) * spd * 1.1,
        ny * spd * nMult + Math.random() * spd * 0.8,
        nz * spd * nMult + (Math.random() - 0.5) * spd * 1.1,
        0.13 + Math.random() * 0.11,
        { streak: true, gravity: 12.5 }
      );
    }
  }

  spawnBloodDecal(point, normal, scale = 1.0) {
    if (!point || !normal) return;
    const mesh = this.bloodDecalPool[this._bloodDecalCursor];
    this._bloodDecalCursor = (this._bloodDecalCursor + 1) % this.bloodDecalPool.length;
    _tmpVecA.copy(normal).normalize();
    mesh.position.copy(point).addScaledVector(_tmpVecA, 0.015);
    mesh.quaternion.setFromUnitVectors(_zAxis, _tmpVecA);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    const sc = scale * (0.85 + Math.random() * 0.42);
    mesh.scale.set(sc, sc, 1);
    mesh.visible = true;
    if (!mesh.parent) this.scene.add(mesh);
  }

  _projectBloodDecals(point, count, hitDir = null) {
    const colliders = this._lastColliders;
    const baseScale = count >= 14 ? 1.25 : (count >= 10 ? 1.0 : 0.82);

    // 1. Floor blood splatter beneath victim
    let floorY = 0;
    if (colliders) {
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.disabled) continue;
        if (point.x >= c.minX && point.x <= c.maxX && point.z >= c.minZ && point.z <= c.maxZ) {
          if (c.maxY <= point.y + 0.12 && c.maxY > floorY) floorY = c.maxY;
        }
      }
    }
    if (point.y - floorY <= 2.6) {
      _tmpVecB.set(
        point.x + (Math.random() - 0.5) * 0.42,
        floorY,
        point.z + (Math.random() - 0.5) * 0.42
      );
      _tmpNormal.set(0, 1, 0);
      this.spawnBloodDecal(_tmpVecB, _tmpNormal, baseScale);
    }

    // 2. Nearby wall blood splatter behind/beside wounded victim (within 2.2m!)
    if (!colliders) return;
    let bestDist = 2.25;
    let wallX = 0, wallY = point.y, wallZ = 0;
    let nx = 0, nz = 0;
    let foundWall = false;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.disabled) continue;
      if (point.y < c.minY + 0.15 || point.y > c.maxY - 0.15) continue;
      // Check X-aligned wall faces
      if (point.z >= c.minZ + 0.15 && point.z <= c.maxZ - 0.15) {
        if (point.x <= c.minX) {
          const d = c.minX - point.x;
          if (d < bestDist && (!hitDir || hitDir.x >= -0.15)) {
            bestDist = d; wallX = c.minX; wallZ = point.z; nx = -1; nz = 0; foundWall = true;
          }
        } else if (point.x >= c.maxX) {
          const d = point.x - c.maxX;
          if (d < bestDist && (!hitDir || hitDir.x <= 0.15)) {
            bestDist = d; wallX = c.maxX; wallZ = point.z; nx = 1; nz = 0; foundWall = true;
          }
        }
      }
      // Check Z-aligned wall faces
      if (point.x >= c.minX + 0.15 && point.x <= c.maxX - 0.15) {
        if (point.z <= c.minZ) {
          const d = c.minZ - point.z;
          if (d < bestDist && (!hitDir || hitDir.z >= -0.15)) {
            bestDist = d; wallX = point.x; wallZ = c.minZ; nx = 0; nz = -1; foundWall = true;
          }
        } else if (point.z >= c.maxZ) {
          const d = point.z - c.maxZ;
          if (d < bestDist && (!hitDir || hitDir.z <= 0.15)) {
            bestDist = d; wallX = point.x; wallZ = c.maxZ; nx = 0; nz = 1; foundWall = true;
          }
        }
      }
    }

    if (foundWall) {
      _tmpVecB.set(wallX, wallY + (Math.random() - 0.5) * 0.22, wallZ);
      _tmpNormal.set(nx, 0, nz);
      this.spawnBloodDecal(_tmpVecB, _tmpNormal, baseScale * (1.15 - bestDist * 0.14));
    }
  }

  spawnBlood(point, count = 8, hitDir = null) {
    // Compact pooled dark-crimson mist droplets (fine organic spray, zero per-hit allocs or oversized red cubes!)
    const droplets = Math.min(12, count);
    const dx = hitDir ? hitDir.x : 0;
    const dy = hitDir ? hitDir.y : 0;
    const dz = hitDir ? hitDir.z : 0;
    for (let i = 0; i < droplets; i++) {
      const sc = 0.55 + Math.random() * 0.55;
      const push = hitDir ? (1.4 + Math.random() * 1.3) : 0;
      this._spawnPooledParticle(
        this.bloodDropGeo, this.bloodMat,
        point.x, point.y, point.z,
        (Math.random() - 0.5) * 3.4 + dx * push,
        0.6 + Math.random() * 2.4 + dy * push,
        (Math.random() - 0.5) * 3.4 + dz * push,
        0.24 + Math.random() * 0.18,
        { shrink: true, baseScale: sc, gravity: 13.5 }
      );
    }
    this._projectBloodDecals(point, count, hitDir);
  }

  spawnHelmetSparks(point) {
    // Classic CS bright golden-white pooled velocity-aligned spark burst on helmet headshot!
    for (let i = 0; i < 12; i++) {
      this._spawnPooledParticle(
        this.sparkStreakGeo, i % 3 === 0 ? this.emberSparkMat : this.ricochetSparkMat,
        point.x, point.y, point.z,
        (Math.random() - 0.5) * 8.2,
        1.8 + Math.random() * 5.2,
        (Math.random() - 0.5) * 8.2,
        0.18 + Math.random() * 0.16,
        { streak: true, gravity: 12.0 }
      );
    }
  }

  spawnShellCasing(origin, rightVec, upVec, fwdVec, isShotgun = false, floorY = 0) {
    const mesh = new THREE.Mesh(this.shellGeo, isShotgun ? this.redShellMat : this.brassShellMat);
    if (isShotgun) mesh.scale.set(1.5, 1.5, 1.5);
    mesh.position.copy(origin);
    const vel = new THREE.Vector3()
      .addScaledVector(rightVec, 1.8 + Math.random() * 0.9)
      .addScaledVector(upVec, 1.2 + Math.random() * 0.7)
      .addScaledVector(fwdVec, -0.3 + Math.random() * 0.6);
    const spin = new THREE.Vector3(
      (Math.random() - 0.5) * 24,
      (Math.random() - 0.5) * 24,
      (Math.random() - 0.5) * 24
    );
    this.scene.add(mesh);
    this.shells.push({ mesh, vel, spin, life: 2.2, bounced: false, floorY: floorY + 0.03 });
    if (this.shells.length > 36) {
      const old = this.shells.shift();
      this.scene.remove(old.mesh);
    }
  }

  spawnTracer(start, end) {
    const totalLen = start.distanceTo(end);
    if (totalLen < 0.35) return;
    const t = this.tracerPool[this._tracerCursor];
    this._tracerCursor = (this._tracerCursor + 1) % this.tracerPool.length;
    t.start.copy(start);
    t.end.copy(end);
    t.dir.subVectors(end, start).divideScalar(totalLen);
    t.totalLen = totalLen;
    t.age = 0;
    t.duration = clamp(0.055 + totalLen * 0.0014, 0.06, 0.115);
    t.active = true;

    const initHead = Math.min(totalLen, Math.max(0.8, totalLen * 0.22));
    t.mesh.position.copy(start).addScaledVector(t.dir, initHead);
    _tmpVecA.copy(t.mesh.position).add(t.dir);
    t.mesh.lookAt(_tmpVecA);
    t.mesh.scale.set(1, 1, Math.min(initHead, 6.0));
    t.mesh.visible = true;
    if (!t.mesh.parent) this.scene.add(t.mesh);
  }

  // CS2 3-Mode Grenade Throw: 'far' (18.5 m/s, loft +0.17), 'mid' (12.2 m/s, loft +0.22), 'short' (7.2 m/s, loft +0.28)
  throwGrenade(owner, type, origin, dir, colliders = null, throwMode = 'far') {
    const g = (this.assets && this.assets.cloneWorldWeapon(type)) || createSculptedWeapon(type);
    g.scale.setScalar(1.3);

    // Pull spawn point safely outside any solid wall when throwing point-blank into a wall!
    const safeOrigin = origin.clone();
    if (colliders) {
      const r = 0.14;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.disabled) continue;
        if (safeOrigin.x + r > c.minX && safeOrigin.x - r < c.maxX &&
            safeOrigin.y + r > c.minY && safeOrigin.y - r < c.maxY &&
            safeOrigin.z + r > c.minZ && safeOrigin.z - r < c.maxZ) {
          safeOrigin.addScaledVector(dir, -0.35);
          break;
        }
      }
    }
    g.position.copy(safeOrigin);
    this.scene.add(g);

    const mode = (throwMode === 'short' || throwMode === 'mid') ? throwMode : 'far';
    const speed = mode === 'short' ? 7.2 : (mode === 'mid' ? 12.2 : 18.5);
    const loft  = mode === 'short' ? 0.28 : (mode === 'mid' ? 0.22 : 0.17);
    const vel = dir.clone().normalize();
    vel.y += loft;
    vel.multiplyScalar(speed);

    this.grenades.push({
      owner, type, mesh: g,
      pos: safeOrigin,
      vel,
      throwMode: mode,
      fuse: type === 'flashbang' ? 1.55 : (type === 'hegrenade' ? 1.75 : 1.5),
      bounces: 0,
      bounceSfxCooldown: 0,
      settled: false
    });
  }

  spawnSmokeCloud(pos) {
    const group = new THREE.Group();
    group.position.copy(pos);
    // CS2-style Volumetric-Feel Reactive Smoke: ONE shared matte vertex-shaded material per cloud (disposed cleanly -> ZERO VRAM leak!)
    const sharedMat = new THREE.MeshStandardMaterial({
      color: 0xdce2de,
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.16,
      flatShading: false,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });
    const puffs = [];
    // Layered 22-puff cloud (6 grounded base + 10 mid volume + 6 sunlit crown)
    const puffCount = 22;
    for (let i = 0; i < puffCount; i++) {
      const layer = i < 6 ? 0 : (i < 16 ? 1 : 2);
      const r = layer === 0 ? (1.65 + Math.random() * 0.75) : (layer === 1 ? (1.50 + Math.random() * 0.95) : (1.25 + Math.random() * 0.85));
      const sphere = new THREE.Mesh(this.smokePuffGeo, sharedMat);
      const ang = ((i * 2.399963) + Math.random() * 0.45) % (Math.PI * 2); // Golden-angle phyllotaxis distribution!
      const rad = layer === 0 ? (0.45 + Math.random() * 1.45) : (layer === 1 ? (0.95 + Math.random() * 1.95) : (0.35 + Math.random() * 1.55));
      const hY  = layer === 0 ? (0.50 + Math.random() * 0.48) : (layer === 1 ? (1.05 + Math.random() * 0.95) : (1.85 + Math.random() * 0.78));
      const targetPos = new THREE.Vector3(Math.cos(ang) * rad, hY, Math.sin(ang) * rad);
      const baseRotY = Math.random() * Math.PI * 2;
      sphere.position.set(0, 0.35, 0);
      sphere.rotation.y = baseRotY;
      sphere.scale.setScalar(0.15 * r);
      group.add(sphere);
      puffs.push({
        mesh: sphere,
        targetPos,
        baseR: r,
        phase: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.24,
        baseRotY
      });
    }
    this.scene.add(group);
    this.smokes.push({
      group, puffs, sharedMat,
      pos: pos.clone().add(new THREE.Vector3(0, 1.4, 0)),
      radius: 4.4,
      age: 0,
      duration: 15.0,
      active: false, // Activates smoothly once visual cloud expands (age > 0.35s)!
      holes: []      // Temporary reactive clearings punched by HE grenades or bullets: { pos, radius, ttl, maxTtl, age, currentRadius }
    });
  }

  // CS2 Signature Reactive Smoke: HE blasts (~3.2m / 3.6s) or bullets (~0.85m / 0.9s) temporarily punch clear vision holes!
  punchSmokeHole(worldPos, radius = 1.6, duration = 2.8) {
    if (!worldPos || this.smokes.length === 0) return;
    const r = Math.max(0.25, radius || 1.6);
    const dur = Math.max(0.2, duration || 2.8);
    for (let i = 0; i < this.smokes.length; i++) {
      const s = this.smokes[i];
      if (s.age >= s.duration - 0.15) continue;
      const dx = worldPos.x - s.pos.x;
      const dy = worldPos.y - s.pos.y;
      const dz = worldPos.z - s.pos.z;
      const maxReach = s.radius + r + 0.8;
      if (dx * dx + dy * dy + dz * dz > maxReach * maxReach) continue;

      // Merge nearby overlapping holes to prevent redundant stacking during full-auto sprays
      let merged = false;
      for (let hIdx = 0; hIdx < s.holes.length; hIdx++) {
        const h = s.holes[hIdx];
        if (h.pos.distanceToSquared(worldPos) < 0.30) {
          if (r >= h.radius) {
            h.pos.set(worldPos.x, worldPos.y, worldPos.z);
            h.radius = r;
          }
          h.ttl = Math.max(h.ttl, dur);
          h.maxTtl = Math.max(h.maxTtl, dur);
          merged = true;
          break;
        }
      }
      if (!merged) {
        s.holes.push({
          pos: new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z),
          radius: r,
          ttl: dur,
          maxTtl: dur,
          age: 0,
          strength: 0,
          currentRadius: r
        });
        if (s.holes.length > 12) {
          // Drop oldest small bullet hole first while keeping big HE blast clearings intact
          let dropIdx = 0;
          for (let k = 1; k < s.holes.length; k++) {
            if (s.holes[k].radius < s.holes[dropIdx].radius || (s.holes[k].radius === s.holes[dropIdx].radius && s.holes[k].ttl < s.holes[dropIdx].ttl)) {
              dropIdx = k;
            }
          }
          s.holes.splice(dropIdx, 1);
        }
      }
    }
  }

  plantC4(pos, siteId) {
    this.removePlantedC4();
    const g = (this.assets && this.assets.cloneWorldWeapon('c4')) || createSculptedWeapon('c4');
    g.scale.setScalar(1.45);
    let led = g.userData.led;
    if (!led) {
      led = new THREE.Mesh(this.c4LedGeo, this.c4LedMat);
      led.position.set(0, 0.08, 0);
      g.add(led);
    }
    const light = new THREE.PointLight(0xff2222, 2.2, 6);
    light.position.set(0, 0.16, 0);
    g.add(light);
    g.position.set(pos.x, pos.y + 0.08, pos.z);
    this.scene.add(g);

    this.plantedC4 = {
      group: g,
      led,
      light,
      pos: pos.clone(),
      siteId,
      beepTimer: 0,
      ledTimer: 0
    };
  }

  removePlantedC4() {
    if (this.plantedC4) {
      this.scene.remove(this.plantedC4.group);
      disposeWeaponGeometries(this.plantedC4.group);
      this.plantedC4 = null;
    }
  }

  spawnDroppedWeapon(weaponId, pos, clip = null, reserve = null, permanent = false, extraState = null) {
    const def = WEAPONS[weaponId];
    if (!def || def.slot === 3) return;
    const g = (this.assets && this.assets.cloneWorldWeapon(weaponId)) || createSculptedWeapon(weaponId);
    g.scale.setScalar(weaponId === 'c4' ? 1.35 : 1.12);
    if (weaponId !== 'c4') g.rotation.z = Math.PI * 0.48;
    g.rotation.y = Math.random() * Math.PI * 2;
    g.position.set(pos.x, pos.y + 0.08, pos.z);
    this.scene.add(g);

    this.droppedWeapons.push({
      weaponId,
      clip: clip ?? def.clipSize,
      reserve: reserve ?? def.maxReserve,
      silenced: !!(extraState && extraState.silenced),
      burstMode: !!(extraState && extraState.burstMode),
      mesh: g,
      pos: new THREE.Vector3(pos.x, pos.y, pos.z),
      pickupCooldown: permanent ? 0 : 0.85,
      permanent
    });
  }

  _findSupportFloorY(x, y, z, colliders) {
    let floorY = 0;
    if (!colliders) return floorY;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.disabled) continue;
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
        if (c.maxY <= y + 0.12 && c.maxY > floorY) floorY = c.maxY;
      }
    }
    return floorY;
  }

  // BattleBit Destruction VFX: spawns tumbling wooden planks, chunks, iron straps & warm sawdust cloud!
  spawnWoodShatterDebris(bounds, impulseDir = null, count = 14) {
    if (!bounds) return;
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;
    const sx = Math.max(0.25, bounds.maxX - bounds.minX);
    const sy = Math.max(0.25, bounds.maxY - bounds.minY);
    const sz = Math.max(0.25, bounds.maxZ - bounds.minZ);
    const n = clamp(Math.round(count || 14), 4, 32);

    const hasImp = !!(impulseDir && (impulseDir.x || impulseDir.y || impulseDir.z));
    const ix = hasImp ? impulseDir.x : 0;
    const iy = hasImp ? impulseDir.y : 0;
    const iz = hasImp ? impulseDir.z : 0;
    const impLen = Math.hypot(ix, iy, iz) || 1;
    const ndx = hasImp ? ix / impLen : 0;
    const ndy = hasImp ? iy / impLen : 0;
    const ndz = hasImp ? iz / impLen : 0;

    const baseFloorY = this._findSupportFloorY(cx, bounds.minY + 0.05, cz, this._lastColliders);

    for (let i = 0; i < n; i++) {
      const slot = this.debrisPool[this._debrisCursor];
      this._debrisCursor = (this._debrisCursor + 1) % this.debrisPool.length;
      const m = slot.mesh;

      const isIron = (i % 6 === 5);
      const isPlank = !isIron && (i % 3 !== 2);
      const geo = isPlank ? this.plankGeo : this.chunkGeo;
      const mat = isIron ? this.debrisIronMat : (i % 2 === 0 ? this.debrisWoodMat : this.debrisDarkWoodMat);
      if (m.geometry !== geo) m.geometry = geo;
      if (m.material !== mat) m.material = mat;

      const rx = (Math.random() - 0.5) * sx * 0.85;
      const ry = (Math.random() - 0.5) * sy * 0.85;
      const rz = (Math.random() - 0.5) * sz * 0.85;
      m.position.set(cx + rx, cy + ry, cz + rz);
      m.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      let scX = 0.75 + Math.random() * 0.65;
      let scY = 0.80 + Math.random() * 0.50;
      let scZ = 0.75 + Math.random() * 0.60;
      if (isIron) {
        scX = 1.15 + Math.random() * 0.55;
        scY = 0.25;
        scZ = 0.42;
      }
      m.scale.set(scX, scY, scZ);
      m.visible = true;
      if (!m.parent) this.scene.add(m);

      const outLen = Math.hypot(rx, ry, rz) || 1;
      const burstSpd = 2.4 + Math.random() * 3.8;
      const impBoost = hasImp ? (2.2 + Math.random() * 3.0) : 0;
      slot.vel.set(
        (rx / outLen) * burstSpd + ndx * impBoost + (Math.random() - 0.5) * 2.2,
        2.0 + Math.random() * 4.2 + Math.max(-0.5, ndy) * impBoost * 0.65,
        (rz / outLen) * burstSpd + ndz * impBoost + (Math.random() - 0.5) * 2.2
      );
      slot.spin.set(
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18
      );
      slot.active = true;
      slot.maxLife = 1.9 + Math.random() * 1.2;
      slot.life = slot.maxLife;
      slot.baseScaleX = scX;
      slot.baseScaleY = scY;
      slot.baseScaleZ = scZ;
      slot.halfH = isPlank ? 0.035 : 0.065;
      slot.floorY = baseFloorY;
      slot.settled = false;
    }

    // Warm sawdust burst cloud across shattered crate volume
    for (let i = 0; i < 6; i++) {
      this._spawnPooledParticle(
        this.dustPuffGeo, this.sawdustMat,
        cx + (Math.random() - 0.5) * sx * 0.7,
        cy + (Math.random() - 0.5) * sy * 0.6,
        cz + (Math.random() - 0.5) * sz * 0.7,
        ndx * 1.4 + (Math.random() - 0.5) * 2.4,
        0.9 + Math.random() * 1.6,
        ndz * 1.4 + (Math.random() - 0.5) * 2.4,
        0.55 + Math.random() * 0.25,
        { puff: true, drag: 3.0, baseScale: 2.2 + Math.random() * 1.4, gravity: -0.25 }
      );
    }
  }

  // Hide any bullet holes or blood decals stuck to a shattered destructible crate (ZERO floating decals!)
  clearDecalsInBox(bounds) {
    if (!bounds) return;
    const pad = 0.08;
    const minX = bounds.minX - pad, maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad, maxY = bounds.maxY + pad;
    const minZ = bounds.minZ - pad, maxZ = bounds.maxZ + pad;

    for (let i = 0; i < this.bulletDecalPool.length; i++) {
      const m = this.bulletDecalPool[i];
      if (!m.visible) continue;
      const p = m.position;
      if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY && p.z >= minZ && p.z <= maxZ) {
        m.visible = false;
      }
    }
    for (let i = 0; i < this.bloodDecalPool.length; i++) {
      const m = this.bloodDecalPool[i];
      if (!m.visible) continue;
      const p = m.position;
      if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY && p.z >= minZ && p.z <= maxZ) {
        m.visible = false;
      }
    }
  }

  // Drop any weapons or planted C4 resting on top of a shattered crate down to the solid surface beneath!
  // Uses padXZ = 0.45m (> PLAYER_RADIUS 0.36m) so C4 planted on a crate edge/corner ALWAYS drops cleanly onto ground & stays defusable!
  snapDropsAndC4InBox(bounds, colliders = null) {
    if (!bounds) return;
    const cols = colliders || this._lastColliders;
    const padXZ = 0.45;
    const minX = bounds.minX - padXZ, maxX = bounds.maxX + padXZ;
    const minZ = bounds.minZ - padXZ, maxZ = bounds.maxZ + padXZ;
    const minY = bounds.minY - 0.15;

    for (let i = 0; i < this.droppedWeapons.length; i++) {
      const dw = this.droppedWeapons[i];
      const p = dw.pos;
      if (p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ && p.y >= minY) {
        const floorY = this._findSupportFloorY(p.x, p.y, p.z, cols);
        p.y = floorY;
        dw.mesh.position.y = floorY + 0.08;
      }
    }
    if (this.plantedC4) {
      const p = this.plantedC4.pos;
      if (p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ && p.y >= minY) {
        const floorY = this._findSupportFloorY(p.x, p.y, p.z, cols);
        p.y = floorY;
        this.plantedC4.group.position.y = floorY + 0.08;
      }
    }
  }

  update(dt, colliders, actors, listenerPos, listenerRight, onHeExplode, onFlashDetonate) {
    this._lastColliders = colliders;

    // Update pooled impact / blood / spark / dust / explosion particles (ZERO allocations!)
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= (p.gravity !== undefined ? p.gravity : 15) * dt;
      if (p.drag > 0) {
        const d = Math.exp(-p.drag * dt);
        p.vel.multiplyScalar(d);
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      const lifeFrac = clamp(p.life / Math.max(0.01, p.maxLife), 0, 1);

      if (p.streak) {
        const drag = Math.exp(-3.2 * dt);
        p.vel.multiplyScalar(drag);
        if (p.vel.lengthSq() > 1e-4) {
          _tmpVecA.copy(p.mesh.position).add(p.vel);
          p.mesh.lookAt(_tmpVecA);
        }
        const streakLen = Math.min(1.65, 0.42 + p.vel.length() * 0.14) * lifeFrac;
        p.mesh.scale.set(lifeFrac, lifeFrac, Math.max(0.05, streakLen));
      } else if (p.puff) {
        // Soft dust/snow bloom: expands cleanly then shrinks away near end of life
        const ageFrac = 1.0 - lifeFrac;
        const grow = 0.55 + ageFrac * 1.85;
        const fadeTail = lifeFrac < 0.35 ? (lifeFrac / 0.35) : 1.0;
        p.mesh.scale.setScalar(Math.max(0.03, p.baseScale * grow * fadeTail));
      } else if (p.shrink) {
        p.mesh.scale.setScalar(p.baseScale * (0.25 + 0.75 * lifeFrac));
      }

      if (p.spin) {
        p.mesh.rotation.x += dt * 11.0;
        p.mesh.rotation.y += dt * 8.5;
      }
    }

    // Update pooled BattleBit destruction debris planks/chunks (gravity, tumble, bounce & smooth shrink-out!)
    for (let i = 0; i < this.debrisPool.length; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      if (!d.settled) {
        d.vel.y -= 18.0 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.spin.x * dt;
        d.mesh.rotation.y += d.spin.y * dt;
        d.mesh.rotation.z += d.spin.z * dt;
        const groundY = this._findSupportFloorY(d.mesh.position.x, d.mesh.position.y + 0.12, d.mesh.position.z, colliders) + d.halfH;
        if (d.mesh.position.y < groundY) {
          d.mesh.position.y = groundY;
          if (Math.abs(d.vel.y) > 1.2) {
            d.vel.y = Math.abs(d.vel.y) * 0.34;
          } else {
            d.vel.y = 0;
          }
          d.vel.x *= 0.60;
          d.vel.z *= 0.60;
          d.spin.multiplyScalar(0.50);
          if (d.vel.y === 0 && (d.vel.x * d.vel.x + d.vel.z * d.vel.z) < 0.08) {
            d.settled = true;
          }
        }
      }
      if (d.life < 0.50) {
        const fadeT = clamp(d.life / 0.50, 0.02, 1.0);
        d.mesh.scale.set(d.baseScaleX * fadeT, d.baseScaleY * fadeT, d.baseScaleZ * fadeT);
      }
    }

    // Update ejected rotating 3D brass shell casings + metallic bounce clink!
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      if (sh.life <= 0) {
        this.scene.remove(sh.mesh);
        this.shells.splice(i, 1);
        continue;
      }
      sh.vel.y -= 14.5 * dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      sh.mesh.rotation.x += sh.spin.x * dt;
      sh.mesh.rotation.y += sh.spin.y * dt;
      sh.mesh.rotation.z += sh.spin.z * dt;
      const floorY = sh.floorY || 0.03;
      if (sh.mesh.position.y < floorY) {
        sh.mesh.position.y = floorY;
        if (!sh.bounced) {
          sh.bounced = true;
          if (this.sound && this.sound.playShellClink) {
            const dist = sh.mesh.position.distanceTo(listenerPos);
            _tmpVecA.subVectors(sh.mesh.position, listenerPos);
            const pan = _tmpVecA.lengthSq() > 0.001 ? _tmpVecA.normalize().dot(listenerRight) : 0;
            this.sound.playShellClink(dist, pan);
          }
        }
        sh.vel.y = Math.abs(sh.vel.y) * 0.36;
        sh.vel.x *= 0.56;
        sh.vel.z *= 0.56;
        sh.spin.multiplyScalar(0.5);
      }
    }

    // Update pooled sleek tapered bullet tracer streaks (ZERO allocations / ZERO geometry churn!)
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (!t.active) continue;
      t.age += dt;
      if (t.age >= t.duration) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      const u = t.age / t.duration;
      const headDist = Math.min(t.totalLen, (0.20 + u * 0.90) * t.totalLen);
      const maxStreak = Math.min(t.totalLen * 0.50, 8.5);
      const tailDist = Math.max(0, headDist - maxStreak * (1 - u * 0.48));
      const segLen = Math.max(0.06, headDist - tailDist);
      const widthScale = Math.max(0.25, 1.0 - u * 0.55);
      t.mesh.position.copy(t.start).addScaledVector(t.dir, headDist);
      _tmpVecA.copy(t.mesh.position).add(t.dir);
      t.mesh.lookAt(_tmpVecA);
      t.mesh.scale.set(widthScale, widthScale, segLen);
    }

    for (const dw of this.droppedWeapons) {
      if (dw.pickupCooldown > 0) dw.pickupCooldown -= dt;
      if (dw.permanent || dw.weaponId === 'c4') dw.mesh.rotation.y += dt * 0.55;
    }

    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      if (g.bounceSfxCooldown > 0) g.bounceSfxCooldown -= dt;
      g.vel.y -= 18.5 * dt;

      // Sub-stepped grenade motion prevents tunneling through 0.6m wooden doors at low FPS!
      const subSteps = Math.max(1, Math.ceil((g.vel.length() * dt) / 0.28));
      const subDt = dt / subSteps;
      let bouncedHard = false;
      const r = 0.12;

      for (let st = 0; st < subSteps; st++) {
        _tmpVecA.copy(g.pos).addScaledVector(g.vel, subDt);
        let hitFloor = false;

        for (let cIdx = 0; cIdx < colliders.length; cIdx++) {
          const c = colliders[cIdx];
          if (c.disabled) continue;
          if (_tmpVecA.x + r > c.minX && _tmpVecA.x - r < c.maxX &&
              _tmpVecA.y + r > c.minY && _tmpVecA.y - r < c.maxY &&
              _tmpVecA.z + r > c.minZ && _tmpVecA.z - r < c.maxZ) {
            if (g.pos.y >= c.maxY - 0.06 || g.pos.y <= c.minY + 0.06) {
              if (Math.abs(g.vel.y) > 2.2) bouncedHard = true;
              g.vel.y = -g.vel.y * 0.42;
              if (Math.abs(g.vel.y) < 0.7) { g.vel.y = 0; hitFloor = true; }
              _tmpVecA.y = g.pos.y >= c.maxY - 0.06 ? c.maxY + r : c.minY - r;
            } else if (g.pos.x <= c.minX || g.pos.x >= c.maxX) {
              if (Math.abs(g.vel.x) > 1.8) bouncedHard = true;
              g.vel.x = -g.vel.x * 0.55;
              _tmpVecA.x = g.pos.x;
            } else {
              if (Math.abs(g.vel.z) > 1.8) bouncedHard = true;
              g.vel.z = -g.vel.z * 0.55;
              _tmpVecA.z = g.pos.z;
            }
            break;
          }
        }
        if (_tmpVecA.y < 0.08) {
          _tmpVecA.y = 0.08;
          if (Math.abs(g.vel.y) > 2.2) bouncedHard = true;
          g.vel.y = -g.vel.y * 0.40;
          if (Math.abs(g.vel.y) < 0.7) { g.vel.y = 0; hitFloor = true; }
        }
        if (hitFloor) {
          // Framerate-independent rolling floor friction!
          const fric = Math.exp(-4.5 * subDt);
          g.vel.x *= fric;
          g.vel.z *= fric;
          if (Math.hypot(g.vel.x, g.vel.z) < 0.35) g.settled = true;
        }
        g.pos.copy(_tmpVecA);
      }

      // Cooldown-gated bounce sound (eliminates 60Hz rolling machine-gun bounce noise!)
      if (bouncedHard && g.bounceSfxCooldown <= 0) {
        g.bounceSfxCooldown = 0.13;
        const dist = g.pos.distanceTo(listenerPos);
        _tmpVecB.subVectors(g.pos, listenerPos);
        const pan = _tmpVecB.lengthSq() > 0.001 ? _tmpVecB.normalize().dot(listenerRight) : 0;
        this.sound.playGrenadeBounce(dist, pan);
      }

      g.mesh.position.copy(g.pos);
      if (!g.settled) {
        g.mesh.rotation.x += dt * 7;
        g.mesh.rotation.z += dt * 5;
      }

      // Smoke grenades wait until settled on floor (or fuse < -1.5s failsafe) before blooming!
      const canDetonate = g.type === 'smokegrenade' ? (g.fuse <= 0 && (g.settled || g.fuse <= -1.4)) : (g.fuse <= 0);
      if (canDetonate) {
        this.scene.remove(g.mesh);
        disposeWeaponGeometries(g.mesh);
        this.grenades.splice(i, 1);
        const dist = g.pos.distanceTo(listenerPos);
        _tmpVecB.subVectors(g.pos, listenerPos);
        const pan = _tmpVecB.lengthSq() > 0.001 ? _tmpVecB.normalize().dot(listenerRight) : 0;

        if (g.type === 'hegrenade') {
          this.sound.playExplosion(dist, pan, false);
          this._spawnExplosionVisual(g.pos);
          if (onHeExplode) onHeExplode(g.owner, g.pos);
        } else if (g.type === 'flashbang') {
          if (onFlashDetonate) onFlashDetonate(g.owner, g.pos);
        } else if (g.type === 'smokegrenade') {
          this.sound.playSmokeHiss(dist, pan);
          this.spawnSmokeCloud(g.pos);
        }
      }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.age += dt;
      if (s.age >= s.duration) {
        this.scene.remove(s.group);
        if (s.sharedMat) s.sharedMat.dispose();
        if (s.holes) s.holes.length = 0;
        this.smokes.splice(i, 1);
        continue;
      }

      // Decay & smoothly restore temporary reactive holes punched by HE/bullets
      const holes = s.holes;
      for (let hIdx = holes.length - 1; hIdx >= 0; hIdx--) {
        const h = holes[hIdx];
        h.ttl -= dt;
        h.age += dt;
        if (h.ttl <= 0) {
          holes.splice(hIdx, 1);
          continue;
        }
        const openT = Math.min(1, h.age / 0.11);
        const closeDur = Math.min(0.75, h.maxTtl * 0.36);
        const closeT = h.ttl < closeDur ? smoothstep(0, closeDur, h.ttl) : 1.0;
        h.strength = openT * closeT;
        h.currentRadius = h.radius * h.strength;
      }

      const expand = Math.min(1, s.age / 1.1);
      const fade = s.age > s.duration - 2.5 ? (s.duration - s.age) / 2.5 : 1;
      // Sync Bot LOS occlusion strictly with visual smoke expansion!
      s.active = s.age > 0.35 && fade > 0.35;
      s.sharedMat.opacity = 0.88 * fade;

      const hasHoles = holes.length > 0;
      for (let pIdx = 0; pIdx < s.puffs.length; pIdx++) {
        const p = s.puffs[pIdx];
        _tmpVecA.lerpVectors(_smokeOrigin, p.targetPos, expand);
        // Subtle living volumetric swirl
        _tmpVecA.x += Math.sin(s.age * 0.65 + p.phase) * 0.12 * expand;
        _tmpVecA.y += Math.sin(s.age * 0.48 + p.phase * 1.3) * 0.06 * expand;
        _tmpVecA.z += Math.cos(s.age * 0.58 + p.phase) * 0.12 * expand;

        let sc = (0.15 + 0.85 * expand) * (p.baseR || 1);

        if (hasHoles) {
          _tmpVecB.copy(_tmpVecA).add(s.group.position);
          _tmpVecC.set(0, 0, 0);
          let holeScaleMult = 1.0;
          let rimBoost = 0;
          for (let hIdx = 0; hIdx < holes.length; hIdx++) {
            const h = holes[hIdx];
            const rEff = h.currentRadius;
            if (rEff <= 0.02) continue;
            _tmpVecD.subVectors(_tmpVecB, h.pos);
            const dist = _tmpVecD.length();
            const influenceR = rEff + p.baseR * 0.85;
            if (dist < influenceR) {
              if (dist > 0.001) _tmpVecD.divideScalar(dist);
              else _tmpVecD.set(Math.cos(p.phase), 0.35, Math.sin(p.phase)).normalize();
              const u = 1 - dist / influenceR;
              _tmpVecC.addScaledVector(_tmpVecD, u * (0.85 + rEff * 0.52) * h.strength);
              if (dist < rEff * 1.15) {
                const clearT = smoothstep(rEff * 1.15, rEff * 0.32, dist);
                holeScaleMult = Math.min(holeScaleMult, 1.0 - clearT * 0.96 * h.strength);
              } else {
                const rimT = 1.0 - Math.abs(dist - rEff * 1.25) / Math.max(0.25, p.baseR * 0.72);
                if (rimT > 0) rimBoost = Math.max(rimBoost, rimT * 0.12 * h.strength);
              }
            }
          }
          _tmpVecA.add(_tmpVecC);
          sc *= Math.max(0, holeScaleMult + rimBoost);
        }

        p.mesh.position.copy(_tmpVecA);
        if (sc < 0.07) {
          p.mesh.visible = false;
        } else {
          p.mesh.visible = true;
          p.mesh.scale.setScalar(sc);
          p.mesh.rotation.y = p.baseRotY + s.age * p.rotSpeed;
        }
      }
    }
  }

  _spawnExplosionVisual(pos) {
    for (let i = 0; i < 20; i++) {
      const isFire = i < 11;
      this._spawnPooledParticle(
        this.particleGeo,
        isFire ? this.fireMat : this.smokeDebrisMat,
        pos.x, pos.y + 0.3, pos.z,
        (Math.random() - 0.5) * 11,
        2.5 + Math.random() * 8,
        (Math.random() - 0.5) * 11,
        0.35 + Math.random() * 0.35,
        { shrink: true, spin: true, baseScale: isFire ? 4.5 : 3.4, gravity: 15.0 }
      );
    }
  }
}

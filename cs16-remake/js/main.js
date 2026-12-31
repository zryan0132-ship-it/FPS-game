// Counter-Strike 1.6 WebGL Engine — Main Loop, Combat, Input & Console
import * as THREE from '../vendor/three.module.min.js';
import { TEAMS, WEAPONS, PLAYER_PHYSICS, ECONOMY, ROUND_TIMING, BOT_NAMES, DIFFICULTY, GAME_MODES } from './constants.js';
import { SoundEngine } from './audio.js';
import { TextureLibrary } from './textures.js';
import { AssetManager } from './asset_manager.js';
import { MapBuilder } from './maps.js';
import { ViewModelManager } from './weapons.js';
import { Actor, WorldManager } from './entities.js';
import { BotBrain } from './bots.js';
import { RoundManager } from './round.js';
import { UIManager } from './ui.js';
import { GoldSrcPackLoader } from './goldsrc_wad.js';
import {
  resolveEntityMovement, resolveActorSeparation, castBulletRay, hasLineOfSight, isPointInZone,
  dropPunchAngle, applyKickBack, updateWeaponAccuracyDecay, computeFireSpread, applyHitTagging
} from './physics.js';

class CS16Game {
  constructor() {
    this.elapsedTime = 0;
    this.sensitivity = 2.0 * 0.0022;
    this.difficulty = 'NORMAL';
    this.botsPerTeam = 5;
    this.playerName = 'Player';
    this.matchActive = false;

    // Cheats / Console / Telemetry flags
    this.svCheats = false;
    this.godMode = false;
    this.noclip = false;
    this.thirdPerson = false;
    this.showFps = true;
    this.fps = 60;
    this.frameMs = 16.7;
    this._frameCounter = 0;
    this._specCamPos = new THREE.Vector3();
    this._specCamReady = false;
    this._raycaster = new THREE.Raycaster();

    // Reusable scratch math objects (ZERO hot-path per-frame / per-shot GC allocations!)
    this._vTmp1 = new THREE.Vector3();
    this._vTmp2 = new THREE.Vector3();
    this._vTmp3 = new THREE.Vector3();
    this._vTmp4 = new THREE.Vector3();
    this._vTmp5 = new THREE.Vector3();
    this._vTmp6 = new THREE.Vector3();
    this._vTmp7 = new THREE.Vector3();
    this._vTmp8 = new THREE.Vector3();
    this._qTmp = new THREE.Quaternion();
    this._eTmp = new THREE.Euler(0, 0, 0, 'YXZ');

    // 128Hz fixed-timestep player physics + sub-frame camera interpolation + smooth FOV
    this._physStep = 1 / 128;
    this._physAccum = 0;
    this._prevPlayerPos = new THREE.Vector3();
    this._interpPlayerPos = new THREE.Vector3();
    this._prevPlayerPosValid = false;
    this._crouchEyeVel = 0;
    this._currentBaseFov = 78;
    this._targetBaseFov = 78;
    this._currentVmFov = 72;
    this._moveOpts = { maxSpeed: 0, crouch: false, walk: false, jump: false, noclip: false };

    // Universal BattleBit ADS + Destructible Cover state
    this.adsToggleMode = false;
    this._adsToggleActive = false;
    this._wasPlayerAds = false;
    this._pendingInspect = false;
    this._lastToggleKeyTime = -1;
    this._destructibleMap = new Map();

    // Input state
    this.keys = {};
    this.mouseDownL = false;
    this.mouseDownR = false;
    this.mouseConsumedL = false;
    this.mouseBufferedUntil = 0;
    this._lastFramePerfNow = performance.now();
    this._clickSubDt = 0;
    this._lastPurchaseRound = -1;
    this._lastPurchasePhase = '';
    this._lastWheelTime = 0;
    this._playerSpotTimer = 0;
    this.stepSmoothY = 0;
    this.smoothCamBobY = 0;

    // Entities
    this.actors = [];
    this.bots = [];
    this.player = null;
    this.spectateTarget = null;
    this.currentMap = null;
    this.sunLight = null;
    this.ambientLight = null;
    this.hemiLight = null;

    this._initThree();
    this.sound = new SoundEngine();
    this.textures = new TextureLibrary(this.renderer.capabilities.getMaxAnisotropy());
    this.assets = new AssetManager(this.renderer.capabilities.getMaxAnisotropy());
    this.mapBuilder = new MapBuilder(this.textures, this.assets);
    this.viewModel = new ViewModelManager(this.vmCamera, this.textures, this.assets);
    this.world = new WorldManager(this.scene, this.sound, this.textures, this.assets);
    this.round = new RoundManager(this);
    this.ui = new UIManager(this);
    this.packLoader = new GoldSrcPackLoader(this);
    this.ambientParticles = null;
    this.camBobPhase = 0;
    this.camRoll = 0;

    this._bindInputs();
    // Instant synchronous BattleBit × CS2 boot (< 0.35s, zero blocking 71MB asset download!)
    this.viewModel.setVisible(false);
    this._bootInstantEngine();

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _bootInstantEngine() {
    try {
      this.assets.preloadAll?.();
      this.textures.preloadPbrTextures?.();
      this.loadMap('de_dust2');
      this.ui.logConsole('BattleBit × CS2 轻量低模引擎瞬启就绪：全枪械右键机瞄 ADS + 23 处可破坏木质掩体已激活！');
    } catch (err) {
      console.warn('[Boot] 初始化告警:', err);
    }
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.05, 220);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Dedicated Depth-Cleared Viewmodel Scene & 72° FOV Camera (Zero wall clipping, authentic GoldSrc feel!)
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.01, 5);
    this.vmScene.add(this.vmCamera);
    this.vmAmbient = new THREE.AmbientLight(0xd8ccb8, 0.72);
    this.vmKeyLight = new THREE.DirectionalLight(0xfff4df, 1.45);
    this.vmKeyLight.position.set(1.5, 2.8, 2.2);
    this.vmRimLight = new THREE.DirectionalLight(0xbad8f5, 0.55);
    this.vmRimLight.position.set(-2.2, 1.4, -1.8);
    this.vmScene.add(this.vmAmbient, this.vmKeyLight, this.vmRimLight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.autoClear = false;

    const mount = document.getElementById('game-canvas-wrap');
    mount.appendChild(this.renderer.domElement);

    this.ambientLight = new THREE.AmbientLight(0xdccbb2, 0.92);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xfff4dc, 0xa88a64, 1.12);
    this.scene.add(this.hemiLight);

    // Warm desert sky/sand bounce fill light opposite sun so shadowed north-facing Dust2 walls stay crisp & readable!
    this.fillLight = new THREE.DirectionalLight(0xf6e4c4, 0.68);
    this.fillLight.position.set(-34, 28, -36);
    this.scene.add(this.fillLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 1.55);
    this.sunLight.position.set(35, 65, 28);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 160;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);

    window.addEventListener('resize', () => {
      const asp = window.innerWidth / window.innerHeight;
      this.camera.aspect = asp;
      this.camera.updateProjectionMatrix();
      this.vmCamera.aspect = asp;
      this.vmCamera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  loadMap(mapName) {
    if (this.currentMap && this.currentMap.group) {
      this.scene.remove(this.currentMap.group);
      // Dispose owned map geometries & non-cached local materials (prevents GPU VRAM leak on changelevel!)
      this.currentMap.group.traverse((obj) => {
        if (obj.isMesh) {
          if (obj.userData.ownedGeometry && obj.geometry) obj.geometry.dispose();
          if (obj.userData.ownedMaterial && obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
            else obj.material.dispose();
          }
        }
      });
    }
    this.world.clearRoundObjects();
    this.currentMap = this.mapBuilder.build(mapName);
    this.scene.add(this.currentMap.group);

    // Index map destructibles for O(1) runtime damage & round resets
    this._destructibleMap.clear();
    if (Array.isArray(this.currentMap.destructibles)) {
      for (let i = 0; i < this.currentMap.destructibles.length; i++) {
        const d = this.currentMap.destructibles[i];
        if (d && d.id != null) this._destructibleMap.set(d.id, d);
      }
    }

    // Crisp BattleBit daylight skybox, PMREM environment & high-readability lighting
    const envBundle = this.textures.getSkyAndEnvironment(mapName, this.renderer, this.assets);
    const isIce = mapName === 'fy_iceworld';
    this.scene.background = envBundle.skyTex;
    this.scene.backgroundIntensity = 1.0;
    this.scene.backgroundBlurriness = 0;
    this.scene.environment = envBundle.envMap;
    this.vmScene.environment = envBundle.envMap;
    this.scene.fog = new THREE.Fog(this.currentMap.fogColor, this.currentMap.fogNear, this.currentMap.fogFar);

    // Dynamic shadow frustum per map (covers entire Dust2 A-Goose/B-Outside AND gives Iceworld sharp shadows!)
    const shadowHalf = isIce ? 34 : 66;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    this.sunLight.color.setHex(this.currentMap.sunColor);
    this.sunLight.intensity = isIce ? 1.48 : 1.62;
    this.sunLight.position.set(isIce ? -28 : 35, 64, isIce ? -24 : 28);
    this.ambientLight.color.setHex(this.currentMap.ambientColor);
    this.ambientLight.intensity = isIce ? 0.74 : 0.72;
    this.hemiLight.color.setHex(isIce ? 0xeef8ff : 0xfff6e2);
    this.hemiLight.groundColor.setHex(isIce ? 0x96b8d6 : 0xb4966c);
    this.hemiLight.intensity = isIce ? 1.02 : 1.05;
    if (this.fillLight) {
      this.fillLight.color.setHex(isIce ? 0xd9eefc : 0xf6e4c4);
      this.fillLight.intensity = isIce ? 0.48 : 0.58;
      this.fillLight.position.set(isIce ? 32 : -34, 28, isIce ? 30 : -36);
    }
    this.renderer.toneMappingExposure = isIce ? 1.08 : 1.10;

    this._buildAmbientParticles(isIce);
    this.ui.logConsole(`已加载地图: ${this.currentMap.displayName} (BattleBit × CS2 低模瞬启引擎)`);
  }

  // =========================================================================
  // BattleBit Destructible Cover Runtime (Crates, Double Doors & Cascades)
  // =========================================================================
  damageDestructible(id, dmg, hitPoint = null, impulseDir = null) {
    if (id == null || dmg <= 0) return false;
    const d = this._destructibleMap.get(id);
    if (!d || d.destroyed) return false;

    d.hp = Math.max(0, d.hp - dmg);
    const b = d.bounds;
    const refPos = hitPoint || (b
      ? this._vTmp6.set((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, (b.minZ + b.maxZ) * 0.5)
      : this.camera.position);
    const dist = refPos.distanceTo(this.getListenerPos());
    const pan = this.getSpatialPan(refPos);

    if (d.hp > 0) {
      const frac = d.hp / Math.max(1, d.maxHp || 140);
      const nextStage = frac < 0.34 ? 2 : (frac < 0.67 ? 1 : 0);
      if (nextStage > 0 && d.crackMesh && nextStage !== d.damageStage) {
        const mat = this.textures.getDamageOverlayMaterial?.(nextStage);
        if (mat) d.crackMesh.material = mat;
        d.crackMesh.visible = true;
        d.damageStage = nextStage;
      }
      if (dist < 36) this.sound.playWoodCrack?.(dist, pan);
      return false;
    }

    // Shatter destructible cover cleanly!
    d.destroyed = true;
    d.damageStage = 3;
    if (d.collider) d.collider.disabled = true;
    if (d.radarWall) d.radarWall.disabled = true;
    if (d.mesh) {
      d.mesh.visible = false;
      d.mesh.layers.set(1);
    }
    if (d.crackMesh) d.crackMesh.visible = false;
    if (Array.isArray(d.extraVisuals)) {
      for (let i = 0; i < d.extraVisuals.length; i++) {
        if (d.extraVisuals[i]) d.extraVisuals[i].visible = false;
      }
    }
    if (b) {
      this.world.clearDecalsInBox?.(b);
      this.world.snapDropsAndC4InBox?.(b, this.currentMap ? this.currentMap.colliders : []);
      this.world.spawnWoodShatterDebris?.(b, impulseDir || null, d.isDoor ? 18 : 14);
    }
    this.sound.playWoodShatter?.(dist, pan, !!d.isDoor);

    // Cascade stacked upper crates so no floating crate ever remains!
    if (Array.isArray(d.cascadeChildren)) {
      for (let i = 0; i < d.cascadeChildren.length; i++) {
        const cRef = d.cascadeChildren[i];
        const childId = (typeof cRef === 'object' && cRef !== null) ? cRef.id : cRef;
        if (childId != null) this.damageDestructible(childId, 9999, null, impulseDir);
      }
    }
    return true;
  }

  damageDestructiblesInRadius(origin, radius, maxDmg) {
    if (!origin || !this.currentMap || !Array.isArray(this.currentMap.destructibles)) return;
    const r = Math.max(0.1, radius);
    const list = this.currentMap.destructibles;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (!d || d.destroyed || !d.bounds) continue;
      const b = d.bounds;
      const cx = Math.max(b.minX, Math.min(origin.x, b.maxX));
      const cy = Math.max(b.minY, Math.min(origin.y, b.maxY));
      const cz = Math.max(b.minZ, Math.min(origin.z, b.maxZ));
      const dist = Math.hypot(origin.x - cx, origin.y - cy, origin.z - cz);
      if (dist <= r) {
        const falloff = 1 - dist / r;
        const dmg = Math.max(1, Math.round(maxDmg * (0.28 + 0.72 * falloff * falloff)));
        const midX = (b.minX + b.maxX) * 0.5 - origin.x;
        const midY = (b.minY + b.maxY) * 0.5 - origin.y + 0.6;
        const midZ = (b.minZ + b.maxZ) * 0.5 - origin.z;
        const mLen = Math.hypot(midX, midY, midZ) || 1;
        const impDir = this._vTmp5.set(midX / mLen, midY / mLen, midZ / mLen);
        const hitPt = this._vTmp4.set(cx, cy, cz);
        this.damageDestructible(d.id, dmg, hitPt, impDir);
      }
    }
  }

  resetDestructibles() {
    if (!this.currentMap || !Array.isArray(this.currentMap.destructibles)) return;
    const list = this.currentMap.destructibles;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (!d) continue;
      d.hp = d.maxHp;
      d.destroyed = false;
      d.damageStage = 0;
      if (d.collider) d.collider.disabled = false;
      if (d.radarWall) d.radarWall.disabled = false;
      if (d.mesh) {
        d.mesh.visible = true;
        d.mesh.layers.set(0);
      }
      if (d.crackMesh) d.crackMesh.visible = false;
      if (Array.isArray(d.extraVisuals)) {
        for (let j = 0; j < d.extraVisuals.length; j++) {
          if (d.extraVisuals[j]) d.extraVisuals[j].visible = true;
        }
      }
    }
  }

  _buildAmbientParticles(isIce) {
    if (this.ambientParticles) {
      this.scene.remove(this.ambientParticles);
      this.ambientParticles.geometry.dispose();
      this.ambientParticles.material.dispose();
      this.ambientParticles = null;
    }
    const count = isIce ? 360 : 220;
    const span = isIce ? 46 : 86;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3]     = (Math.random() - 0.5) * span;
      positions[i * 3 + 1] = 0.5 + Math.random() * 14;
      positions[i * 3 + 2] = (Math.random() - 0.5) * span;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: isIce ? 0xf2faff : 0xf2dbb0,
      size: isIce ? 0.14 : 0.11,
      transparent: true,
      opacity: isIce ? 0.65 : 0.32,
      depthWrite: false
    });
    this.ambientParticles = new THREE.Points(geo, mat);
    this.ambientParticles.userData = { isIce, span };
    this.scene.add(this.ambientParticles);
  }

  _updateAmbientParticles(dt) {
    if (!this.ambientParticles) return;
    const { isIce, span } = this.ambientParticles.userData;
    const pos = this.ambientParticles.geometry.attributes.position;
    const arr = pos.array;
    const fallSpeed = isIce ? 1.45 : 0.18;
    const driftX = isIce ? 0.45 : 0.65;
    for (let i = 0; i < pos.count; i++) {
      const idx = i * 3;
      arr[idx]     += driftX * dt;
      arr[idx + 1] -= fallSpeed * dt;
      if (arr[idx + 1] < 0.2) arr[idx + 1] = 14.5;
      if (arr[idx] > span * 0.5) arr[idx] = -span * 0.5;
    }
    pos.needsUpdate = true;
  }

  startNewMatch({ map, botsPerTeam, difficulty, playerName }) {
    this.botsPerTeam = Math.max(1, Math.min(6, botsPerTeam || 5));
    this.difficulty = difficulty || 'NORMAL';
    this.playerName = playerName || 'Player';
    this.loadMap(map || 'de_dust2');
    this._clearActors();
    this._lastPurchaseRound = -1;
    this._lastPurchasePhase = '';
    this.ui.resetRoundHud?.(true);
    this.matchActive = true;
  }

  _clearActors() {
    for (const a of this.actors) {
      if (a.mesh) this.scene.remove(a.mesh);
    }
    this.actors = [];
    this.bots = [];
    this.player = null;
    this.spectateTarget = null;
  }

  joinTeam(team, classIndex = 0) {
    this._clearActors();

    // Create Player
    this.player = new Actor('player', this.playerName, team, true, classIndex);
    this.player.buildMesh(this.scene, this.packLoader, this.assets);
    this.actors.push(this.player);

    // Populate Teammate Bots & Enemy Bots
    const tCount = this.botsPerTeam - (team === TEAMS.T ? 1 : 0);
    const ctCount = this.botsPerTeam - (team === TEAMS.CT ? 1 : 0);

    for (let i = 0; i < tCount; i++) {
      this._spawnBot(TEAMS.T, i);
    }
    for (let i = 0; i < ctCount; i++) {
      this._spawnBot(TEAMS.CT, i);
    }

    this._lastPurchaseRound = -1;
    this._lastPurchasePhase = '';
    this._prevPlayerPosValid = false;
    this._physAccum = 0;
    if (this.player) this.player.roundPurchases = [];
    this.ui.resetRoundHud?.(true);
    this.round.resetMatch();
  }

  _spawnBot(team, idx) {
    const names = BOT_NAMES[team];
    const name = names[idx % names.length] + (idx >= names.length ? `_${idx}` : '');
    const actor = new Actor(`bot_${team}_${idx}_${Math.random().toString(36).slice(2, 5)}`, name, team, false, idx % 4);
    actor.buildMesh(this.scene, this.packLoader, this.assets);
    const brain = new BotBrain(actor);
    this.actors.push(actor);
    this.bots.push(brain);
    return brain;
  }

  requestPointerLock() {
    try {
      if (this.renderer.domElement.requestPointerLock) {
        const res = this.renderer.domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch (_) {}
  }

  // =========================================================================
  // Input Handling (Authentic CS 1.6 Keybindings!)
  // =========================================================================
  _cancelGrenadePinPull(actor = this.player) {
    if (actor && actor.grenadeHolding) {
      actor.grenadeHolding = null;
      if (actor === this.player) {
        this.viewModel.setGrenadePinPull?.(false, 'far');
      }
    }
  }

  _syncRoundPurchasesReset() {
    if (!this.player || !this.round) return;
    const roundChanged = this.round.roundNumber !== this._lastPurchaseRound;
    const enteredFreeze = this.round.phase === 'FREEZE' && this._lastPurchasePhase !== 'FREEZE';
    if (roundChanged || enteredFreeze) {
      this._lastPurchaseRound = this.round.roundNumber;
      this.player.roundPurchases = [];
    }
    this._lastPurchasePhase = this.round.phase;
  }

  _cancelPlayerAds(resetBlend = false) {
    this._adsToggleActive = false;
    this._wasPlayerAds = false;
    if (this.player) {
      this.player.adsActive = false;
      this.player.zoomLevel = 0;
      this.player.savedZoomLevel = 0;
      this.player.scopeRezoomTimer = 0;
      if (resetBlend) {
        this.player.adsBlend = 0;
        this.player.adsTime = 0;
      }
    }
  }

  _clearInputState() {
    for (const k of Object.keys(this.keys)) this.keys[k] = false;
    this.mouseDownL = false;
    this.mouseDownR = false;
    this.mouseConsumedL = false;
    this.mouseBufferedUntil = 0;
    this._pendingInspect = false;
    this._cancelGrenadePinPull(this.player);
    this._cancelPlayerAds(false);
    if (this.ui) this.ui.setScoreboard(false);
  }

  _extractDigitKey(e) {
    // Works reliably even under Chinese IME or Shift held!
    if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
    if (/^Numpad[0-9]$/.test(e.code)) return e.code.slice(6);
    return e.key;
  }

  _bindInputs() {
    // Clear stuck movement/fire/scoreboard state immediately on window blur or PointerLock exit!
    window.addEventListener('blur', () => this._clearInputState());
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.renderer.domElement) {
        this._clearInputState();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.ui.consoleOpen) {
        if (e.code === 'Backquote' || e.code === 'Escape') {
          e.preventDefault();
          this.ui.toggleConsole(false);
        }
        return;
      }

      // Filter OS key-repeat so holding Q/B/1-5/R/G never spams animations or toggles!
      if (e.repeat) return;

      if (e.code === 'Backquote') {
        e.preventDefault();
        this.ui.toggleConsole();
        return;
      }

      // Team / Class select keys (IME-safe!)
      if (this.ui.teamMenuOpen || this.ui.classMenuTeam) {
        if (this.ui.handleTeamKey(this._extractDigitKey(e))) {
          e.preventDefault();
        }
        return;
      }

      // Buy Menu hotkeys (Escape backs out 1 level; B closes; keeps PointerLock alive for fast B-4-2 buying!)
      if (this.ui.buyMenuOpen) {
        if (e.code === 'KeyB') {
          e.preventDefault();
          this.ui.closeBuyMenu(true);
          return;
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          this.ui.handleBuyKey('Escape');
          return;
        }
        if (e.code === 'Backspace') {
          e.preventDefault();
          this.ui.handleBuyKey('Backspace');
          return;
        }
        if (e.code === 'F1') { e.preventDefault(); if (this.canPlayerBuy()) this.autoBuy(this.player); this.ui.closeBuyMenu(true); return; }
        if (e.code === 'F2') { e.preventDefault(); if (this.canPlayerBuy()) this.reBuy(this.player); this.ui.closeBuyMenu(true); return; }
        if (this.ui.handleBuyKey(this._extractDigitKey(e))) {
          e.preventDefault();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (this.ui.controlsOpen) {
          this.ui.controlsOpen = false;
          this.ui.el.controlsModal.classList.add('hidden');
        } else if (!this.ui.mainMenuOpen && this.matchActive) {
          this.ui.openMainMenu();
        } else if (this.ui.mainMenuOpen && this.matchActive) {
          this.ui.closeMainMenu();
          this.requestPointerLock();
        }
        return;
      }

      if (this.ui.mainMenuOpen || !this.matchActive) return;

      if (e.code === 'Tab') {
        e.preventDefault();
        this.ui.setScoreboard(true);
        return;
      }

      this.keys[e.code] = true;

      if (!this.player) return;

      if (e.code === 'KeyM') {
        this.ui.openTeamMenu();
        return;
      }

      if (e.code === 'KeyB') {
        this.ui.toggleBuyMenu();
        return;
      }
      if (e.code === 'F1') {
        e.preventDefault();
        if (this.canPlayerBuy()) this.autoBuy(this.player);
        return;
      }
      if (e.code === 'F2') {
        e.preventDefault();
        if (this.canPlayerBuy()) this.reBuy(this.player);
        return;
      }

      if (!this.player.alive) {
        if (e.code === 'Space') {
          e.preventDefault();
          this._cycleSpectate();
        }
        return;
      }

      if (e.code === 'Digit1') this._playerSwitchSlot(1);
      else if (e.code === 'Digit2') this._playerSwitchSlot(2);
      else if (e.code === 'Digit3') this._playerSwitchSlot(3);
      else if (e.code === 'Digit4') this._playerSwitchSlot(4);
      else if (e.code === 'Digit5') this._playerSwitchSlot(5);
      else if (e.code === 'KeyQ') this._playerSwitchSlot(this.player.lastSlot);
      else if (e.code === 'KeyV') this._handleWeaponToggleKey();
      else if (e.code === 'KeyF') {
        if (this.player.alive && !this.player.reloading && this.elapsedTime >= this.player.drawEndTime) {
          const inAds = !!(this.player.adsActive || this.player.zoomLevel > 0 || (this.player.adsBlend || 0) > 0.04 || (this.viewModel.adsBlend || 0) > 0.04);
          if (inAds) {
            this._cancelPlayerAds(false);
            this._pendingInspect = true;
          } else {
            this._pendingInspect = false;
            const started = this.viewModel.triggerInspect?.();
            if (started !== false) this.sound.playInspectFoley?.();
          }
        }
      }
      else if (e.code === 'KeyR') this.startReload(this.player);
      else if (e.code === 'KeyG') this.dropActiveWeapon(this.player);
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Tab') {
        this.ui.setScoreboard(false);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      if (!this.player || !this.player.alive) return;
      // Clamp anomalous Chrome PointerLock high-DPI spikes (>220px single packet)
      const mx = Math.max(-220, Math.min(220, e.movementX));
      const my = Math.max(-220, Math.min(220, e.movementY));
      // Continuous BattleBit focal-length mouse sensitivity scaling across hipfire, iron/holo ADS, and 2.2x/4.5x scope!
      const DEG2RAD = Math.PI / 180;
      const liveFov = this.camera.fov || 78;
      const zoomScale = Math.tan(liveFov * 0.5 * DEG2RAD) / Math.tan(78 * 0.5 * DEG2RAD);
      this.player.yaw -= mx * this.sensitivity * zoomScale;
      const dPitch = -my * this.sensitivity * zoomScale;
      // Authentic intuitive spray control: pulling mouse down naturally bleeds off upward punchAngle (hipfire & ADS!)
      if (dPitch < 0 && this.player.punchAngle.x > 0.1) {
        const adsB = Math.max(0, Math.min(1, this.player.adsBlend || 0));
        const pullDeg = Math.abs(dPitch) * (180 / Math.PI) * (0.45 + 0.15 * adsB);
        this.player.punchAngle.x = Math.max(0, this.player.punchAngle.x - pullDeg);
      }
      this.player.pitch = Math.max(-Math.PI * 0.485, Math.min(Math.PI * 0.485, this.player.pitch + dPitch));
      this.viewModel.addMouseSway(mx, my);
    });

    window.addEventListener('mousedown', (e) => {
      // Permanently block mouse side-buttons (Back/Forward) from navigating away from the match!
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        return;
      }
      if (this.ui.isAnyOverlayOpen() || !this.matchActive) return;
      if (e.button === 0 || e.button === 2) e.preventDefault();
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.sound.init();
        this.requestPointerLock();
        return;
      }
      if (!this.player) return;
      if (!this.player.alive) {
        if (e.button === 0) this._cycleSpectate();
        return;
      }
      if (e.button === 0) {
        this.mouseDownL = true;
        this._clickSubDt = Math.max(0, Math.min(0.032, (performance.now() - this._lastFramePerfNow) / 1000));
      } else if (e.button === 2) {
        this.mouseDownR = true;
      }

      // CS2 3-Mode Grenade Pin-Pull (LMB = far, RMB = short, LMB+RMB = mid; throws on release!)
      const activeDef = this.player.getActiveWeaponDef();
      if (activeDef && activeDef.type === 'grenade' && (e.button === 0 || e.button === 2)) {
        if (this.round.phase !== 'FREEZE' && !this.player.reloading &&
            this.elapsedTime >= this.player.nextFireTime &&
            this.elapsedTime >= this.player.drawEndTime &&
            this.player.inventory.grenades.length > 0) {
          if (!this.player.grenadeHolding) {
            const mode = (this.mouseDownL && this.mouseDownR) ? 'mid' : (e.button === 2 ? 'short' : 'far');
            this.player.grenadeHolding = mode;
            this.viewModel.setGrenadePinPull?.(true, mode);
            this.sound.playPinPull?.();
          } else if (this.mouseDownL && this.mouseDownR && this.player.grenadeHolding !== 'mid') {
            this.player.grenadeHolding = 'mid';
            this.viewModel.setGrenadePinPull?.(true, 'mid');
          }
          this.mouseConsumedL = true;
        }
        return;
      }

      if (e.button === 0) {
        this.mouseConsumedL = false;
        // 85ms input buffer prevents fast semi-auto pistol/AWP clicks from EVER getting dropped between frames!
        this.mouseBufferedUntil = this.elapsedTime + 0.085;
      } else if (e.button === 2) {
        this._handleRightClick();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2 || e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
      if (e.button === 0) {
        this.mouseDownL = false;
        this.mouseConsumedL = false;
      } else if (e.button === 2) {
        this.mouseDownR = false;
      }

      if ((e.button === 0 || e.button === 2) && this.player && this.player.alive && this.player.grenadeHolding) {
        const releaseMode = this.player.grenadeHolding;
        this.player.grenadeHolding = null;
        this.viewModel.setGrenadePinPull?.(false, releaseMode);
        if (this.round.phase !== 'FREEZE' && this.player.getActiveWeaponDef()?.type === 'grenade') {
          this.player.pendingThrowMode = releaseMode;
          this.fireWeapon(this.player, 0);
        }
      }
    });

    window.addEventListener('auxclick', (e) => {
      if (e.button === 1 || e.button === 2 || e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    });
    window.addEventListener('dragstart', (e) => e.preventDefault());

    window.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      if (!this.player || !this.player.alive) return;
      if (this.elapsedTime - this._lastWheelTime < 0.08) return; // 80ms wheel debounce!
      this._lastWheelTime = this.elapsedTime;
      const avail = [1, 2, 3, 4, 5].filter(s => {
        if (s === 1) return !!this.player.inventory.primary;
        if (s === 2) return !!this.player.inventory.pistol;
        if (s === 3) return true;
        if (s === 4) return this.player.inventory.grenades.length > 0;
        if (s === 5) return this.player.inventory.hasC4;
        return false;
      });
      const idx = avail.indexOf(this.player.activeSlot);
      const next = avail[(idx + (e.deltaY > 0 ? 1 : -1) + avail.length) % avail.length];
      if (next) this._playerSwitchSlot(next);
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _playerSwitchSlot(slot) {
    if (!this.player || !this.player.alive) return;
    if (this.player.switchSlot(slot, this.elapsedTime)) {
      this._cancelGrenadePinPull(this.player);
      this._cancelPlayerAds(true);
      this._pendingInspect = false;
      // Clean Q->Q sniper quick-switch: cancel residual burst/bolt/rezoom timers & stale weapon notices!
      this.player.burstQueue = 0;
      this.player.savedZoomLevel = 0;
      this.player.scopeRezoomTimer = 0;
      this.ui.clearWeaponNotice?.();
      this.sound.cancelWeaponSfx(); // Immediately cancels pending reload/bolt clicks!
      const st = this.player.getActiveWeaponState();
      const def = this.player.getActiveWeaponDef();
      this.viewModel.equip(st.id, st.silenced, def.drawTime);
      this.viewModel.setVisible(!this.thirdPerson);
      this.sound.playDraw();
      this._updateCameraFov(true);
    }
  }

  _handleWeaponToggleKey() {
    const p = this.player;
    if (!p || !p.alive || p.reloading || this.elapsedTime < p.drawEndTime) return;
    if (this.elapsedTime - this._lastToggleKeyTime < 0.15) return; // 150ms debounce against accidental double-triggers
    const def = p.getActiveWeaponDef();
    const st = p.getActiveWeaponState();

    // Sniper 2.2x <-> 4.5x magnification toggle while scoped/ADS (KeyV)
    if (def.hasScope) {
      if (p.zoomLevel > 0 || p.adsActive) {
        this._lastToggleKeyTime = this.elapsedTime;
        p.savedZoomLevel = 0;
        p.scopeRezoomTimer = 0;
        p.zoomLevel = p.zoomLevel === 2 ? 1 : 2;
        this.sound.playScope();
        this._updateCameraFov(false);
        this.ui.showCenterNotice(p.zoomLevel === 2 ? '倍镜切换: 4.5x' : '倍镜切换: 2.2x', 0.9, true);
      }
      return;
    }

    if (def.hasSilencer) {
      this._lastToggleKeyTime = this.elapsedTime;
      st.silenced = !st.silenced;
      this.viewModel.setSilenced(st.silenced);
      this.sound.playClick(0, 950, 0.24, true);
      p.nextFireTime = this.elapsedTime + 0.55;
      this.ui.showCenterNotice(st.silenced ? '已安装消音器 (Silencer Attached)' : '已卸下消音器 (Silencer Detached)', 1.2, true);
      return;
    }

    if (def.hasBurst) {
      this._lastToggleKeyTime = this.elapsedTime;
      st.burstMode = !st.burstMode;
      this.sound.playClick(0, 1600, 0.20);
      this.ui.showCenterNotice(st.burstMode ? '切换为三连发模式 (Burst-Fire)' : '切换为标准射击模式', 1.2, true);
    }
  }

  _handleRightClick() {
    const p = this.player;
    if (!p || !p.alive) return;
    const def = p.getActiveWeaponDef();

    // Melee Knife Heavy Stab
    if (def.type === 'melee') {
      if (!p.reloading && this.elapsedTime >= p.drawEndTime) {
        this._performKnifeAttack(p, true);
      }
      return;
    }

    // Universal BattleBit ADS across ALL 12 firearms (slot 1 & slot 2)!
    if (def.slot === 1 || def.slot === 2) {
      // Pressing RMB immediately cancels any active or queued weapon inspect so ADS responds with 0 delay!
      this._pendingInspect = false;
      if (this.viewModel.inspectTimer > 0) {
        if (typeof this.viewModel._cancelInspect === 'function') this.viewModel._cancelInspect(false);
        else this.viewModel.inspectTimer = 0;
      }
      if (this.adsToggleMode) {
        if (this._adsToggleActive) {
          this._adsToggleActive = false;
          if (def.hasScope) {
            p.zoomLevel = 0;
            p.savedZoomLevel = 0;
            p.scopeRezoomTimer = 0;
          }
        } else if (!p.reloading && this.elapsedTime >= p.drawEndTime) {
          this._adsToggleActive = true;
          if (def.hasScope) {
            p.savedZoomLevel = 0;
            p.scopeRezoomTimer = 0;
            p.zoomLevel = 1;
            this.sound.playScope();
          }
        }
      } else if (def.hasScope && !p.reloading && this.elapsedTime >= p.drawEndTime && p.zoomLevel === 0) {
        p.savedZoomLevel = 0;
        p.scopeRezoomTimer = 0;
        p.zoomLevel = 1;
        this.sound.playScope();
      }
    }
  }

  _updateCameraFov(instant = true) {
    if (!this.player) return;
    const wDef = this.player.getActiveWeaponDef();
    const adsB = Math.max(0, Math.min(1, this.player.adsBlend || 0));
    let targetFov = 78;
    if (this.player.alive) {
      if (wDef.hasScope && this.player.zoomLevel > 0) {
        targetFov = this.player.zoomLevel === 2 ? 17 : 35;
      } else if (wDef.slot === 1 || wDef.slot === 2) {
        targetFov = 78 + ((wDef.adsFov ?? 60) - 78) * adsB;
      }
    }
    this._targetBaseFov = targetFov;
    if (instant) {
      this._currentBaseFov = targetFov;
      this.player.currentFov = targetFov;
      if (Math.abs(this.camera.fov - targetFov) > 0.01) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }
      const vmFov = this.player.alive ? (72 + ((wDef.adsVmFov ?? 54) - 72) * adsB) : 72;
      this._currentVmFov = vmFov;
      if (Math.abs(this.vmCamera.fov - vmFov) > 0.01) {
        this.vmCamera.fov = vmFov;
        this.vmCamera.updateProjectionMatrix();
      }
    }
  }

  _applyCameraFov(dt) {
    if (!this.player) return;
    const wDef = this.player.getActiveWeaponDef();
    const adsB = this.player.alive ? Math.max(0, Math.min(1, this.player.adsBlend || 0)) : 0;
    const scoped = !!(this.player.alive && wDef.hasScope && this.player.zoomLevel > 0 && adsB > 0.72);

    // Sync world camera FOV (78 -> def.adsFov for iron/holo, 35/17 for sniper scope)
    let desiredBase = 78;
    if (this.player.alive) {
      if (wDef.hasScope && this.player.zoomLevel > 0) {
        const scopeFov = this.player.zoomLevel === 2 ? 17 : 35;
        desiredBase = adsB > 0.72 ? scopeFov : (78 + (scopeFov - 78) * adsB);
      } else if (wDef.slot === 1 || wDef.slot === 2) {
        desiredBase = 78 + ((wDef.adsFov ?? 60) - 78) * adsB;
      }
    }
    this._targetBaseFov = desiredBase;
    const diff = this._targetBaseFov - this._currentBaseFov;
    if (Math.abs(diff) > 0.04) {
      this._currentBaseFov += diff * (1 - Math.exp(-42.0 * dt));
    } else {
      this._currentBaseFov = this._targetBaseFov;
    }

    // Subtle shot FOV kick (attenuated 0.35x during iron/holo ADS, 0 inside sniper scope!)
    const rawKick = (this.player.alive && !scoped && !this.thirdPerson && typeof this.viewModel.getFovKick === 'function')
      ? this.viewModel.getFovKick()
      : 0;
    const kickScale = scoped ? 0 : (1 - adsB * 0.65);
    const fovKick = Number.isFinite(rawKick) ? Math.max(-0.5, Math.min(2.0, rawKick)) * kickScale : 0;
    const nextFov = Math.max(12, Math.min(90, this._currentBaseFov + fovKick));
    if (Math.abs(this.camera.fov - nextFov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
    this.player.currentFov = this.camera.fov;

    // Sync Viewmodel camera FOV (72 -> def.adsVmFov) for crisp BattleBit sight framing!
    const targetVmFov = (this.player.alive && (wDef.slot === 1 || wDef.slot === 2))
      ? (72 + ((wDef.adsVmFov ?? 54) - 72) * adsB)
      : 72;
    this._currentVmFov += (targetVmFov - this._currentVmFov) * (1 - Math.exp(-42.0 * dt));
    if (Math.abs(this.vmCamera.fov - this._currentVmFov) > 0.01) {
      this.vmCamera.fov = this._currentVmFov;
      this.vmCamera.updateProjectionMatrix();
    }
  }

  // =========================================================================
  // Buying, Economy & Weapon Drops
  // =========================================================================
  canPlayerBuy() {
    const p = this.player;
    if (!p || !p.alive || !this.currentMap) return false;
    if (this.round.buyTimeLeft <= 0 && this.round.phase !== 'FREEZE') return false;
    const zone = this.currentMap.buyZones[p.team];
    return isPointInZone(p.pos, zone);
  }

  buyWeapon(actor, weaponId) {
    if (actor === this.player) this._syncRoundPurchasesReset();
    if (actor === this.player && !this.canPlayerBuy()) {
      this.sound.playDryFire();
      this.ui.showCenterNotice('不在购买区或购买时间已结束！', 1.4);
      return false;
    }
    const def = WEAPONS[weaponId];
    if (!def) return false;

    // Prevent wasting money buying the exact same primary/pistol already carried!
    if ((def.slot === 1 && actor.inventory.primary?.id === weaponId) ||
        (def.slot === 2 && actor.inventory.pistol?.id === weaponId)) {
      if (actor === this.player) {
        actor.refillAmmo();
        this.sound.playDryFire();
        this.ui.showCenterNotice(`已装备 ${def.displayName}（已补满弹药）`, 1.2);
      }
      return false;
    }

    if (actor.money < def.price) {
      if (actor === this.player) {
        this.sound.playDryFire();
        this.ui.showCenterNotice('资金不足！', 1.4);
      }
      return false;
    }

    if (def.slot === 4) {
      const cnt = actor.inventory.grenades.filter(g => g === weaponId).length;
      if (cnt >= (def.maxCarry || 1)) {
        if (actor === this.player) {
          this.sound.playDryFire();
          this.ui.showCenterNotice('该投掷物携带已达上限！', 1.4);
        }
        return false;
      }
    }

    let droppedRef = null;
    if (def.slot === 1 && actor.inventory.primary) {
      droppedRef = this._dropSlotWeapon(actor, 1);
    } else if (def.slot === 2 && actor.inventory.pistol) {
      droppedRef = this._dropSlotWeapon(actor, 2);
    }

    actor.money -= def.price;
    actor.giveWeapon(weaponId, def.slot === 1 || def.slot === 2);
    if (actor === this.player) {
      if (def.slot === 1 || def.slot === 2) this._cancelPlayerAds(true);
      this.sound.playBuy();
      this.ui.showMoneyDelta(-def.price);
      const st = actor.getActiveWeaponState();
      this.viewModel.equip(st.id, st.silenced, actor.getActiveWeaponDef().drawTime);
      this.viewModel.setVisible(!this.thirdPerson);
      // Clean per-round buy snapshot (fixes F2 Rebuy accumulating entire match history!)
      if (!actor.roundBuySnapshot) actor.roundBuySnapshot = [];
      actor.roundBuySnapshot = actor.roundBuySnapshot.filter(id => WEAPONS[id]?.slot !== def.slot || def.slot === 4);
      actor.roundBuySnapshot.push(weaponId);
      actor.lastBuyList = [...actor.roundBuySnapshot];
      if (!actor.roundPurchases) actor.roundPurchases = [];
      actor.roundPurchases.push({ kind: 'weapon', weaponId, slot: def.slot, price: def.price, droppedRef });
    }
    actor.updateWeaponVisual();
    return true;
  }

  buyEquipment(actor, equipId) {
    if (actor === this.player) this._syncRoundPurchasesReset();
    if (actor === this.player && !this.canPlayerBuy()) {
      this.sound.playDryFire();
      this.ui.showCenterNotice('不在购买区或购买时间已结束！', 1.4);
      return false;
    }
    const prevArmor = actor.armor;
    const prevHelmet = actor.hasHelmet;
    const prevDefuse = actor.hasDefuseKit;
    let price = 0;
    if (equipId === 'kevlar') {
      if (actor.armor >= 100) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice('防弹衣护甲已满！', 1.2); }
        return false;
      }
      price = ECONOMY.KEVLAR_PRICE;
      if (actor.money < price) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice('资金不足！', 1.2); }
        return false;
      }
      actor.money -= price;
      actor.armor = 100;
    } else if (equipId === 'helmet') {
      if (actor.armor >= 100 && actor.hasHelmet) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice('已装备全套头盔与防弹衣！', 1.2); }
        return false;
      }
      price = actor.armor >= 100 ? ECONOMY.HELMET_UPGRADE : ECONOMY.HELMET_PRICE;
      if (actor.money < price) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice('资金不足！', 1.2); }
        return false;
      }
      actor.money -= price;
      actor.armor = 100;
      actor.hasHelmet = true;
    } else if (equipId === 'defuse') {
      if (actor.team !== TEAMS.CT || actor.hasDefuseKit) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice(actor.hasDefuseKit ? '已拥有拆弹器！' : '仅反恐精英可购买拆弹器', 1.2); }
        return false;
      }
      price = ECONOMY.DEFUSE_KIT_PRICE;
      if (actor.money < price) {
        if (actor === this.player) { this.sound.playDryFire(); this.ui.showCenterNotice('资金不足！', 1.2); }
        return false;
      }
      actor.money -= price;
      actor.hasDefuseKit = true;
    }
    if (actor === this.player) {
      if (!actor.roundPurchases) actor.roundPurchases = [];
      actor.roundPurchases.push({ kind: 'equip', equipId, price, prevArmor, prevHelmet, prevDefuse });
      this.sound.playBuy();
      this.ui.showMoneyDelta(-price);
    }
    return true;
  }

  _actorStillOwnsPurchase(actor, rec) {
    if (!actor || !rec) return false;
    if (rec.kind === 'weapon') {
      if (rec.slot === 1) return actor.inventory.primary?.id === rec.weaponId;
      if (rec.slot === 2) return actor.inventory.pistol?.id === rec.weaponId;
      if (rec.slot === 4) return actor.inventory.grenades.includes(rec.weaponId);
      return false;
    }
    if (rec.kind === 'equip') {
      if (rec.equipId === 'kevlar') return actor.armor >= 100;
      if (rec.equipId === 'helmet') return actor.hasHelmet && actor.armor >= 100;
      if (rec.equipId === 'defuse') return !!actor.hasDefuseKit;
    }
    return false;
  }

  getRefundablePurchase(actor, filter = null) {
    if (!actor || !actor.alive) return null;
    if (actor === this.player) {
      this._syncRoundPurchasesReset();
      if (!this.canPlayerBuy()) return null;
    }
    const list = actor.roundPurchases;
    if (!Array.isArray(list) || list.length === 0) return null;
    for (let i = list.length - 1; i >= 0; i--) {
      const rec = list[i];
      if (filter) {
        if (filter.weaponId && rec.weaponId !== filter.weaponId) continue;
        if (filter.equipId && rec.equipId !== filter.equipId) continue;
      }
      if (this._actorStillOwnsPurchase(actor, rec)) {
        return { rec, index: i };
      }
    }
    return null;
  }

  refundLastPurchase(actor = this.player) {
    return this.refundItem(actor, null);
  }

  refundItem(actor, filter = null) {
    if (!actor || !actor.alive) return false;
    if (actor === this.player) {
      this._syncRoundPurchasesReset();
      if (!this.canPlayerBuy()) {
        this.sound.playDryFire();
        this.ui.showCenterNotice('不在购买区或购买时间已结束，无法退还！', 1.4);
        return false;
      }
    }
    const found = this.getRefundablePurchase(actor, filter);
    if (!found) return false;

    const { rec, index } = found;
    actor.roundPurchases.splice(index, 1);

    const reclaimDropped = (ref) => {
      if (!ref) return null;
      const idx = this.world.droppedWeapons.indexOf(ref);
      if (idx === -1) return null;
      this.world.droppedWeapons.splice(idx, 1);
      if (ref.mesh) this.scene.remove(ref.mesh);
      return {
        id: ref.weaponId,
        clip: ref.clip,
        reserve: ref.reserve,
        silenced: !!ref.silenced,
        burstMode: !!ref.burstMode
      };
    };

    if (rec.kind === 'weapon') {
      if (rec.slot === 1) {
        actor.inventory.primary = reclaimDropped(rec.droppedRef);
        if (actor.activeSlot === 1 && !actor.inventory.primary) {
          const fallback = actor.getBestFallbackSlot(1);
          if (actor === this.player) this._playerSwitchSlot(fallback);
          else actor.switchSlot(fallback, this.elapsedTime);
        } else if (actor === this.player && actor.activeSlot === 1 && actor.inventory.primary) {
          const st = actor.getActiveWeaponState();
          this.viewModel.equip(st.id, st.silenced, actor.getActiveWeaponDef().drawTime);
          this.viewModel.setVisible(!this.thirdPerson);
          this._updateCameraFov();
        }
      } else if (rec.slot === 2) {
        const restored = reclaimDropped(rec.droppedRef);
        if (restored) {
          actor.inventory.pistol = restored;
        } else {
          // Never leave player without a sidearm: restore clean default starter pistol
          const starterId = actor.team === TEAMS.T ? 'glock18' : 'usp';
          const starterDef = WEAPONS[starterId];
          actor.inventory.pistol = {
            id: starterId,
            clip: starterDef.clipSize,
            reserve: starterDef.maxReserve,
            silenced: false,
            burstMode: false
          };
        }
        if (actor === this.player && actor.activeSlot === 2) {
          const st = actor.getActiveWeaponState();
          this.viewModel.equip(st.id, st.silenced, actor.getActiveWeaponDef().drawTime);
          this.viewModel.setVisible(!this.thirdPerson);
          this._updateCameraFov();
        }
      } else if (rec.slot === 4) {
        const gIdx = actor.inventory.grenades.lastIndexOf(rec.weaponId);
        if (gIdx !== -1) actor.inventory.grenades.splice(gIdx, 1);
        if (actor.activeSlot === 4 && actor.inventory.grenades.length === 0) {
          const fallback = actor.getBestFallbackSlot(4);
          if (actor === this.player) this._playerSwitchSlot(fallback);
          else actor.switchSlot(fallback, this.elapsedTime);
        } else if (actor === this.player && actor.activeSlot === 4) {
          const st = actor.getActiveWeaponState();
          this.viewModel.equip(st.id, st.silenced, actor.getActiveWeaponDef().drawTime);
          this.viewModel.setVisible(!this.thirdPerson);
        }
      }
      if (actor.roundBuySnapshot) {
        const snapIdx = actor.roundBuySnapshot.lastIndexOf(rec.weaponId);
        if (snapIdx !== -1) actor.roundBuySnapshot.splice(snapIdx, 1);
        actor.lastBuyList = [...actor.roundBuySnapshot];
      }
    } else if (rec.kind === 'equip') {
      if (rec.equipId === 'kevlar' || rec.equipId === 'helmet') {
        actor.armor = rec.prevArmor;
        actor.hasHelmet = rec.prevHelmet;
      } else if (rec.equipId === 'defuse') {
        actor.hasDefuseKit = rec.prevDefuse;
      }
    }

    actor.money = Math.min(ECONOMY.MAX_MONEY, actor.money + rec.price);
    actor.updateWeaponVisual();
    if (actor === this.player) {
      this.sound.playRefund?.();
      this.ui.showMoneyDelta(rec.price);
    }
    return true;
  }

  autoBuy(actor) {
    if (!actor || !actor.alive) return;
    if (actor === this.player && !this.canPlayerBuy()) return;
    const isCT = actor.team === TEAMS.CT;
    if (!actor.hasHelmet && actor.money >= (actor.armor >= 100 ? 350 : 1000)) this.buyEquipment(actor, 'helmet');
    else if (actor.armor < 100 && actor.money >= 650) this.buyEquipment(actor, 'kevlar');

    if (!actor.inventory.primary) {
      const order = isCT ? ['m4a1', 'famas', 'mp5'] : ['ak47', 'galil', 'mp5'];
      for (const id of order) {
        if (actor.money >= WEAPONS[id].price) {
          this.buyWeapon(actor, id);
          break;
        }
      }
    }
    if (isCT && !actor.hasDefuseKit && actor.money >= 200) this.buyEquipment(actor, 'defuse');
    if (actor.money >= 300) this.buyWeapon(actor, 'hegrenade');
    if (actor.money >= 200) this.buyWeapon(actor, 'flashbang');
    actor.refillAmmo();
  }

  reBuy(actor) {
    if (!actor || !actor.alive) return;
    if (actor === this.player && !this.canPlayerBuy()) return;
    if (!actor.lastBuyList || actor.lastBuyList.length === 0) {
      this.autoBuy(actor);
      return;
    }
    if (!actor.hasHelmet) this.buyEquipment(actor, 'helmet');
    const snapshot = [...actor.lastBuyList];
    for (const wid of snapshot) {
      const def = WEAPONS[wid];
      if (!def) continue;
      if (def.slot === 1 && actor.inventory.primary?.id === wid) continue;
      if (def.slot === 2 && actor.inventory.pistol?.id === wid) continue;
      this.buyWeapon(actor, wid);
    }
    if (actor.team === TEAMS.CT && !actor.hasDefuseKit) this.buyEquipment(actor, 'defuse');
    actor.refillAmmo();
  }

  dropActiveWeapon(actor) {
    if (!actor || !actor.alive) return;
    if (actor.activeSlot !== 1 && actor.activeSlot !== 2) return;
    this._dropSlotWeapon(actor, actor.activeSlot);
    const fallback = actor.getBestFallbackSlot(actor.activeSlot);
    if (actor === this.player) this._playerSwitchSlot(fallback);
    else actor.switchSlot(fallback, this.elapsedTime);
    actor.updateWeaponVisual();
  }

  _getSafeDropPos(actor) {
    const fwdX = -Math.sin(actor.yaw), fwdZ = -Math.cos(actor.yaw);
    const cand = new THREE.Vector3(actor.pos.x + fwdX * 0.72, actor.pos.y, actor.pos.z + fwdZ * 0.72);
    // Keep drop out of solid walls if facing point-blank into a wall
    if (this.currentMap && !hasLineOfSight(
      new THREE.Vector3(actor.pos.x, actor.pos.y + 0.5, actor.pos.z),
      new THREE.Vector3(cand.x, actor.pos.y + 0.5, cand.z),
      this.currentMap.colliders, []
    )) {
      cand.set(actor.pos.x, actor.pos.y, actor.pos.z);
    }
    // Snap vertically down to floor below drop point (never float in mid-air if dropped mid-jump; skip destroyed cover!)
    let floorY = 0;
    if (this.currentMap) {
      for (const c of this.currentMap.colliders) {
        if (c.disabled) continue;
        if (cand.x >= c.minX && cand.x <= c.maxX && cand.z >= c.minZ && cand.z <= c.maxZ && c.maxY <= actor.pos.y + 0.25 && c.maxY > floorY) {
          floorY = c.maxY;
        }
      }
    }
    cand.y = floorY;
    return cand;
  }

  _dropSlotWeapon(actor, slot) {
    const st = slot === 1 ? actor.inventory.primary : actor.inventory.pistol;
    if (!st) return null;
    const dropPos = this._getSafeDropPos(actor);
    const prevLen = this.world.droppedWeapons.length;
    this.world.spawnDroppedWeapon(st.id, dropPos, st.clip, st.reserve, false, { silenced: st.silenced, burstMode: st.burstMode });
    if (slot === 1) actor.inventory.primary = null;
    else actor.inventory.pistol = null;
    return this.world.droppedWeapons.length > prevLen ? this.world.droppedWeapons[this.world.droppedWeapons.length - 1] : null;
  }

  startReload(actor) {
    if (!actor || !actor.alive || actor.reloading) return;
    const def = actor.getActiveWeaponDef();
    const st = actor.getActiveWeaponState();
    if (!def.clipSize || st.clip >= def.clipSize || st.reserve <= 0) return;

    actor.reloading = true;
    actor.reloadEndTime = this.elapsedTime + def.reloadTime;
    actor.adsActive = false;
    actor.zoomLevel = 0;
    actor.savedZoomLevel = 0;
    actor.scopeRezoomTimer = 0;
    actor.burstQueue = 0;
    if (actor === this.player) {
      this._adsToggleActive = false;
      this._pendingInspect = false;
      this.viewModel.setVisible(!this.thirdPerson);
      this.viewModel.startReload(def.reloadTime);
      this.sound.playReload(def.reloadTime);
      this._updateCameraFov(false);
    }
  }

  finishReload(actor) {
    const def = actor.getActiveWeaponDef();
    const st = actor.getActiveWeaponState();
    actor.reloading = false;
    if (!def.clipSize) return;
    const need = def.clipSize - st.clip;
    const take = Math.min(need, st.reserve);
    st.clip += take;
    st.reserve -= take;
  }

  fireWeapon(actor, botExtraSpread = 0) {
    const now = this.elapsedTime;
    if (!actor.alive || actor.reloading || now < actor.nextFireTime || now < actor.drawEndTime) return false;
    if (this.round.phase === 'FREEZE') return false;

    const def = actor.getActiveWeaponDef();
    const st = actor.getActiveWeaponState();

    // Melee Knife
    if (def.type === 'melee') {
      this._performKnifeAttack(actor, false);
      return true;
    }

    // Grenade Throw (CS2 3-mode far/mid/short throw + wall-clearance + knife fallback when all slots empty!)
    if (def.type === 'grenade') {
      if (actor.inventory.grenades.length === 0) return false;
      const throwMode = actor.pendingThrowMode || 'far';
      actor.pendingThrowMode = null;
      actor.grenadeHolding = null;
      const idx = actor.activeGrenadeIdx % actor.inventory.grenades.length;
      const gType = actor.inventory.grenades.splice(idx, 1)[0];
      const eye = this._getEyePos(actor);
      const dir = this._getAimDirection(actor, 0, 0);
      actor.triggerThrowAnim();
      this.world.throwGrenade(actor, gType, eye.clone().addScaledVector(dir, 0.48), dir, this.currentMap.colliders, throwMode);
      this.sound.playRadioChirp();
      if (actor === this.player) {
        this.viewModel.setGrenadePinPull?.(false, throwMode);
        this.ui.addRadioMessage(actor.name, 'Fire in the hole!');
        this.sound.announce('Fire in the hole!', false);
        const nextSlot = actor.inventory.grenades.length > 0 ? 4 : actor.getBestFallbackSlot(4);
        this._playerSwitchSlot(nextSlot);
      }
      actor.nextFireTime = now + 0.5;
      return true;
    }

    if (def.type === 'c4') return false;

    if (st.clip <= 0) {
      if (actor === this.player) this.sound.playDryFire();
      if (st.reserve > 0) this.startReload(actor);
      actor.nextFireTime = now + 0.25;
      return false;
    }

    // Real sequential 3-round burst queue for Glock/FAMAS (fires 3 actual timed bullets 65ms apart!)
    if (def.hasBurst && st.burstMode && actor.burstQueue === 0 && st.clip > 1) {
      actor.burstQueue = Math.min(2, st.clip - 1);
      actor.burstNextTime = now + 0.065;
      actor.nextFireTime = now + Math.max(0.32, def.fireRate * 3.1);
    } else if (actor.burstQueue === 0) {
      actor.nextFireTime = now + def.fireRate;
    }

    return this._fireSingleBullet(actor, def, st, botExtraSpread);
  }

  _estimateSubTickVel(actor) {
    if (actor !== this.player || !actor.onGround) return null;
    const subDt = this._clickSubDt;
    this._clickSubDt = 0;
    if (!subDt || subDt <= 0.0005) return null;
    const speed = Math.hypot(actor.vel.x, actor.vel.z);
    if (speed < 0.05) return 0;

    let f = 0, s = 0;
    if (!this.ui.isAnyOverlayOpen() && this.round.phase !== 'FREEZE') {
      if (this.keys.KeyW) f += 1;
      if (this.keys.KeyS) f -= 1;
      if (this.keys.KeyD) s += 1;
      if (this.keys.KeyA) s -= 1;
    }
    const len = Math.hypot(f, s);
    let brakeMult = 1.0;
    if (len > 0) {
      f /= len; s /= len;
      const sinY = Math.sin(actor.yaw), cosY = Math.cos(actor.yaw);
      const wishX = -sinY * f + cosY * s;
      const wishZ = -cosY * f - sinY * s;
      const dot = (actor.vel.x * wishX + actor.vel.z * wishZ) / speed;
      if (dot < (PLAYER_PHYSICS.COUNTER_STRAFE_DOT ?? -0.25)) {
        brakeMult = PLAYER_PHYSICS.COUNTER_STRAFE_BRAKE ?? 2.6;
      } else if (dot > 0.25) {
        return speed;
      }
    }
    const control = Math.max(speed, PLAYER_PHYSICS.SV_STOPSPEED);
    const drop = control * PLAYER_PHYSICS.SV_FRICTION * brakeMult * subDt;
    return Math.max(0, speed - drop);
  }

  _fireSingleBullet(actor, def, st, botExtraSpread = 0) {
    const now = this.elapsedTime;
    if (st.clip <= 0) return false;
    st.clip -= 1;

    // 1. Compute spread FIRST using CURRENT accuracy + CS2 sub-tick velocity; punchBulletMult -> 1.00x dead-on at full ADS!
    const subTickVel = this._estimateSubTickVel(actor);
    const spread = computeFireSpread(actor, def, !!st.silenced, now, subTickVel) + botExtraSpread;
    const DEG2RAD = Math.PI / 180;
    const adsB = Math.max(0, Math.min(1, actor.adsBlend || 0));
    const punchBulletMult = 1.55 - 0.55 * adsB;
    const punchPitchRad = actor.punchAngle.x * punchBulletMult * DEG2RAD;
    const punchYawRad = -actor.punchAngle.y * punchBulletMult * DEG2RAD;

    const dist = actor.pos.distanceTo(this.getListenerPos());
    const pan = this.getSpatialPan(actor.pos);
    const inTunnel = this._isPointInTunnel(actor.pos);
    const lowAmmoFrac = def.clipSize > 0 ? (st.clip / def.clipSize) : 1;
    this.sound.playShot(def.sound || 'ak47', !!st.silenced, actor === this.player ? 0 : dist, actor === this.player ? 0 : pan, inTunnel, lowAmmoFrac);
    if (actor === this.player) {
      this.ui.triggerRadarNoise?.(st.silenced ? 11.5 : 28.0, true);
    }
    actor.muzzleFlashTimer = 0.055;
    actor.triggerFireAnim(def.type === 'sniper' ? 1.6 : (def.type === 'shotgun' ? 1.45 : 1.0));

    if (!st.silenced) {
      const diffCfg = DIFFICULTY[this.difficulty] || DIFFICULTY.NORMAL;
      for (const b of this.bots) {
        if (b.actor.team !== actor.team) {
          b.notifySound(actor.pos, b.actor.pos.distanceTo(actor.pos), diffCfg);
        }
      }
    }

    const eye = this._getEyePos(actor, this._vTmp1);
    const totalRays = def.pellets || 1;
    const baseDmg = (st.silenced && def.silencedDamage) ? def.silencedDamage : def.damage;

    // Aggregate per-target shotgun pellet hits so M3 triggers 1 crisp hit sound & clean tagging instead of 9 clipped stacks!
    const aggregatedHits = new Map();

    for (let r = 0; r < totalRays; r++) {
      const rx = ((Math.random() + Math.random()) - 1.0) * spread;
      const ry = ((Math.random() + Math.random()) - 1.0) * spread;
      const dir = this._getAimDirection(actor, rx + punchYawRad, ry + punchPitchRad, this._vTmp2);

      const res = castBulletRay(
        eye, dir, 120, actor, this.actors,
        this.currentMap.shootMeshes, def.penetration ?? 1
      );

      // CS2 Reactive Smoke: bullets passing through active smoke clouds temporarily punch micro-holes!
      if (this.world.smokes.length > 0 && this.world.punchSmokeHole && (r === 0 || r % 3 === 0)) {
        const rayLen = eye.distanceTo(res.endPoint);
        for (let si = 0; si < this.world.smokes.length; si++) {
          const sm = this.world.smokes[si];
          if (!sm.active) continue;
          const smR = sm.radius || 4.4;
          const sx = sm.pos.x - eye.x, sy = sm.pos.y - eye.y, sz = sm.pos.z - eye.z;
          const rawProj = sx * dir.x + sy * dir.y + sz * dir.z;
          if (rawProj < -smR || rawProj > rayLen + smR) continue;
          const proj = Math.max(Math.min(rayLen, 0.8), Math.min(rayLen, rawProj));
          const hx = eye.x + dir.x * proj;
          const hy = eye.y + dir.y * proj;
          const hz = eye.z + dir.z * proj;
          const dSq = (hx - sm.pos.x) ** 2 + (hy - sm.pos.y) ** 2 + (hz - sm.pos.z) ** 2;
          if (dSq < smR * smR) {
            this.world.punchSmokeHole(this._vTmp3.set(hx, hy, hz), 0.85, 0.9);
          }
        }
      }

      if (actor !== this.player || def.type === 'sniper' || Math.random() < 0.45) {
        const startPt = this._vTmp3.copy(eye).addScaledVector(dir, 0.7);
        startPt.y -= 0.08 * (1 - adsB * 0.72);
        this.world.spawnTracer(startPt, res.endPoint);
      }

      for (const imp of res.worldImpacts) {
        let shattered = false;
        if (imp.destructibleId != null) {
          const woodDmg = def.pellets
            ? Math.max(8, Math.round(baseDmg * 0.85))
            : Math.round(baseDmg * (def.type === 'sniper' ? 1.35 : 1.0));
          shattered = this.damageDestructible(imp.destructibleId, woodDmg, imp.point, dir);
        }
        if (!shattered) {
          this.world.spawnBulletDecal(imp.point, imp.normal, imp.surface);
        }
        if (r === 0 || totalRays === 1) {
          const iDist = imp.point.distanceTo(this.getListenerPos());
          const iPan = this.getSpatialPan(imp.point);
          if (iDist < 24 && !shattered) {
            if (typeof this.sound.playImpact === 'function') {
              this.sound.playImpact(imp.surface || 'stone', iDist, iPan);
            } else if (iDist < 16) {
              this.sound.playRicochet(iDist, iPan);
            }
          }
        }
      }

      for (const h of res.hits) {
        if (h.target.team === actor.team) continue;
        const isHead = h.zone === 'head';
        const hasHelmetHit = isHead && h.target.hasHelmet && h.target.armor > 0;
        const zoneMult = isHead ? (def.headMult || 4.0) : (h.zone === 'legs' ? 0.75 : 1.0);
        // Realistic shotgun range falloff beyond 12m (prevents cross-map shotgun sniping)
        const distFalloff = def.type === 'shotgun' ? Math.max(0.22, 1.0 - Math.max(0, (h.dist || 0) - 10) * 0.032) : 1.0;
        let rawDmg = baseDmg * zoneMult * h.damageMult * distFalloff;

        const armoredZone = hasHelmetHit || (!isHead && h.zone !== 'legs' && h.target.armor > 0);
        if (armoredZone && h.target.armor > 0) {
          const pen = def.armorRatio || 0.65;
          const armorDmg = rawDmg * (1 - pen) * 0.5;
          h.target.armor = Math.max(0, h.target.armor - armorDmg);
          rawDmg *= pen;
        }

        const finalDmg = Math.max(1, Math.round(rawDmg));
        const rec = aggregatedHits.get(h.target);
        if (rec) {
          rec.dmg += finalDmg;
          if (isHead) { rec.isHead = true; rec.hasHelmet = rec.hasHelmet || hasHelmetHit; rec.point = h.point; }
          rec.armored = rec.armored || armoredZone;
        } else {
          aggregatedHits.set(h.target, {
            target: h.target, dmg: finalDmg, isHead, hasHelmet: hasHelmetHit,
            armored: armoredZone, point: h.point, dir: dir.clone(), wallbang: h.wallbang
          });
        }
      }
    }

    // Apply aggregated combat impacts with crisp audio, blood, sparks, hitmarker & directional flinch!
    const isPlayerShooter = actor === this.player;
    for (const hit of aggregatedHits.values()) {
      const wasAlive = hit.target.alive;
      this.world.spawnBlood(hit.point, hit.isHead ? 16 : 8, hit.dir);
      if (hit.hasHelmet) this.world.spawnHelmetSparks(hit.point);

      applyHitTagging(hit.target, hit.dmg, hit.isHead, hit.armored);
      hit.target.triggerHitFlinch(hit.isHead, hit.dir);
      hit.target.deathDir.copy(hit.dir).setY(0).normalize();

      const hitDist = hit.point.distanceTo(this.getListenerPos());
      const hitPan = this.getSpatialPan(hit.point);
      if (hit.isHead) this.sound.playHeadshot(hitDist, hit.hasHelmet, hitPan, isPlayerShooter);
      else if (hit.armored) this.sound.playHitArmor(hitDist, hitPan, isPlayerShooter);
      else this.sound.playHitFlesh(hitDist, hitPan, isPlayerShooter);

      this.applyDamage(actor, hit.target, hit.dmg, def.name, hit.isHead, hit.wallbang);

      if (isPlayerShooter) {
        const killed = wasAlive && !hit.target.alive;
        this.ui.triggerHitmarker(hit.isHead, killed);
      }
    }

    // 2. AFTER firing bullet, update m_iShotsFired & NEXT shot's accuracy penalty (synced with Stage 3 continuous decay!)
    actor.shotsFired++;
    actor.lastShotTime = now;
    actor.decreaseShotsTimer = now + Math.min(0.11, (def.fireRate || 0.095) * 1.08);
    if (def.isPistolAcc) {
      actor.accuracy = Math.max(def.accMin || 0.55, actor.accuracy - (def.accDecayRate || 0.25) * 0.34);
    } else if (def.accCubicDiv) {
      const s = actor.shotsFired;
      actor.accuracy = Math.min(def.accMax ?? 1.25, ((s * s * s) / def.accCubicDiv) + (def.accOffset ?? 0.35));
    }

    // Apply ReGameDLL KickBack to spring-damped punchAngle
    const kbTable = (st.silenced && def.kickBackSilenced) ? def.kickBackSilenced : def.kickBack;
    if (kbTable) {
      const hSpeed = Math.hypot(actor.vel.x, actor.vel.z);
      const kbParams = !actor.onGround ? kbTable.air
        : (hSpeed > PLAYER_PHYSICS.MOVE_SPREAD_THRESH ? kbTable.move
        : (actor.crouching ? kbTable.duck : kbTable.stand));
      applyKickBack(actor, kbParams, def);
    }

    if (isPlayerShooter) {
      this._pendingInspect = false;
      this.viewModel.triggerFire(def.type === 'sniper' ? 1.85 : (def.type === 'shotgun' ? 1.65 : 1.0), !st.silenced);

      const camRight = this._vTmp4.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const camUp = this._vTmp5.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
      const camFwd = this._vTmp6.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const ejectOrigin = this._vTmp7.copy(this.camera.position)
        .addScaledVector(camRight, 0.24 * (1 - adsB * 0.58))
        .addScaledVector(camUp, -0.14 * (1 - adsB * 0.55))
        .addScaledVector(camFwd, 0.36);
      this.world.spawnShellCasing(ejectOrigin, camRight, camUp, camFwd, def.type === 'shotgun', actor.pos.y);

      if (def.hasScope && actor.zoomLevel > 0) {
        actor.savedZoomLevel = actor.zoomLevel;
        actor.scopeRezoomTimer = 0.14;
      }
    }

    if (st.clip === 0 && st.reserve > 0 && !actor.isPlayer) {
      this.startReload(actor);
    }
    return true;
  }

  _performKnifeAttack(actor, isAlt) {
    const now = this.elapsedTime;
    const def = WEAPONS.knife;
    if (now < actor.nextFireTime) return;
    actor.nextFireTime = now + (isAlt ? def.altFireRate : def.fireRate);
    if (actor === this.player) this.viewModel.triggerKnife(isAlt);

    const eye = this._getEyePos(actor);
    const dir = this._getAimDirection(actor, 0, 0);
    const res = castBulletRay(eye, dir, def.range, actor, this.actors, this.currentMap.shootMeshes, 0);

    if (res.hits.length > 0) {
      const h = res.hits[0];
      if (h.target.team !== actor.team) {
        const targetFwd = new THREE.Vector3(-Math.sin(h.target.yaw), 0, -Math.cos(h.target.yaw));
        const attackFwd = new THREE.Vector3(dir.x, 0, dir.z).normalize();
        const isBackstab = isAlt && targetFwd.dot(attackFwd) > 0.5;
        const dmg = isBackstab ? def.backstabDamage : (isAlt ? def.altDamage : def.damage);
        const wasAlive = h.target.alive;
        this.sound.playKnife('flesh', h.point.distanceTo(this.getListenerPos()), this.getSpatialPan(h.point));
        this.world.spawnBlood(h.point, 12, dir);
        h.target.triggerHitFlinch(isBackstab, dir);
        this.applyDamage(actor, h.target, dmg, 'Knife', isBackstab, false);
        if (actor === this.player) this.ui.triggerHitmarker(isBackstab, wasAlive && !h.target.alive);
        return;
      }
    }
    if (res.worldImpacts.length > 0) {
      const imp = res.worldImpacts[0];
      const pt = imp.point;
      let shattered = false;
      if (imp.destructibleId != null) {
        shattered = this.damageDestructible(imp.destructibleId, 65, pt, dir);
      }
      if (!shattered) {
        this.sound.playKnife('wall', pt.distanceTo(this.getListenerPos()), this.getSpatialPan(pt));
        this.world.spawnBulletDecal(pt, imp.normal, imp.surface);
      }
    } else {
      this.sound.playKnife('air', actor === this.player ? 0 : actor.pos.distanceTo(this.getListenerPos()), actor === this.player ? 0 : this.getSpatialPan(actor.pos));
    }
  }

  applyDamage(attacker, victim, amount, weaponName, headshot, wallbang) {
    if (!victim.alive) return;
    if (victim === this.player && this.godMode) return;

    victim.hp -= amount;
    this.round.recordDamage?.(attacker, victim, amount, victim.hp <= 0, !!headshot);
    if (victim === this.player) {
      this.ui.triggerDamageFlash(attacker && attacker !== victim ? attacker.pos : null);
    }

    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false;
      victim.deaths++;
      victim.planting = false;
      victim.defusing = false;
      victim.zoomLevel = 0;
      victim.burstQueue = 0;

      // Drop primary weapon AND C4 on death (authentic CS 1.6 bomb carrier drop!)
      if (victim.inventory.primary) {
        this._dropSlotWeapon(victim, 1);
      }
      if (victim.inventory.hasC4) {
        victim.inventory.hasC4 = false;
        const c4DropPos = this._getSafeDropPos(victim);
        this.world.spawnDroppedWeapon('c4', c4DropPos, 1, 0, false);
        this.ui.showCenterNotice('C4 炸弹已掉落！', 2.4);
      }
      victim.updateWeaponVisual();

      if (attacker && attacker !== victim) {
        attacker.kills++;
        const wDef = Object.values(WEAPONS).find(w => w.name === weaponName);
        const reward = wDef ? wDef.killReward : 300;
        attacker.money = Math.min(ECONOMY.MAX_MONEY, attacker.money + reward);
        if (attacker === this.player) {
          this.ui.showMoneyDelta(reward);
          this.ui.recordPlayerKill?.(!!headshot);
          this.sound.playKillConfirm?.(!!headshot, attacker.roundKills || 1);
        }
      }

      this.ui.addKillFeed(attacker, victim, weaponName, headshot, wallbang);

      if (victim === this.player) {
        this._cancelGrenadePinPull(this.player);
        this._cancelPlayerAds(true);
        this.sound.cancelWeaponSfx();
        this.ui.closeBuyMenu(false);
        this.viewModel.setVisible(false);
        this._updateCameraFov(true);
        this._cycleSpectate();
      }
    }
  }

  updateC4Plant(actor, site, dt) {
    actor.planting = true;
    const prevStep = Math.floor(actor.plantProgress * 7);
    actor.plantProgress += dt / ROUND_TIMING.PLANT_TIME;
    const curStep = Math.floor(actor.plantProgress * 7);
    if (curStep > prevStep && actor === this.player) {
      this.sound.playC4Keypad();
    }
    if (actor.plantProgress >= 1.0) {
      this.round.onBombPlanted(actor, site);
    }
  }

  updateC4Defuse(actor, dt) {
    if (!actor.defusing && actor === this.player) {
      this.sound.playDefuseStart();
    }
    actor.defusing = true;
    const total = actor.hasDefuseKit ? ROUND_TIMING.DEFUSE_KIT_TIME : ROUND_TIMING.DEFUSE_TIME;
    actor.defuseProgress += dt / total;
    if (actor.defuseProgress >= 1.0) {
      this.round.onBombDefused(actor);
    }
  }

  _onHeExplode(owner, pos) {
    const blastPos = pos.clone();
    blastPos.y += 0.25;
    // CS2 Reactive Smoke + BattleBit Destructible Wood Blast!
    this.world.punchSmokeHole?.(blastPos, 3.2, 3.6);
    this.damageDestructiblesInRadius(blastPos, 8.5, 220);
    for (const a of this.actors) {
      if (!a.alive) continue;
      const dist = a.pos.distanceTo(pos);
      if (dist < WEAPONS.hegrenade.blastRadius) {
        // Wall occlusion: solid walls between HE blast and player cut blast damage by 78%!
        const chest = new THREE.Vector3(a.pos.x, a.pos.y + 1.0, a.pos.z);
        const occluded = !hasLineOfSight(blastPos, chest, this.currentMap.colliders, []);
        const falloff = 1 - dist / WEAPONS.hegrenade.blastRadius;
        let dmg = Math.round((WEAPONS.hegrenade.damage * falloff * falloff + 12 * falloff) * (occluded ? 0.22 : 1.0));
        if (a.armor > 0) dmg = Math.round(dmg * 0.65);
        if (dmg < 1) continue;
        if (owner && a.team === owner.team && a !== owner) continue;
        this.applyDamage(owner, a, dmg, 'HE Grenade', false, false);
      }
    }
  }

  _onFlashDetonate(owner, pos) {
    let playerHeardFlash = false;
    for (const a of this.actors) {
      if (!a.alive) continue;
      const eye = this._getEyePos(a);
      const toFlash = new THREE.Vector3().subVectors(pos, eye);
      const dist = toFlash.length();
      if (dist > WEAPONS.flashbang.blastRadius) continue;

      if (!hasLineOfSight(eye, pos, this.currentMap.colliders, [])) continue;

      const fwd = this._getAimDirection(a, 0, 0);
      const dot = fwd.dot(toFlash.normalize());
      const angleFactor = dot > 0.25 ? 1.0 : (dot > -0.2 ? 0.45 : 0.18);
      const distFactor = Math.max(0.25, 1 - dist / WEAPONS.flashbang.blastRadius);
      const intensity = Math.min(1.0, angleFactor * distFactor * 1.45);
      a.flashBlind = Math.max(a.flashBlind, intensity);

      if (a === this.player) {
        this.sound.playFlashbang(intensity);
        playerHeardFlash = true;
      }
    }
    // Audible crisp pop even when flashbang detonates behind a wall!
    if (!playerHeardFlash) {
      const dist = pos.distanceTo(this.getListenerPos());
      if (dist < 44) this.sound.playFlashbangPop(dist, this.getSpatialPan(pos));
    }
  }

  // =========================================================================
  // Spatial Audio, Spectator & Console Commands
  // =========================================================================
  getListenerPos() {
    return this.camera.position;
  }

  getSpatialPan(worldPos) {
    const right = this._vTmp7.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const toSound = this._vTmp8.subVectors(worldPos, this.camera.position);
    if (toSound.lengthSq() < 0.001) return 0;
    return Math.max(-1, Math.min(1, toSound.normalize().dot(right)));
  }

  playSpatialFootstep(pos, surface) {
    const dist = pos.distanceTo(this.getListenerPos());
    if (dist > 22) return;
    this.sound.playFootstep(surface, dist, this.getSpatialPan(pos));
  }

  _cycleSpectate() {
    if (!this.player) return;
    const mates = this.actors.filter(a => a.alive && a !== this.player && a.team === this.player.team);
    const pool = mates.length > 0 ? mates : this.actors.filter(a => a.alive && a !== this.player);
    if (pool.length === 0) {
      this.spectateTarget = null;
      return;
    }
    const idx = pool.indexOf(this.spectateTarget);
    this.spectateTarget = pool[(idx + 1) % pool.length];
  }

  _getEyePos(actor, out = null) {
    // Player uses live smoothed eyeHeight so bullet origin matches the exact camera elevation during crouch transitions!
    const h = actor.isPlayer ? actor.eyeHeight : (actor.crouching ? PLAYER_PHYSICS.CROUCH_EYE_HEIGHT : PLAYER_PHYSICS.EYE_HEIGHT);
    const target = out || new THREE.Vector3();
    return target.set(actor.pos.x, actor.pos.y + h, actor.pos.z);
  }

  _getAimDirection(actor, spreadYaw = 0, spreadPitch = 0, out = null) {
    this._eTmp.set(actor.pitch + spreadPitch, actor.yaw + spreadYaw, 0, 'YXZ');
    this._qTmp.setFromEuler(this._eTmp);
    const target = out || new THREE.Vector3();
    return target.set(0, 0, -1).applyQuaternion(this._qTmp).normalize();
  }

  execConsoleCommand(raw) {
    this.ui.logConsole(raw);
    const parts = raw.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts[1];

    switch (cmd) {
      case 'help':
        this.ui.logConsole('可用指令: changelevel de_dust2 | changelevel fy_iceworld | mp_restartgame 1 | cl_showfps 0/1 | thirdperson | firstperson | cl_dynamiccrosshair 0/1 | cl_crosshair_recoil 0/1 | cl_crosshair_dot 0/1 | cl_ads_toggle 0/1 | cl_crosshair_size small/medium/large | bot_add | bot_kick | sv_cheats 1 | impulse 101 | god | noclip | sensitivity 2.0');
        break;
      case 'cl_showfps':
        this.showFps = arg !== '0';
        this.ui.logConsole(`cl_showfps = ${this.showFps ? 1 : 0}`);
        break;
      case 'thirdperson':
        this.thirdPerson = true;
        if (this.player) {
          if (this.player.mesh) this.player.mesh.visible = true;
          if (this.player.animController) this.player.animController.setVisualsVisible(true);
        }
        this.viewModel.setVisible(false);
        this.ui.logConsole('已切换至第三人称骨骼预览视角 (输入 firstperson 返回第一人称)');
        break;
      case 'firstperson':
        this.thirdPerson = false;
        if (this.player) {
          if (this.player.animController) {
            if (this.player.mesh) this.player.mesh.visible = true;
            this.player.animController.setVisualsVisible(false);
          } else if (this.player.mesh) {
            this.player.mesh.visible = false;
          }
        }
        if (this.player && this.player.alive) this.viewModel.setVisible(this.player.zoomLevel === 0);
        this.ui.logConsole('已切换回第一人称视角 (First-Person)');
        break;
      case 'cl_dynamiccrosshair':
        this.ui.dynamicCrosshair = arg !== '0';
        if (this.ui.el.chkDynamicXhair) this.ui.el.chkDynamicXhair.checked = this.ui.dynamicCrosshair;
        this.ui.logConsole(`cl_dynamiccrosshair = ${this.ui.dynamicCrosshair ? 1 : 0}`);
        break;
      case 'cl_crosshair_recoil':
        this.ui.followRecoil = arg !== '0';
        if (this.ui.el.chkRecoilXhair) this.ui.el.chkRecoilXhair.checked = this.ui.followRecoil;
        this.ui.logConsole(`cl_crosshair_recoil = ${this.ui.followRecoil ? 1 : 0} (${this.ui.followRecoil ? 'CS2 准星跟随弹道已开启' : '已关闭'})`);
        break;
      case 'cl_crosshair_dot':
        this.ui.setCrosshairDot(arg !== '0');
        this.ui.logConsole(`cl_crosshair_dot = ${this.ui.crosshairDot ? 1 : 0}`);
        break;
      case 'cl_ads_toggle':
        this.adsToggleMode = arg !== '0';
        if (!this.adsToggleMode) this._adsToggleActive = false;
        if (this.ui.el.chkAdsToggle) this.ui.el.chkAdsToggle.checked = this.adsToggleMode;
        this.ui.logConsole(`cl_ads_toggle = ${this.adsToggleMode ? 1 : 0} (${this.adsToggleMode ? '切换机瞄 (Toggle ADS)' : '按住机瞄 (Hold ADS)'})`);
        break;
      case 'cl_crosshair_size':
        if (['small', 'medium', 'large'].includes((arg || '').toLowerCase())) {
          this.ui.setCrosshairSize(arg.toLowerCase());
          if (this.ui.el.selXhairSize) this.ui.el.selXhairSize.value = arg.toLowerCase();
          this.ui.logConsole(`cl_crosshair_size = ${arg.toLowerCase()}`);
        } else {
          this.ui.logConsole('用法: cl_crosshair_size small | medium | large');
        }
        break;
      case 'changelevel':
      case 'map':
        if (arg === 'de_dust2' || arg === 'fy_iceworld') {
          this.ui.closeBuyMenu(false);
          this.ui.el.teamMenu.classList.add('hidden');
          this.ui.teamMenuOpen = false;
          this.loadMap(arg);
          this._lastPurchaseRound = -1;
          this._lastPurchasePhase = '';
          this._prevPlayerPosValid = false;
          this._physAccum = 0;
          this._crouchEyeVel = 0;
          if (this.player) this.player.roundPurchases = [];
          this._cancelGrenadePinPull(this.player);
          this.ui.resetRoundHud?.(true);
          if (this.matchActive && this.player) this.round.resetMatch();
          this.ui.toggleConsole(false);
        } else {
          this.ui.logConsole('未知地图，可用: de_dust2, fy_iceworld');
        }
        break;
      case 'mp_restartgame':
      case 'restart':
        if (this.matchActive) {
          this._lastPurchaseRound = -1;
          this._lastPurchasePhase = '';
          this._prevPlayerPosValid = false;
          this._physAccum = 0;
          this._crouchEyeVel = 0;
          if (this.player) this.player.roundPurchases = [];
          this._cancelGrenadePinPull(this.player);
          this.ui.resetRoundHud?.(true);
          this.round.resetMatch();
          this.ui.logConsole('比赛已重新开始！');
          this.ui.toggleConsole(false);
        }
        break;
      case 'sv_cheats':
        this.svCheats = arg === '1';
        this.ui.logConsole(`sv_cheats = ${this.svCheats ? 1 : 0}`);
        break;
      case 'impulse':
        if (arg === '101' && this.player) {
          this.player.money = ECONOMY.MAX_MONEY;
          this.player.refillAmmo();
          this.ui.logConsole('金钱已加满至 $16000！');
        }
        break;
      case 'god':
        this.godMode = !this.godMode;
        this.ui.logConsole(`无敌模式 (god): ${this.godMode ? 'ON' : 'OFF'}`);
        break;
      case 'noclip':
        this.noclip = !this.noclip;
        this.ui.logConsole(`穿墙飞行 (noclip): ${this.noclip ? 'ON' : 'OFF'}`);
        break;
      case 'setpos':
        if (this.player && parts.length >= 4) {
          const x = parseFloat(parts[1]), y = parseFloat(parts[2]), z = parseFloat(parts[3]);
          if (!isNaN(x) && !isNaN(y) && !isNaN(z)) {
            this.player.pos.set(x, y, z);
            this.player.vel.set(0, 0, 0);
            this._prevPlayerPos.copy(this.player.pos);
            this._prevPlayerPosValid = true;
            this._physAccum = 0;
            this.ui.logConsole(`坐标已设为 (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
          }
        } else {
          this.ui.logConsole('用法: setpos x y z');
        }
        break;
      case 'setang':
        if (this.player && parts.length >= 3) {
          const pitchDeg = parseFloat(parts[1]), yawDeg = parseFloat(parts[2]);
          if (!isNaN(pitchDeg) && !isNaN(yawDeg)) {
            this.player.pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, pitchDeg * Math.PI / 180));
            this.player.yaw = yawDeg * Math.PI / 180;
            this.ui.logConsole(`视角已设为 pitch=${pitchDeg}° yaw=${yawDeg}°`);
          }
        } else {
          this.ui.logConsole('用法: setang pitchDeg yawDeg');
        }
        break;
      case 'kill':
        if (this.player && this.player.alive) {
          const prevGod = this.godMode;
          this.godMode = false;
          this.applyDamage(this.player, this.player, 999, 'World', false, false);
          this.godMode = prevGod;
          this.ui.logConsole('已执行自杀指令 (kill)。');
        }
        break;
      case 'bot_add':
        if (this.matchActive) {
          const team = arg === 'ct' ? TEAMS.CT : (arg === 't' ? TEAMS.T : (Math.random() < 0.5 ? TEAMS.T : TEAMS.CT));
          const b = this._spawnBot(team, this.bots.length);
          const sp = this.currentMap.spawns[team][0];
          b.actor.resetForRound(sp, false);
          b.buyForRound(this.currentMap.mode, this);
          this.ui.logConsole(`已添加机器人 ${b.actor.name} (${team})`);
        }
        break;
      case 'bot_kick':
        for (const b of this.bots) {
          if (b.actor.mesh) this.scene.remove(b.actor.mesh);
        }
        this.bots = [];
        this.actors = this.player ? [this.player] : [];
        this.ui.logConsole('已踢出所有机器人。');
        break;
      case 'sensitivity':
        if (!isNaN(parseFloat(arg))) {
          const v = Math.max(0.2, Math.min(10, parseFloat(arg)));
          this.sensitivity = v * 0.0022;
          this.ui.el.inpSens.value = v;
          this.ui.el.lblSens.textContent = v.toFixed(1);
          this.ui.logConsole(`鼠标灵敏度已设为 ${v}`);
        }
        break;
      default:
        this.ui.logConsole(`未知指令: ${cmd} (输入 help 查看指令表)`);
    }
  }

  // =========================================================================
  // Main Simulation & Render Loop
  // =========================================================================
  _updatePlayer(dt) {
    const p = this.player;
    if (!p) return;
    this._syncRoundPurchasesReset();

    // Decay flashbang blindness
    if (p.flashBlind > 0) {
      p.flashBlind = Math.max(0, p.flashBlind - dt * 0.34);
    }
    if (p.spottedTimer > 0) p.spottedTimer -= dt;

    if (!p.alive) {
      this._prevPlayerPosValid = false;
      this._physAccum = 0;
      // Smoothly interpolated spectator camera following living teammate (zero hard jump + wall collision check!)
      if (!this.spectateTarget || !this.spectateTarget.alive) {
        this._cycleSpectate();
        this._specCamReady = false;
      }
      if (this.spectateTarget) {
        const t = this.spectateTarget;
        const backX = Math.sin(t.yaw), backZ = Math.cos(t.yaw);
        const anchor = this._vTmp1.set(t.pos.x, t.pos.y + 1.52, t.pos.z);
        const desired = this._vTmp2.set(t.pos.x + backX * 2.55, t.pos.y + 2.02, t.pos.z + backZ * 2.55);
        const safePos = this._resolveCameraBoom(anchor, desired, this._vTmp3);
        if (!this._specCamReady) {
          this._specCamPos.copy(safePos);
          this._specCamReady = true;
        } else {
          this._specCamPos.lerp(safePos, 1 - Math.exp(-10 * dt));
        }
        this.camera.position.copy(this._specCamPos);
        this.camera.lookAt(anchor.x - backX * 2.5, anchor.y - 0.12, anchor.z - backZ * 2.5);
      }
      return;
    }
    this._specCamReady = false;

    // Complete reload if timer elapsed
    if (p.reloading && this.elapsedTime >= p.reloadEndTime) {
      this.finishReload(p);
    }

    const canControl = !this.ui.isAnyOverlayOpen();
    const isFreeze = this.round.phase === 'FREEZE';
    const isLive = this.round.phase === 'LIVE';

    // Handle C4 Plant & Defuse strictly during LIVE phase!
    const holdE = canControl && !!this.keys.KeyE;
    let isBusyPlantDefuse = false;

    if (isLive && p.team === TEAMS.T && p.inventory.hasC4 && !this.round.bombPlanted) {
      const inSite = this.currentMap.bombSites.find(s => isPointInZone(p.pos, s));
      const wantPlant = inSite && (holdE || (p.activeSlot === 5 && this.mouseDownL));
      if (wantPlant && p.onGround) {
        if (p.activeSlot !== 5) this._playerSwitchSlot(5);
        this.updateC4Plant(p, inSite, dt);
        isBusyPlantDefuse = true;
      } else {
        p.planting = false;
        p.plantProgress = 0;
      }
    } else {
      p.planting = false;
      p.plantProgress = 0;
    }

    if (isLive && p.team === TEAMS.CT && this.round.bombPlanted && this.world.plantedC4) {
      const distC4 = p.pos.distanceTo(this.world.plantedC4.pos);
      if (holdE && distC4 < 2.6) {
        this.updateC4Defuse(p, dt);
        isBusyPlantDefuse = true;
      } else {
        p.defusing = false;
        p.defuseProgress = 0;
      }
    } else {
      p.defusing = false;
      p.defuseProgress = 0;
    }

    // Movement vector from WASD
    let f = 0, s = 0;
    if (canControl && !isFreeze && !isBusyPlantDefuse) {
      if (this.keys.KeyW) f += 1;
      if (this.keys.KeyS) f -= 1;
      if (this.keys.KeyD) s += 1;
      if (this.keys.KeyA) s -= 1;
    }
    const len = Math.hypot(f, s);
    if (len > 0) { f /= len; s /= len; }

    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    const wishX = -sinY * f + cosY * s;
    const wishZ = -cosY * f - sinY * s;

    const wantCrouch = canControl && (!!this.keys.ControlLeft || !!this.keys.ControlRight || !!this.keys.KeyC);
    p.walking = canControl && (!!this.keys.ShiftLeft || !!this.keys.ShiftRight);
    const jump = canControl && !isFreeze && !isBusyPlantDefuse && !!this.keys.Space;

    const wDef = p.getActiveWeaponDef();
    const wSt = p.getActiveWeaponState();
    const isFirearm = wDef.slot === 1 || wDef.slot === 2;
    if (this._pendingInspect) {
      if (!canControl || p.reloading || isBusyPlantDefuse) {
        this._pendingInspect = false;
      } else if ((p.adsBlend || 0) <= 0.04 && (this.viewModel.adsBlend || 0) <= 0.04) {
        this._pendingInspect = false;
        const started = this.viewModel.triggerInspect?.();
        if (started !== false) this.sound.playInspectFoley?.();
      }
    }
    const canAdsNow = !!(isFirearm && canControl && !p.reloading && !isBusyPlantDefuse && this.elapsedTime >= p.drawEndTime && !this._pendingInspect && !(this.viewModel.inspectTimer > 0));
    let wantAds = false;
    if (canAdsNow) {
      wantAds = this.adsToggleMode ? this._adsToggleActive : this.mouseDownR;
    } else if (this.adsToggleMode && (!isFirearm || p.reloading || isBusyPlantDefuse)) {
      this._adsToggleActive = false;
    }

    // Handle AWP/Scout delayed unscope + bolt cycle + optional re-zoom (honoring Hold/Toggle ADS!)
    if (wDef.hasScope) {
      if (p.scopeRezoomTimer > 0) {
        p.scopeRezoomTimer -= dt;
        if (p.scopeRezoomTimer <= 0 && p.zoomLevel > 0) {
          p.zoomLevel = 0;
        }
        wantAds = false;
      } else if (p.savedZoomLevel > 0) {
        if (this.elapsedTime >= p.nextFireTime && !p.reloading) {
          const stillWantScope = this.adsToggleMode ? this._adsToggleActive : this.mouseDownR;
          if (stillWantScope && canControl && canAdsNow) {
            p.zoomLevel = p.savedZoomLevel;
            wantAds = true;
            this.sound.playScope();
          } else {
            p.zoomLevel = 0;
            wantAds = false;
          }
          p.savedZoomLevel = 0;
        } else {
          // Stay cleanly unscoped throughout bolt-action cycling!
          p.zoomLevel = 0;
          wantAds = false;
        }
      } else if (wantAds && p.zoomLevel === 0) {
        p.zoomLevel = 1;
        this.sound.playScope();
      } else if (!wantAds && p.zoomLevel > 0) {
        p.zoomLevel = 0;
      }
    } else if (p.zoomLevel !== 0) {
      p.zoomLevel = 0;
    }

    p.adsActive = wantAds;
    if (wantAds !== this._wasPlayerAds) {
      this._wasPlayerAds = wantAds;
      if (isFirearm && !wDef.hasScope) {
        this.sound.playAdsToggle?.(wantAds);
      }
    }

    const isFiring = !!(
      p.burstQueue > 0 ||
      (wDef.auto && canControl && !isFreeze && !isBusyPlantDefuse && this.mouseDownL && !p.reloading && wDef.clipSize > 0 && wSt && wSt.clip > 0)
    );
    dropPunchAngle(p.punchAngle, dt, isFiring);
    updateWeaponAccuracyDecay(p, wDef, this.elapsedTime, dt);

    // 128Hz Fixed-Timestep Player Physics + Sub-Frame Camera Position Interpolation (0-latency yaw/pitch!)
    const adsBlend = Math.max(0, Math.min(1, p.adsBlend || 0));
    const baseSpeedMult = wDef.speedMult || 0.92;
    const adsSpeedMult = (wDef.hasScope && wDef.scopedSpeedMult)
      ? wDef.scopedSpeedMult
      : (wDef.adsSpeedMult ?? 0.65);
    const speedMult = isFirearm ? (baseSpeedMult + (adsSpeedMult - baseSpeedMult) * adsBlend) : baseSpeedMult;
    const maxSpeed = isFreeze ? 0 : PLAYER_PHYSICS.BASE_SPEED * speedMult;

    if (!this._prevPlayerPosValid || this._prevPlayerPos.distanceToSquared(p.pos) > 4.0) {
      this._prevPlayerPos.copy(p.pos);
      this._prevPlayerPosValid = true;
      this._physAccum = 0;
    }

    const fixedDt = this._physStep;
    this._physAccum = Math.min(0.05, this._physAccum + dt);
    const moveOpts = this._moveOpts;
    moveOpts.maxSpeed = maxSpeed;
    moveOpts.crouch = wantCrouch;
    moveOpts.walk = p.walking;
    moveOpts.jump = jump;
    moveOpts.noclip = this.noclip;

    let surface = 'sand';
    let totalSteppedDeltaY = 0;
    let maxLandedVy = 0;
    while (this._physAccum >= fixedDt) {
      this._prevPlayerPos.copy(p.pos);
      const stepRes = resolveEntityMovement(p, wishX, wishZ, moveOpts, this.currentMap.colliders, fixedDt);
      resolveActorSeparation(p, this.actors, fixedDt);
      surface = stepRes.surface;
      totalSteppedDeltaY += stepRes.steppedDeltaY;
      if (stepRes.landedVy > maxLandedVy) maxLandedVy = stepRes.landedVy;
      this._physAccum -= fixedDt;
    }
    const alpha = this._physAccum / fixedDt;
    this._interpPlayerPos.lerpVectors(this._prevPlayerPos, p.pos, alpha);

    // Smooth stair step-up/down vertical offset (eliminates jarring camera jumps on stairs/ramps!)
    if (Math.abs(totalSteppedDeltaY) > 0.004) {
      this.stepSmoothY = Math.max(-0.45, Math.min(0.45, this.stepSmoothY - totalSteppedDeltaY));
    }
    this.stepSmoothY *= Math.exp(-15.5 * dt);

    // Tactile landing thud sound + radar noise ring!
    if (maxLandedVy > 3.8) {
      this.sound.playLand(Math.min(1.0, maxLandedVy / 10.0), surface);
      this.ui.triggerRadarNoise?.(16.0, false);
    }

    // Critically-damped smooth crouch S-curve eyeHeight + cushioned landing dip + V_CalcBob + sv_rollangle
    const targetEye = p.crouching ? PLAYER_PHYSICS.CROUCH_EYE_HEIGHT : PLAYER_PHYSICS.EYE_HEIGHT;
    const crouchOmega = 17.5;
    const crouchErr = p.eyeHeight - targetEye;
    const crouchExp = Math.exp(-crouchOmega * dt);
    const crouchTemp = (this._crouchEyeVel + crouchOmega * crouchErr) * dt;
    this._crouchEyeVel = (this._crouchEyeVel - crouchOmega * crouchTemp) * crouchExp;
    p.eyeHeight = targetEye + (crouchErr + crouchTemp) * crouchExp;
    if (Math.abs(p.eyeHeight - targetEye) < 0.0005 && Math.abs(this._crouchEyeVel) < 0.001) {
      p.eyeHeight = targetEye;
      this._crouchEyeVel = 0;
    }
    if (p.landDip > 0.0004) {
      p.landDip *= Math.exp(-11.5 * dt);
    } else {
      p.landDip = 0;
    }

    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (p.onGround && hSpeed > 0.6) {
      this.camBobPhase += dt * (hSpeed * 1.65);
    }
    const adsMotionAtten = 1 - adsBlend * 0.65;
    const targetBobY = (p.onGround && hSpeed > 0.6) ? Math.sin(this.camBobPhase * 2.0) * 0.020 * Math.min(1, hSpeed / 5.5) * adsMotionAtten : 0;
    this.smoothCamBobY += (targetBobY - this.smoothCamBobY) * (1 - Math.exp(-14 * dt));
    const targetRoll = (canControl && !isFreeze) ? (-s * 0.014 * adsMotionAtten) : 0;
    this.camRoll += (targetRoll - this.camRoll) * (1 - Math.exp(-10 * dt));

    if (p.onGround && hSpeed > 1.8 && !p.walking && !p.crouching) {
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = 0.34;
        this.sound.playFootstep(surface, 0, 0);
        this.ui.triggerRadarNoise?.(14.5, false);
        const diffCfg = DIFFICULTY[this.difficulty] || DIFFICULTY.NORMAL;
        for (const b of this.bots) {
          if (b.actor.team !== p.team) {
            b.notifySound(p.pos, b.actor.pos.distanceTo(p.pos) * 1.4, diffCfg);
          }
        }
      }
    }

    this._checkWeaponPickup(p);

    // Process sequential 3-round burst queue (Glock / FAMAS)
    if (p.burstQueue > 0 && this.elapsedTime >= p.burstNextTime && !p.reloading && !isFreeze) {
      p.burstQueue--;
      p.burstNextTime = this.elapsedTime + 0.065;
      this._fireSingleBullet(p, wDef, p.getActiveWeaponState(), 0);
    }

    if (p.grenadeHolding && (isFreeze || wDef.type !== 'grenade' || !canControl)) {
      this._cancelGrenadePinPull(p);
    }

    // Fire handling with 85ms semi-auto click buffer (never drops fast pistol/AWP clicks!; grenades throw on release)
    const wantSemi = this.mouseDownL || this.elapsedTime <= this.mouseBufferedUntil;
    if (canControl && !isFreeze && !isBusyPlantDefuse && wantSemi && wDef.type !== 'grenade') {
      if (wDef.auto ? this.mouseDownL : !this.mouseConsumedL) {
        const fired = this.fireWeapon(p, 0);
        if (fired) {
          this.mouseBufferedUntil = 0;
          if (!wDef.auto) this.mouseConsumedL = true;
        }
      }
    }

    // 15Hz Player Vision Radar Spotting + In-Smoke Screen Fog check (ZERO per-frame Vector3 allocs!)
    this._playerSpotTimer -= dt;
    if (this._playerSpotTimer <= 0 && this.currentMap) {
      this._playerSpotTimer = 0.065;
      const pEye = this._getEyePos(p, this._vTmp1);
      const pFwd = this._getAimDirection(p, 0, 0, this._vTmp2);
      const oPt = this._vTmp3;
      const toO = this._vTmp4;
      for (let oi = 0; oi < this.actors.length; oi++) {
        const other = this.actors[oi];
        if (!other.alive || other.team === p.team) continue;
        oPt.set(other.pos.x, other.pos.y + (other.crouching ? 0.9 : 1.35), other.pos.z);
        toO.subVectors(oPt, pEye);
        const d = toO.length();
        if (d > 0.001 && d < 65 && pFwd.dot(toO.divideScalar(d)) > 0.55) {
          if (hasLineOfSight(pEye, oPt, this.currentMap.colliders, this.world.smokes)) {
            other.spottedTimer = 1.6;
          }
        }
      }
      // Compute player smoke immersion density (respecting CS2 temporary HE/bullet smoke holes!)
      let smokeDense = 0;
      const gazePt = this._vTmp5.copy(pEye).addScaledVector(pFwd, 1.05);
      for (let si = 0; si < this.world.smokes.length; si++) {
        const sm = this.world.smokes[si];
        if (!sm.active) continue;
        const d = pEye.distanceTo(sm.pos);
        if (d < sm.radius * 0.92) {
          let localDense = Math.min(0.92, (1 - d / (sm.radius * 0.92)) * 1.45);
          if (sm.holes && sm.holes.length > 0) {
            let holeClear = 0;
            for (let hi = 0; hi < sm.holes.length; hi++) {
              const hole = sm.holes[hi];
              if (!hole || !hole.pos || hole.ttl <= 0) continue;
              const hr = hole.currentRadius || hole.radius || 1.2;
              const dMin = Math.min(pEye.distanceTo(hole.pos), gazePt.distanceTo(hole.pos));
              if (dMin < hr) {
                const fade = (typeof hole.strength === 'number' && hole.age > 0) ? hole.strength : Math.min(1, hole.ttl / 0.55);
                const frac = Math.min(1, (1 - dMin / hr) * 1.35) * fade;
                holeClear = Math.max(holeClear, frac * (hr >= 2.0 ? 0.96 : 0.62));
              }
            }
            localDense *= (1 - holeClear);
          }
          smokeDense = Math.max(smokeDense, localDense);
        }
      }
      this.ui.setSmokeFog(smokeDense);
    }

    // ALWAYS update player skeleton/hitboxes (EVEN in 1st-person!) so bots can accurately shoot moving player!
    if (p.mesh) {
      p.updateMesh(dt, this.thirdPerson);
    }

    const DEG2RAD = Math.PI / 180;
    const finalPitch = Math.max(-Math.PI * 0.485, Math.min(Math.PI * 0.485, p.pitch + p.punchAngle.x * DEG2RAD));
    const finalYaw = p.yaw - p.punchAngle.y * DEG2RAD;
    const camPos = this._interpPlayerPos;
    const hideForScope = !!(wDef.hasScope && p.zoomLevel > 0 && adsBlend > 0.72);
    this.viewModel.setVisible(!this.thirdPerson && !hideForScope);
    if (this.thirdPerson) {
      const anchor = this._vTmp1.set(camPos.x, camPos.y + 1.48 + this.stepSmoothY, camPos.z);
      const backX = Math.sin(finalYaw) * Math.cos(finalPitch);
      const backZ = Math.cos(finalYaw) * Math.cos(finalPitch);
      const desired = this._vTmp2.set(
        anchor.x + backX * 2.6 + Math.cos(finalYaw) * 0.35,
        anchor.y - Math.sin(finalPitch) * 1.4 + 0.42,
        anchor.z + backZ * 2.6 - Math.sin(finalYaw) * 0.35
      );
      this.camera.position.copy(this._resolveCameraBoom(anchor, desired, this._vTmp3));
      this.camera.lookAt(anchor.x - backX * 4.0, anchor.y + Math.sin(finalPitch) * 4.0, anchor.z - backZ * 4.0);
    } else {
      this.camera.position.set(camPos.x, camPos.y + p.eyeHeight + this.stepSmoothY - p.landDip + this.smoothCamBobY, camPos.z);
      this.camera.rotation.set(finalPitch, finalYaw, this.camRoll, 'YXZ');
      this.viewModel.setCameraPunch?.(p.punchAngle.x, p.punchAngle.y);
      this.viewModel.update(dt, hSpeed, p.onGround, this.elapsedTime, s, p.crouching, p.vel.y, adsBlend);
    }
    this._applyCameraFov(dt);
  }

  _resolveCameraBoom(anchor, desired, out = null) {
    const resVec = out || desired;
    if (!this.currentMap || !this.currentMap.shootMeshes) return resVec.copy(desired);
    const dir = this._vTmp6.subVectors(desired, anchor);
    const dist = dir.length();
    if (dist < 0.05) return resVec.copy(desired);
    dir.divideScalar(dist);
    this._raycaster.set(anchor, dir);
    this._raycaster.near = 0.05;
    this._raycaster.far = dist;
    const hits = this._raycaster.intersectObjects(this.currentMap.shootMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (h.object.userData?.collider?.disabled) continue;
      if (h.distance < dist) {
        return resVec.copy(anchor).addScaledVector(dir, Math.max(0.35, h.distance - 0.22));
      }
      break;
    }
    return resVec.copy(desired);
  }

  _checkWeaponPickup(actor) {
    const drops = this.world.droppedWeapons;
    for (let i = drops.length - 1; i >= 0; i--) {
      const dw = drops[i];
      if (dw.pickupCooldown > 0) continue;
      if (actor.pos.distanceTo(dw.pos) > 1.35) continue;

      // Dropped C4 pickup for Terrorists!
      if (dw.weaponId === 'c4') {
        if (actor.team !== TEAMS.T || actor.inventory.hasC4) continue;
        actor.inventory.hasC4 = true;
        this.scene.remove(dw.mesh);
        drops.splice(i, 1);
        actor.updateWeaponVisual();
        if (actor === this.player) {
          this.sound.playDraw();
          this.ui.showCenterNotice('你拾取了 C4 炸弹！', 2.2);
        }
        break;
      }

      const def = WEAPONS[dw.weaponId];
      if (!def) continue;
      const canTake = (def.slot === 1 && !actor.inventory.primary) ||
                      (def.slot === 2 && !actor.inventory.pistol);
      if (!canTake) continue;

      if (def.slot === 1) {
        actor.inventory.primary = { id: dw.weaponId, clip: dw.clip, reserve: dw.reserve, silenced: !!dw.silenced, burstMode: !!dw.burstMode };
      } else {
        actor.inventory.pistol = { id: dw.weaponId, clip: dw.clip, reserve: dw.reserve, silenced: !!dw.silenced, burstMode: !!dw.burstMode };
      }
      if (!dw.permanent) {
        this.scene.remove(dw.mesh);
        drops.splice(i, 1);
      } else {
        dw.pickupCooldown = 2.0;
      }
      if (actor === this.player) {
        this.sound.playDraw();
        // NEVER yank primary rifle out of player's hands when stepping over a secondary pistol!
        const shouldAutoSwitch = (def.slot === 1) || (def.slot === 2 && actor.activeSlot !== 1);
        if (shouldAutoSwitch) this._playerSwitchSlot(def.slot);
      }
      actor.updateWeaponVisual();
      break;
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    this._lastFramePerfNow = now;
    const rawMs = Math.max(1, now - this.lastTime);
    const dt = Math.min(0.05, rawMs / 1000);
    this.lastTime = now;
    this.elapsedTime += dt;

    // Smoothed rolling FPS & frame-time telemetry (ignore >500ms tab-switch/focus stalls)
    if (rawMs < 500) {
      this.frameMs = this.frameMs * 0.88 + rawMs * 0.12;
      this.fps = Math.round(1000 / Math.max(1, this.frameMs));
    }

    this._updateAmbientParticles(dt);

    if (!this.matchActive || !this.player) {
      // Classic scenic CS 1.6 map flyover camera behind the Main Menu!
      const ang = this.elapsedTime * 0.14;
      const rad = this.currentMap && this.currentMap.name === 'fy_iceworld' ? 18 : 34;
      this.camera.position.set(Math.cos(ang) * rad, 14, Math.sin(ang) * rad);
      this.camera.lookAt(0, 2, -6);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 1. Update Round & Bomb timers
    this.round.update(dt);

    // 2. Update Bots FIRST so player raycasts hit LIVE current-frame bot hitboxes (zero 1-frame hitbox lag!)
    for (let bi = 0; bi < this.bots.length; bi++) {
      const bot = this.bots[bi];
      if (bot.actor.spottedTimer > 0) bot.actor.spottedTimer -= dt;
      const botFiring = (this.elapsedTime - bot.actor.lastShotTime) < 0.11;
      dropPunchAngle(bot.actor.punchAngle, dt, botFiring);
      updateWeaponAccuracyDecay(bot.actor, bot.actor.getActiveWeaponDef(), this.elapsedTime, dt);
      bot.update(dt, this);
    }

    // 3. Update Player
    this._updatePlayer(dt);

    // 4. Update World VFX, Grenades, Smokes, Dropped Weapons
    const rightVec = this._vTmp8.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.world.update(
      dt,
      this.currentMap.colliders,
      this.actors,
      this.camera.position,
      rightVec,
      (owner, pos) => this._onHeExplode(owner, pos),
      (owner, pos) => this._onFlashDetonate(owner, pos)
    );

    // 5. Update HUD & Radar
    this.ui.update(dt, this);

    // Adaptive shadow cadence: updates every frame on fast GPUs, every 2nd frame if frame time > 24ms!
    this._frameCounter++;
    this.renderer.shadowMap.autoUpdate = false;
    if (this.frameMs < 24 || (this._frameCounter % 2 === 0)) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    // 6. Dual-Pass Render: World First -> Clear Depth -> Viewmodel Pass (ZERO wall clipping!)
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (this.player.alive && !this.thirdPerson && this.viewModel.root.visible) {
      this.renderer.clearDepth();
      this.renderer.render(this.vmScene, this.vmCamera);
    }
  }

  _isPointInTunnel(pos) {
    if (!this.currentMap || this.currentMap.name !== 'de_dust2') return false;
    return (pos.x <= -22 && pos.z >= -12 && pos.z <= 21) ||
           (pos.x >= -24 && pos.x <= -10 && pos.z >= -2 && pos.z <= 9);
  }
}

window.cs16 = new CS16Game();

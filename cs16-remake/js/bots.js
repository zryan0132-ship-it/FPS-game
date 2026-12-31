// CS2-Grade Tactical Bot AI: Counter-Strafe Peeking, Realistic Burst Control,
// Active Tactical Grenades (Smoke/Flash/HE), Coordinated Site Executes, Post-Plant Crossfires & Retakes
import * as THREE from '../vendor/three.module.min.js';
import { TEAMS, WEAPONS, DIFFICULTY, ECONOMY, GAME_MODES, PLAYER_PHYSICS } from './constants.js';
import { resolveEntityMovement, hasLineOfSight, isPointInZone } from './physics.js';

// Reusable scratch vectors & output structs (ZERO per-frame allocations in hot bot AI loops!)
const _eyePos = new THREE.Vector3();
const _otherEye = new THREE.Vector3();
const _toOther = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _dirXZ = new THREE.Vector3();
const _crouchEye = new THREE.Vector3();
const _enemyAim = new THREE.Vector3();
const _probePt = new THREE.Vector3();
const _lobPt = new THREE.Vector3();
const _cornerA = new THREE.Vector3();
const _cornerB = new THREE.Vector3();
const _whiskerA = new THREE.Vector3();
const _whiskerB = new THREE.Vector3();
const _breachTarget = new THREE.Vector3();
const _combatOut = { wishX: 0, wishZ: 0, crouch: false };
const _navOut = { wishX: 0, wishZ: 0, crouch: false, walk: false, jump: false };
const _grenOut = { active: false, wishX: 0, wishZ: 0 };

// Stage 2 CS2 3-mode grenade throw ballistic profiles (aligned with WorldManager.throwGrenade)
const GRENADE_THROW_PROFILES = {
  far:   { speed: 18.5, loftVy: 3.15, maxT: 1.45 },
  mid:   { speed: 12.2, loftVy: 2.68, maxT: 1.40 },
  short: { speed: 7.2,  loftVy: 2.02, maxT: 1.25 }
};

// Per-team tactical radio throttle (>= 6.5s between calls per team — zero spam!)
const TEAM_RADIO_COOLDOWN = 6.5;
const _teamRadioLastTime = { T: -999, CT: -999 };
const _teamStratAnnounced = { T: false, CT: false };

// Dust2 curated tactical choke points for Smoke Grenades
const DUST2_SMOKE_CHOKES = [
  { id: 'mid_doors',  pos: new THREE.Vector3(0, 0.2, -10.3),   teams: 'BOTH', sites: ['A', 'B'], minDist: 7.5, maxDist: 20.5 },
  { id: 'long_doors', pos: new THREE.Vector3(30, 0.2, 19.8),   teams: 'BOTH', sites: ['A'],      minDist: 7.5, maxDist: 20.5 },
  { id: 'b_tunnel',   pos: new THREE.Vector3(-34, 0.2, -11.5), teams: 'BOTH', sites: ['B'],      minDist: 7.5, maxDist: 20.5 },
  { id: 'b_doors',    pos: new THREE.Vector3(-21, 0.2, -21.0), teams: 'BOTH', sites: ['B'],      minDist: 7.5, maxDist: 19.5 },
  { id: 'ct_a_ramp',  pos: new THREE.Vector3(17, 1.3, -28.0),  teams: 'T',    sites: ['A'],      minDist: 7.5, maxDist: 20.5 },
  { id: 'catwalk',    pos: new THREE.Vector3(19, 1.9, -12.0),  teams: 'CT',   sites: ['A'],      minDist: 7.5, maxDist: 19.5 }
];

// Spread defensive crossfire spots around planted C4 so T teammates never clump on 1 point
const DUST2_SITE_POSTPLANT = {
  A: ['site_a_e', 'site_a_w', 'a_ramp', 'catwalk', 'site_a_e'],
  B: ['site_b_n', 'site_b_w', 'site_b_s', 'upper_b_n', 'site_b_n']
};

// Coordinated CT retake overwatch spots so teammates cover angles while 1 CT defuses
const DUST2_SITE_RETAKE_COVER = {
  A: ['site_a_w', 'a_ramp', 'catwalk', 'site_a_e', 'ct_a_ramp'],
  B: ['site_b_n', 'b_doors', 'site_b_s', 'site_b_w', 'ct_b_out']
};

// Pre-plant site split waypoints for T execute & CT site anchoring
const DUST2_T_EXECUTE_WPS = {
  A: ['site_a_w', 'site_a_e', 'a_ramp', 'catwalk'],
  B: ['site_b_s', 'site_b_n', 'site_b_w', 'b_doors']
};
const DUST2_CT_ANCHOR_WPS = {
  A: ['site_a_w', 'site_a_e', 'a_ramp', 'catwalk'],
  B: ['site_b_n', 'site_b_w', 'site_b_s', 'b_doors']
};
const DUST2_LURK_POOLS = {
  A: ['mid_center', 'mid_north', 'cat_stairs'],
  B: ['mid_center', 'lower_b', 'mid_doors']
};
const DUST2_CT_MID_POOL = ['mid_doors', 'ct_mid', 'catwalk'];
const ICEWORLD_FLANK_POOLS = {
  flank_west: ['c_w', 'nw', 'mid_w'],
  flank_east: ['c_e', 'ne', 'mid_e']
};

// Curated threat watch angles per anchor waypoint (eliminates wall-staring & aimless pacing!)
const DUST2_WATCH_ANGLES = {
  site_a_w:  { T: ['ct_a_ramp', 'catwalk', 'a_ramp'],      CT: ['catwalk', 'a_ramp', 'long_a_n'] },
  site_a_e:  { T: ['ct_a_ramp', 'a_ramp', 'catwalk'],      CT: ['a_ramp', 'catwalk', 'ct_a_ramp'] },
  a_ramp:    { T: ['site_a_w', 'site_a_e', 'ct_a_ramp'],   CT: ['long_a_n', 'site_a_w', 'site_a_e'] },
  catwalk:   { T: ['site_a_w', 'ct_a_ramp', 'cat_top'],    CT: ['cat_top', 'site_a_w', 'mid_doors'] },
  ct_a_ramp: { T: ['ct_a_foot', 'site_a_w'],               CT: ['site_a_w', 'site_a_e', 'catwalk'] },
  site_b_n:  { T: ['b_doors', 'site_b_s', 'upper_b_n'],    CT: ['upper_b_n', 'site_b_s', 'b_doors'] },
  site_b_w:  { T: ['b_doors', 'site_b_s', 'upper_b_n'],    CT: ['upper_b_n', 'b_doors', 'site_b_s'] },
  site_b_s:  { T: ['b_doors', 'site_b_n'],                 CT: ['upper_b_n', 'b_doors'] },
  upper_b_n: { T: ['site_b_s', 'b_doors'],                 CT: ['upper_b_mid', 'site_b_s'] },
  b_doors:   { T: ['ct_b_out', 'site_b_n'],                CT: ['site_b_s', 'site_b_n', 'site_b_w'] },
  ct_b_out:  { T: ['ct_mid', 'b_doors'],                   CT: ['b_doors', 'mid_doors'] },
  mid_doors: { T: ['ct_mid', 'mid_north'],                 CT: ['mid_north', 'mid_center'] },
  ct_mid:    { T: ['mid_doors', 'ct_b_out'],               CT: ['mid_doors', 'catwalk'] },
  mid_center:{ T: ['mid_north', 'cat_stairs', 'lower_b'],  CT: ['mid_south', 'suicide'] }
};

// fy_iceworld pillar corner watch angles
const ICEWORLD_WATCH_ANGLES = {
  c_w:   { T: ['nw', 'c_wl'],              CT: ['mid_w', 'c_wl'] },
  c_e:   { T: ['ne', 'c_er'],              CT: ['mid_e', 'c_er'] },
  c_wl:  { T: ['mid_n', 'c_w', 'c_er'],    CT: ['mid_s', 'c_w', 'c_er'] },
  c_er:  { T: ['mid_n', 'c_e', 'c_wl'],    CT: ['mid_s', 'c_e', 'c_wl'] },
  mid_w: { T: ['c_w', 'mid_s'],            CT: ['t_w', 'c_w'] },
  mid_e: { T: ['c_e', 'mid_s'],            CT: ['t_e', 'c_e'] },
  nw:    { T: ['ct_w', 'c_w'],             CT: ['c_w', 'mid_n'] },
  ne:    { T: ['ct_e', 'c_e'],             CT: ['c_e', 'mid_n'] },
  mid_s: { T: ['c_wl', 'c_er'],            CT: ['t_c', 'c_wl', 'c_er'] },
  mid_n: { T: ['ct_c', 'c_wl', 'c_er'],    CT: ['c_wl', 'c_er'] }
};

export class BotBrain {
  constructor(actor) {
    this.actor = actor;
    this.botIndex = Math.floor(Math.random() * 5);
    this.path = [];
    this.pathIdx = 0;
    this.role = 'roam'; // Dust2: 'planter','escort','lurk','anchor_a','anchor_b','mid' | Iceworld: 'flank_west','flank_east','mid_push','angle_west','angle_east','hunt'
    this.targetSite = 'A';
    this.targetEnemy = null;
    this.seeTimer = 0;
    this.loseTimer = 0;
    this.lastSeenPos = null;
    this.strafeDir = 1;
    this.crouchTimer = 0;
    this.wantCrouch = false;
    this.walkTimer = 0;
    this.wantWalk = false;
    this.aimHeightOffset = 1.24;
    this.burstShots = 0;
    this.burstPauseTimer = 0;
    this.stuckTimer = 0;
    this.stuckSampleTimer = 0;
    this.unstuckTimer = 0;
    this.unstuckSide = 1;
    this.lastPos = new THREE.Vector3();
    this.repathTimer = 0;
    this.grenadeCooldown = 3.5 + Math.random() * 5.5;
    this.heardPos = null;
    this.heardTimer = 0;
    this.visionTimer = Math.random() * 0.065;
    this._cachedEnemy = null;

    // CS2 Counter-Strafe / Burst / Tactical Utility / Angle-Hold / Radio / Economy State
    this.combatState = 'NONE'; // 'NONE' | 'COUNTER_STRAFE' | 'BURST' | 'JIGGLE' | 'CLOSE_FIGHT'
    this.combatStateTimer = 0;
    this.combatHysteresisTimer = 0;
    this.crouchCommitTimer = 0;
    this.targetBurstLen = 3;
    this.engageReaction = 0.45;
    this.pendingGrenade = null; // points to this._grenadePlan when active
    this._grenadePlan = { type: '', targetPos: new THREE.Vector3(), startTime: 0, isAirPop: false, throwMode: 'far' };
    this._lastSeenVec = new THREE.Vector3();
    this._heardVec = new THREE.Vector3();
    this.utilityCheckTimer = 0.35 + Math.random() * 0.45;
    this.holdingAngle = false;
    this.holdAngleTimer = 0;
    this.holdLookYaw = 0;
    this.holdCycleTimer = 0;
    this.holdWpName = null;
    this._wasBombPlanted = false;
    this.iceFlankStage = 0;
    this.flankTimer = 0;
    this.buyPlan = 'FULL'; // 'PISTOL' | 'ECO' | 'FORCE' | 'FULL' | 'KEEP'
    this._roundRef = null;
    this._prevHp = actor.hp || 100;
    this._liveTime = 0;
    this._announcedPlant = false;
    this._announcedDefuse = false;

    // Stage 3 Fluidity State: Critically-damped aim springs, look-ahead cornering, wall glide & ambush reaction
    this.yawVel = 0;
    this.pitchVel = 0;
    this._smoothNavWishX = 0;
    this._smoothNavWishZ = 0;
    this._smoothSepX = 0;
    this._smoothSepZ = 0;
    this._wallAvoidX = 0;
    this._wallAvoidZ = 0;
    this._wallAvoidTargetX = 0;
    this._wallAvoidTargetZ = 0;
    this.wallWhiskerTimer = Math.random() * 0.08;
    this._lookAheadPathIdx = -1;
    this._lookAheadClear = false;
    this._lookAheadTimer = 0;
    this.ambushTimer = 0;
    this.ambushYaw = 0;
    this.ambushStrafeDir = 1;
  }

  _buyPreferredGrenades(prefList, maxCount, minReserve = 100) {
    const a = this.actor;
    for (let i = 0; i < prefList.length; i++) {
      if (a.inventory.grenades.length >= maxCount) break;
      const g = prefList[i];
      const def = WEAPONS[g];
      if (!def) continue;
      if (a.money >= def.price + minReserve) {
        if (a.giveWeapon(g, false)) a.money -= def.price;
      }
    }
  }

  _finalizeBuyLoadout() {
    const a = this.actor;
    a.refillAmmo();
    a.adsActive = false;
    a.zoomLevel = 0;
    a.adsBlend = 0;
    a.adsTime = 0;
    a.activeSlot = a.inventory.primary ? 1 : (a.inventory.pistol ? 2 : 3);
    a.updateWeaponVisual();
  }

  buyForRound(mapMode, gameOrRound = null) {
    const a = this.actor;
    const isCT = a.team === TEAMS.CT;
    if (gameOrRound && gameOrRound.round) this._roundRef = gameOrRound.round;

    // In fy_iceworld, bots equip a balanced primary & occasional tactical flash/HE/smoke
    if (mapMode === GAME_MODES.ELIMINATION) {
      if (!a.inventory.primary) {
        const pool = ['ak47', 'ak47', 'm4a1', 'm4a1', 'mp5', 'p90', 'm3', 'awp'];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        a.giveWeapon(pick, true);
      }
      a.armor = 100;
      a.hasHelmet = true;
      if (a.inventory.grenades.length === 0 && Math.random() < 0.58) {
        const r = Math.random();
        const g = r < 0.45 ? 'hegrenade' : (r < 0.85 ? 'flashbang' : 'smokegrenade');
        a.giveWeapon(g, false);
      }
      this.buyPlan = 'FULL';
      this._finalizeBuyLoadout(); // ensures iceworld bots visibly hold their primary rifle/AWP!
      return;
    }

    // Read live team loss streak & round number (supports game object, round object, cached _roundRef, or window.cs16.round)
    const round = (gameOrRound && gameOrRound.round)
      ? gameOrRound.round
      : ((gameOrRound && gameOrRound.lossStreak) ? gameOrRound : null)
        || this._roundRef
        || (typeof window !== 'undefined' && window.cs16 ? window.cs16.round : null);
    const roundNum = round ? (round.roundNumber || 1) : 1;
    const teamLossStreak = (round && round.lossStreak) ? (round.lossStreak[a.team] || 0) : 0;
    const nextLossBonus = Math.min(ECONOMY.LOSS_MAX, ECONOMY.LOSS_BASE + Math.min(4, teamLossStreak) * ECONOMY.LOSS_STEP);
    const fullBuyFloor = isCT ? 3900 : 3500;

    // 1. PISTOL ROUND ($800): mix Kevlar buyers with Smoke/Flash/HE/Kit utility buyers!
    const isPistolRound = !a.inventory.primary && (roundNum <= 1 || (a.money <= 900 && teamLossStreak === 0));
    if (isPistolRound) {
      this.buyPlan = 'PISTOL';
      if (a.money >= ECONOMY.KEVLAR_PRICE && Math.random() < 0.50) {
        a.money -= ECONOMY.KEVLAR_PRICE;
        a.armor = 100;
      } else {
        if (isCT && !a.hasDefuseKit && a.money >= ECONOMY.DEFUSE_KIT_PRICE + 300 && (this.botIndex % 4 === 0)) {
          a.money -= ECONOMY.DEFUSE_KIT_PRICE;
          a.hasDefuseKit = true;
        }
        const utilOrder = Math.random() < 0.58
          ? ['smokegrenade', 'flashbang']
          : ['hegrenade', 'flashbang'];
        this._buyPreferredGrenades(utilOrder, 2, 0);
      }
      this._finalizeBuyLoadout();
      return;
    }

    // 2. SURVIVED WITH PRIMARY: upgrade armor/helmet, kit & utility!
    if (a.inventory.primary) {
      this.buyPlan = 'KEEP';
      if (a.money >= 1000 && (a.armor < 80 || !a.hasHelmet)) {
        const cost = a.armor >= 100 ? ECONOMY.HELMET_UPGRADE : ECONOMY.HELMET_PRICE;
        if (a.money >= cost) {
          a.money -= cost;
          a.armor = 100;
          a.hasHelmet = true;
        }
      } else if (a.money >= 750 && a.armor < 55) {
        a.money -= ECONOMY.KEVLAR_PRICE;
        a.armor = 100;
      }
      if (isCT && !a.hasDefuseKit && a.money >= ECONOMY.DEFUSE_KIT_PRICE + 300) {
        a.money -= ECONOMY.DEFUSE_KIT_PRICE;
        a.hasDefuseKit = true;
      }
      const prefList = Math.random() < 0.65
        ? ['smokegrenade', Math.random() < 0.55 ? 'flashbang' : 'hegrenade']
        : ['flashbang', 'hegrenade', 'smokegrenade'];
      this._buyPreferredGrenades(prefList, a.money >= 900 ? 2 : 1, 150);
      this._finalizeBuyLoadout();
      return;
    }

    // 3. SMART ECO (SAVE): broke (<$2200) on loss streak 0-1 -> save so next round affords full AK/M4 + Helmet + Utility!
    if (a.money < 2200 && teamLossStreak <= 1) {
      this.buyPlan = 'ECO';
      const minSaveForNextFull = Math.max(1900, fullBuyFloor - nextLossBonus);
      // Only buy light pistol+kevlar if surplus STILL guarantees a full rifle buy next round
      if (a.money - ECONOMY.KEVLAR_PRICE >= minSaveForNextFull && a.armor < 50 && Math.random() < 0.45) {
        a.money -= ECONOMY.KEVLAR_PRICE;
        a.armor = 100;
      } else if (a.money - WEAPONS.flashbang.price >= minSaveForNextFull + 200 && Math.random() < 0.35) {
        this._buyPreferredGrenades(['flashbang'], 1, minSaveForNextFull);
      }
      this._finalizeBuyLoadout();
      return;
    }

    // 4. FULL-BUY vs SMART FORCE-BUY (loss streak >= 2 or mid-bankroll $2200..fullBuyFloor)
    const isFullBuy = a.money >= fullBuyFloor;
    if (!isFullBuy) {
      // Mid-economy ($2200..$2650) on low loss streak (0-1): half-eco (pistol + kevlar or Deagle) preserving >=$1800 for next full buy!
      if (teamLossStreak <= 1 && a.money < 2700) {
        this.buyPlan = 'ECO';
        const reserveFloor = Math.max(1800, fullBuyFloor - nextLossBonus);
        if (a.money - WEAPONS.deagle.price >= reserveFloor && Math.random() < 0.55) {
          a.money -= WEAPONS.deagle.price;
          a.giveWeapon('deagle', true);
        } else if (a.money - ECONOMY.KEVLAR_PRICE >= reserveFloor && a.armor < 50) {
          a.money -= ECONOMY.KEVLAR_PRICE;
          a.armor = 100;
        }
        this._buyPreferredGrenades(['flashbang', 'smokegrenade'], 1, reserveFloor);
        this._finalizeBuyLoadout();
        return;
      }

      // Smart Force-Buy (loss streak >= 2 or $2700..fullBuyFloor): Kevlar + FAMAS/Galil/MP5 or Deagle + Utility
      this.buyPlan = 'FORCE';
      if (a.money >= 2950 && (a.armor < 80 || !a.hasHelmet)) {
        const cost = a.armor >= 100 ? ECONOMY.HELMET_UPGRADE : ECONOMY.HELMET_PRICE;
        if (a.money - cost >= 1500) {
          a.money -= cost;
          a.armor = 100;
          a.hasHelmet = true;
        }
      } else if (a.money >= 1350 && a.armor < 50) {
        a.money -= ECONOMY.KEVLAR_PRICE;
        a.armor = 100;
      }

      const forceOrder = isCT ? ['famas', 'mp5'] : ['galil', 'mp5'];
      for (const wid of forceOrder) {
        const w = WEAPONS[wid];
        if (a.money >= w.price) {
          a.money -= w.price;
          a.giveWeapon(wid, true);
          break;
        }
      }
      if (!a.inventory.primary && a.money >= WEAPONS.deagle.price && (!a.inventory.pistol || a.inventory.pistol.id !== 'deagle')) {
        a.money -= WEAPONS.deagle.price;
        a.giveWeapon('deagle', true);
      }
      this._buyPreferredGrenades(['flashbang', 'smokegrenade', 'hegrenade'], 1, 100);
      this._finalizeBuyLoadout();
      return;
    }

    // 5. FULL-BUY: Kevlar + Helmet + AK-47 / M4A1 / AWP + CT Defuse Kit + up to 2 tactical grenades!
    this.buyPlan = 'FULL';
    if (a.armor < 80 || !a.hasHelmet) {
      const cost = a.armor >= 100 ? ECONOMY.HELMET_UPGRADE : ECONOMY.HELMET_PRICE;
      if (a.money >= cost) {
        a.money -= cost;
        a.armor = 100;
        a.hasHelmet = true;
      }
    }

    const wantAwp = Math.random() < 0.16 && a.money >= 5100;
    const buyOrder = isCT
      ? (wantAwp ? ['awp', 'm4a1', 'famas', 'mp5'] : ['m4a1', 'famas', 'mp5'])
      : (wantAwp ? ['awp', 'ak47', 'galil', 'mp5'] : ['ak47', 'galil', 'mp5']);

    for (const wid of buyOrder) {
      const w = WEAPONS[wid];
      if (a.money >= w.price) {
        a.money -= w.price;
        a.giveWeapon(wid, true);
        break;
      }
    }

    if (isCT && !a.hasDefuseKit && a.money >= ECONOMY.DEFUSE_KIT_PRICE + 200) {
      a.money -= ECONOMY.DEFUSE_KIT_PRICE;
      a.hasDefuseKit = true;
    }

    const maxGrenades = a.money >= 750 ? 2 : 1;
    const prefList = Math.random() < 0.64
      ? ['smokegrenade', Math.random() < 0.56 ? 'flashbang' : 'hegrenade']
      : ['hegrenade', 'flashbang', 'smokegrenade'];
    this._buyPreferredGrenades(prefList, maxGrenades, 100);

    this._finalizeBuyLoadout();
  }

  assignRoundRole(index, map, teamTargetSite) {
    this.botIndex = index;
    this.path = [];
    this.pathIdx = 0;
    this.targetEnemy = null;
    this._cachedEnemy = null; // prevents frame-0 cross-wall lock & radar leak on new round!
    this.lastSeenPos = null;
    this.heardPos = null;
    this.heardTimer = 0;
    this.seeTimer = 0;
    this.loseTimer = 0;
    this.burstShots = 0;
    this.burstPauseTimer = 0;
    this.wantCrouch = false;
    this.wantWalk = false;
    this.crouchTimer = 0;
    this.walkTimer = 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.stuckTimer = 0;
    this.stuckSampleTimer = 0;
    this.unstuckTimer = 0;
    this.aimHeightOffset = 1.24;
    this.repathTimer = 0.15 + Math.random() * 0.45;
    this.grenadeCooldown = 3.0 + Math.random() * 5.0;
    this.targetSite = teamTargetSite || 'A';
    this.lastPos.copy(this.actor.pos);

    // Cleanly reset all CS2 combat/utility/tactical/radio/fluidity states
    this.combatState = 'NONE';
    this.combatStateTimer = 0;
    this.combatHysteresisTimer = 0;
    this.crouchCommitTimer = 0;
    this.targetBurstLen = 3;
    this.engageReaction = 0.45;
    this.pendingGrenade = null;
    this.actor.pendingThrowMode = null;
    this.actor.grenadeHolding = null;
    this.actor.adsActive = false;
    this.actor.zoomLevel = 0;
    this.actor.adsBlend = 0;
    this.actor.adsTime = 0;
    this.utilityCheckTimer = 0.35 + Math.random() * 0.45;
    this.holdingAngle = false;
    this.holdAngleTimer = 0;
    this.holdLookYaw = this.actor.yaw;
    this.holdCycleTimer = 0;
    this.holdWpName = null;
    this._wasBombPlanted = false;
    this.iceFlankStage = 0;
    this.flankTimer = 4.2 + Math.random() * 3.2;
    this._prevHp = this.actor.hp || 100;
    this._liveTime = 0;
    this._announcedPlant = false;
    this._announcedDefuse = false;

    // Reset Stage 3 angular velocity springs, steering filters & ambush reaction
    this.yawVel = 0;
    this.pitchVel = 0;
    this._smoothNavWishX = 0;
    this._smoothNavWishZ = 0;
    this._smoothSepX = 0;
    this._smoothSepZ = 0;
    this._wallAvoidX = 0;
    this._wallAvoidZ = 0;
    this._wallAvoidTargetX = 0;
    this._wallAvoidTargetZ = 0;
    this.wallWhiskerTimer = Math.random() * 0.08;
    this._lookAheadPathIdx = -1;
    this._lookAheadClear = false;
    this._lookAheadTimer = 0;
    this.ambushTimer = 0;
    this.ambushYaw = this.actor.yaw;
    this.ambushStrafeDir = Math.random() < 0.5 ? 1 : -1;

    // Reset per-team round strat callout & radio timer cleanly once per team on round start
    if (index === 0) {
      _teamStratAnnounced[this.actor.team] = false;
      _teamRadioLastTime[this.actor.team] = -999;
    }

    if (map.mode === GAME_MODES.ELIMINATION) {
      const r = index % 5;
      if (r === 0) this.role = 'flank_west';
      else if (r === 1) this.role = 'flank_east';
      else if (r === 2) this.role = 'mid_push';
      else if (r === 3) this.role = 'angle_west';
      else this.role = 'angle_east';
      return;
    }

    if (this.actor.team === TEAMS.T) {
      if (this.actor.inventory.hasC4) {
        this.role = 'planter';
      } else if (index % 4 === 2) {
        this.role = 'lurk';
      } else {
        this.role = 'escort';
      }
    } else {
      // CT spreads across A (2), B (2), and Mid (1)
      const r = index % 5;
      if (r === 0 || r === 1) this.role = 'anchor_a';
      else if (r === 2 || r === 3) this.role = 'anchor_b';
      else this.role = 'mid';
    }
  }

  notifySound(pos, dist, diffCfg) {
    if (!this.actor.alive) return;
    if (dist < diffCfg.hearRange) {
      this._heardVec.copy(pos);
      this.heardPos = this._heardVec;
      this.heardTimer = 3.6;
    }
  }

  update(dt, game) {
    const a = this.actor;
    this._roundRef = game.round || this._roundRef;
    if (!a.alive) {
      this.pendingGrenade = null;
      a.pendingThrowMode = null;
      a.grenadeHolding = null;
      a.adsActive = false;
      a.zoomLevel = 0;
      a.adsBlend = 0;
      a.adsTime = 0;
      this.yawVel = 0;
      this.pitchVel = 0;
      a.updateMesh(dt);
      return;
    }

    const diff = DIFFICULTY[game.difficulty] || DIFFICULTY.NORMAL;
    const now = game.elapsedTime;
    const map = game.currentMap;
    if (!map) return;

    // During freeze time, settle gravity onto floor cleanly (no 5cm hover!)
    if (game.round.phase === 'FREEZE') {
      a.vel.x = 0; a.vel.z = 0;
      this.pendingGrenade = null;
      a.pendingThrowMode = null;
      a.grenadeHolding = null;
      a.adsActive = false;
      a.zoomLevel = 0;
      a.adsBlend = 0;
      a.adsTime = 0;
      this.yawVel = 0; this.pitchVel = 0;
      this._prevHp = a.hp;
      resolveEntityMovement(a, 0, 0, { maxSpeed: 0 }, map.colliders, dt);
      a.updateMesh(dt);
      return;
    }

    // Decay timers
    if (a.flashBlind > 0) a.flashBlind = Math.max(0, a.flashBlind - dt * 0.35);
    if (this.heardTimer > 0) this.heardTimer -= dt;
    if (this.grenadeCooldown > 0) this.grenadeCooldown -= dt;
    if (this.burstPauseTimer > 0) this.burstPauseTimer -= dt;
    if (this.repathTimer > 0) this.repathTimer -= dt;
    if (this.crouchTimer > 0) this.crouchTimer -= dt;
    if (this.crouchCommitTimer > 0) this.crouchCommitTimer -= dt;
    if (this.walkTimer > 0) this.walkTimer -= dt;
    if (this.unstuckTimer > 0) this.unstuckTimer -= dt;
    if (this.combatStateTimer > 0) this.combatStateTimer -= dt;
    if (this.combatHysteresisTimer > 0) this.combatHysteresisTimer -= dt;
    if (this.utilityCheckTimer > 0) this.utilityCheckTimer -= dt;
    if (this.holdAngleTimer > 0) this.holdAngleTimer -= dt;
    if (this.holdCycleTimer > 0) this.holdCycleTimer -= dt;
    if (this.flankTimer > 0) this.flankTimer -= dt;
    if (this.wallWhiskerTimer > 0) this.wallWhiskerTimer -= dt;
    if (this._lookAheadTimer > 0) this._lookAheadTimer -= dt;
    if (this.ambushTimer > 0) this.ambushTimer -= dt;

    // Handle active reload completion
    if (a.reloading && now >= a.reloadEndTime) {
      game.finishReload(a);
    }

    const isLive = game.round.phase === 'LIVE';
    const bombPlanted = !!(game.round.bombPlanted && game.world.plantedC4);
    const smokes = game.world.smokes || [];

    // Round-start tactical strat callout (opening 0.55-3.5s window), damage tracking & ambush detection
    const hpDrop = this._prevHp - a.hp;
    if (isLive) {
      this._liveTime += dt;
      if (!_teamStratAnnounced[a.team] && game.player && a.team === game.player.team) {
        if (this._liveTime > 3.5) {
          _teamStratAnnounced[a.team] = true;
        } else if (this._liveTime >= 0.55) {
          const stratMsg = this._buildRoundStratMessage(map);
          if (this._tryTeamRadio(game, stratMsg)) {
            _teamStratAnnounced[a.team] = true;
          }
        }
      }
      if ((hpDrop >= 24 || (a.hp <= 48 && this._prevHp > 48)) && a.hp > 0) {
        const z = getCalloutZone(a.pos, map);
        this._tryTeamRadio(game, z ? `${z}正在交火，请求支援！` : '正在交火，请求支援！');
      }
    }
    this._prevHp = a.hp;

    // Instant team reaction the frame C4 gets planted (CT rotates immediately, T sets post-plant crossfires!)
    if (bombPlanted && !this._wasBombPlanted) {
      this._wasBombPlanted = true;
      this.repathTimer = 0;
      this.holdingAngle = false;
      this.holdAngleTimer = 0;
      this.path = [];
      this.pathIdx = 0;
    } else if (!bombPlanted && this._wasBombPlanted) {
      this._wasBombPlanted = false;
    }

    // 1. Staggered 15 Hz Perception using REAL crouch-aware eye height & analytical hasLineOfSight (ZERO Raycaster!)
    const myEyeH = a.crouching ? PLAYER_PHYSICS.CROUCH_EYE_HEIGHT : PLAYER_PHYSICS.EYE_HEIGHT;
    _eyePos.set(a.pos.x, a.pos.y + myEyeH, a.pos.z);
    let bestEnemy = this._cachedEnemy && this._cachedEnemy.alive ? this._cachedEnemy : null;
    let bestDist = bestEnemy ? a.pos.distanceTo(bestEnemy.pos) : Infinity;

    this.visionTimer -= dt;
    if (this.visionTimer <= 0) {
      this.visionTimer = 0.065;
      bestEnemy = null;
      bestDist = Infinity;
      if (a.flashBlind < 0.45) {
        _forward.set(-Math.sin(a.yaw), 0, -Math.cos(a.yaw));
        const actors = game.actors;
        for (let i = 0; i < actors.length; i++) {
          const other = actors[i];
          if (!other.alive || other.team === a.team) continue;
          const otherH = other.crouching ? 0.94 : 1.38;
          _otherEye.set(other.pos.x, other.pos.y + otherH, other.pos.z);
          _toOther.subVectors(_otherEye, _eyePos);
          const dist = _toOther.length();
          if (dist > 62) continue;

          const xzLen = Math.hypot(_toOther.x, _toOther.z);
          if (xzLen > 0.001) {
            _dirXZ.set(_toOther.x / xzLen, 0, _toOther.z / xzLen);
            const dot = _forward.dot(_dirXZ);
            const minDot = dist < 8 ? -0.3 : (other === this.targetEnemy ? -0.2 : 0.15);
            if (dot < minDot) continue;
          }

          if (hasLineOfSight(_eyePos, _otherEye, map.colliders, smokes)) {
            if (dist < bestDist) {
              bestDist = dist;
              bestEnemy = other;
            }
          }
        }
      }
      this._cachedEnemy = bestEnemy;
    }

    if (bestEnemy) {
      if (this.targetEnemy !== bestEnemy) {
        this.targetEnemy = bestEnemy;
        this.seeTimer = 0;
        this.burstShots = 0;
        this.burstPauseTimer = 0;

        // Per-engagement reaction modulation (sharp if already holding angle / heard enemy; fair delay when flanked!)
        const ex = bestEnemy.pos.x - a.pos.x;
        const ez = bestEnemy.pos.z - a.pos.z;
        const eLen = Math.max(0.001, Math.hypot(ex, ez));
        const fwdDot = (-Math.sin(a.yaw) * ex - Math.cos(a.yaw) * ez) / eLen;
        const wasAlert = this.holdingAngle ||
          (this.heardTimer > 0 && this.heardPos && bestEnemy.pos.distanceTo(this.heardPos) < 12) ||
          (this.lastSeenPos && bestEnemy.pos.distanceTo(this.lastSeenPos) < 9);
        const reactMult = bestDist < 8.5 ? 0.78 : (wasAlert ? 0.80 : (fwdDot < 0.35 ? 1.24 : 1.0));
        this.engageReaction = diff.reaction * reactMult * (0.90 + Math.random() * 0.20);

        // Difficulty-scaled stable head/chest aim offset (zero 60Hz jitter; fair on Easy/Normal with BattleBit ADS!)
        const hsProb = Math.max(0.08, (diff.moveSkill - 0.34) * 0.72);
        this.aimHeightOffset = Math.random() < hsProb ? 1.49 : 1.18;

        // Enter counter-strafe peek immediately for medium/long range fights
        this._enterCombatState(bestDist, a.getActiveWeaponDef(), diff, map, smokes, bestEnemy, true);

        // Tactical zone enemy-spotted radio callout (teammate bots only, >= 6.5s team cooldown!)
        if (isLive && bestDist < 48) {
          const z = getCalloutZone(bestEnemy.pos, map);
          const spotMsg = (z === 'A 大' || z === 'B 洞') ? `${z}发现敌情！` : `发现敌人 — ${z}！`;
          this._tryTeamRadio(game, spotMsg);
        }
      }
      this.seeTimer += dt;
      this.loseTimer = 0;
      this._lastSeenVec.copy(bestEnemy.pos);
      this.lastSeenPos = this._lastSeenVec;
      bestEnemy.spottedTimer = 1.6;
      this.holdingAngle = false;
      this.ambushTimer = 0;

      // Taking heavy hit mid-burst at low HP: trigger natural evasive jiggle toward cover instead of freezing
      if (isLive && hpDrop >= 18 && a.hp < 46 && bestDist > 11.0 && this.combatState === 'BURST' && !a.reloading) {
        this.combatStateTimer = Math.min(this.combatStateTimer, 0.12);
      }
    } else {
      // Ambush / Flank-Fire Reaction: when shot while enemy isn't in front sight, turn organically & evade!
      if (isLive && hpDrop > 0 && a.hp > 0 && a.flashBlind < 0.45) {
        let threatYaw;
        if (a.deathDir && a.deathDir.lengthSq() > 0.01) {
          // deathDir stores normalized incoming bullet direction -> reverse points directly at attacker!
          threatYaw = Math.atan2(a.deathDir.x, a.deathDir.z);
        } else if (this.heardTimer > 0 && this.heardPos) {
          threatYaw = Math.atan2(-(this.heardPos.x - a.pos.x), -(this.heardPos.z - a.pos.z));
        } else {
          threatYaw = wrapAngle(a.yaw + Math.PI * 0.85);
        }
        this.ambushYaw = threatYaw;
        this.ambushTimer = 1.55;
        this.ambushStrafeDir = this._pickClearStrafeDir(Math.random() < 0.5 ? 1 : -1, map);
        this.holdingAngle = false;
        this.visionTimer = 0; // Immediate perception sweep as the critically-damped yaw spring swings around!
      }

      if (this.targetEnemy) {
        this.loseTimer += dt;
        if (!this.targetEnemy.alive) {
          this.targetEnemy = null;
          this.lastSeenPos = null;
          this.seeTimer = 0;
          this.loseTimer = 0;
          this.combatState = 'NONE';
        } else if (this.loseTimer > 3.6) {
          this.targetEnemy = null;
          this.seeTimer = 0;
          this.combatState = 'NONE';
        }
      } else {
        this.combatState = 'NONE';
      }
    }

    // 2. High-level movement & tactical outputs
    let wishX = 0, wishZ = 0;
    let crouch = false;
    let walk = false;
    let jump = false;

    const hasPrimaryAmmo = !!(a.inventory.primary && (a.inventory.primary.clip + a.inventory.primary.reserve > 0));
    const hasPistolAmmo = !!(a.inventory.pistol && (a.inventory.pistol.clip + a.inventory.pistol.reserve > 0));
    const wantWeaponSlot = hasPrimaryAmmo ? 1 : (hasPistolAmmo ? 2 : 3);

    // A) T Bomb Plant logic (strictly LIVE, interrupts cleanly if enemy rushes within 14m!)
    if (isLive && a.team === TEAMS.T && a.inventory.hasC4 && !bombPlanted && map.bombSites && map.bombSites.length > 0) {
      const inSite = findBombSiteAtPos(map.bombSites, a.pos);
      if (inSite && (!bestEnemy || bestDist > 14.5)) {
        this.pendingGrenade = null;
        a.pendingThrowMode = null;
        a.grenadeHolding = null;
        a.adsActive = false;
        a.zoomLevel = 0;
        if (a.activeSlot !== 5) {
          a.reloading = false;
          a.activeSlot = 5;
          a.updateWeaponVisual();
        }
        if (!this._announcedPlant) {
          this._announcedPlant = true;
          this._tryTeamRadio(game, `正在 ${inSite.id} 点安放 C4，掩护我！`);
        }
        a.planting = true;
        a.vel.x *= 0.5;
        a.vel.z *= 0.5;
        game.updateC4Plant(a, inSite, dt);
        resolveEntityMovement(a, 0, 0, { maxSpeed: 0, crouch: true }, map.colliders, dt);
        a.updateMesh(dt);
        return;
      }
    }
    a.planting = false;
    a.plantProgress = 0;
    this._announcedPlant = false;

    // B) CT Bomb Defuse logic (designated single defuser, sticks inside smoke or when time-critical!)
    let isDesignatedDefuser = false;
    if (isLive && a.team === TEAMS.CT && bombPlanted) {
      isDesignatedDefuser = this._isDesignatedDefuser(game);
      const c4Pos = game.world.plantedC4.pos;
      const distC4 = a.pos.distanceTo(c4Pos);
      const someoneElseDefusing = isAnotherActorDefusing(game.actors, a);
      const defuseNeed = a.hasDefuseKit ? 5.0 : 10.0;
      const mustStickForTime = game.round.bombTimer <= defuseNeed + 1.3;
      const smokedC4 = isPointInSmoke(c4Pos, smokes);
      const safeToStick = !bestEnemy ||
        mustStickForTime ||
        (smokedC4 && bestDist > 9) ||
        (a.defuseProgress > 0.60 && bestDist > 13);

      if (distC4 < 2.35 && !someoneElseDefusing && safeToStick && (isDesignatedDefuser || distC4 < 1.8)) {
        this.pendingGrenade = null;
        a.pendingThrowMode = null;
        a.grenadeHolding = null;
        a.adsActive = false;
        a.zoomLevel = 0;
        if (!this._announcedDefuse) {
          this._announcedDefuse = true;
          this._tryTeamRadio(game, '正在拆弹，帮我架枪！');
        }
        a.defusing = true;
        const dx = c4Pos.x - a.pos.x;
        const dz = c4Pos.z - a.pos.z;
        // Smooth critically-damped turn toward C4 (ZERO 1-frame 180° snap!)
        this._stepAimSpring(dt, Math.atan2(-dx, -dz), -0.35, 11.0, 9.0, 8.5, 5.5);
        game.updateC4Defuse(a, dt);
        resolveEntityMovement(a, 0, 0, { maxSpeed: 0, crouch: true }, map.colliders, dt);
        a.updateMesh(dt);
        return;
      }
    }
    a.defusing = false;
    a.defuseProgress = 0;
    this._announcedDefuse = false;

    // On fy_iceworld, if primary completely ran dry and a floor rifle is right beside us, clear empty primary so pickup grabs fresh gun
    if (map.mode === GAME_MODES.ELIMINATION && a.inventory.primary && !hasPrimaryAmmo) {
      const drops = game.world.droppedWeapons || [];
      for (let i = 0; i < drops.length; i++) {
        const dw = drops[i];
        const dDef = WEAPONS[dw.weaponId];
        if (dw.pickupCooldown <= 0 && dDef && dDef.slot === 1 && a.pos.distanceTo(dw.pos) < 2.2) {
          a.inventory.primary = null;
          break;
        }
      }
    }

    // C) Active Tactical Grenade Planning & Clean Slot-4 Execution via game.fireWeapon(a, 0)
    if (isLive && !this.pendingGrenade && this.utilityCheckTimer <= 0 &&
        this.grenadeCooldown <= 0 && a.inventory.grenades.length > 0 && a.flashBlind < 0.45 && !a.reloading) {
      this.utilityCheckTimer = 0.28 + Math.random() * 0.16;
      this._tryPlanTacticalGrenade(game, map, bombPlanted, bestEnemy, bestDist, isDesignatedDefuser);
    }

    let throwingGrenade = false;
    if (this.pendingGrenade) {
      const res = this._updatePendingGrenade(dt, game, map, isLive, bestEnemy, bestDist, wantWeaponSlot);
      if (res.active) {
        throwingGrenade = true;
        a.adsActive = false;
        a.zoomLevel = 0;
        wishX = res.wishX;
        wishZ = res.wishZ;
        walk = true;
      }
    }

    // Ensure best LOADED weapon is equipped whenever not actively throwing a grenade!
    if (!throwingGrenade && a.activeSlot !== wantWeaponSlot) {
      a.adsActive = false;
      a.zoomLevel = 0;
      a.switchSlot(wantWeaponSlot, now);
      a.updateWeaponVisual();
    }

    // Auto-reload when magazine is empty or safe with low clip
    const wState = a.getActiveWeaponState();
    const wDef = a.getActiveWeaponDef();
    if (!throwingGrenade && !a.reloading && wDef.clipSize > 0) {
      if (wState.clip === 0 && wState.reserve > 0) {
        a.adsActive = false;
        a.zoomLevel = 0;
        game.startReload(a);
      } else if (!bestEnemy && wState.clip < wDef.clipSize * 0.35 && wState.reserve > 0) {
        a.adsActive = false;
        a.zoomLevel = 0;
        game.startReload(a);
      }
    }

    // D) Combat Engagement vs Tactical Navigation
    if (!throwingGrenade && bestEnemy && a.flashBlind < 0.45) {
      const combatOut = this._updateCombat(dt, game, map, diff, wDef, bestEnemy, bestDist, smokes);
      wishX = combatOut.wishX;
      wishZ = combatOut.wishZ;
      crouch = combatOut.crouch;
    } else if (!throwingGrenade) {
      a.zoomLevel = 0;
      a.adsActive = false;
      const navOut = this._updateNavigationAndMove(dt, game, map, bombPlanted, isDesignatedDefuser, smokes);
      wishX = navOut.wishX;
      wishZ = navOut.wishZ;
      crouch = navOut.crouch;
      walk = navOut.walk;
      jump = navOut.jump;
    }

    // Smooth personal-space separation with tangential doorway slide (prevents head-on teammate jitter!)
    const inAimStance = this.combatState === 'BURST' || this.combatState === 'COUNTER_STRAFE';
    const sepRadius = inAimStance ? 0.62 : 0.90;
    const sepRadiusSq = sepRadius * sepRadius;
    const actors = game.actors;
    let rawSepX = 0, rawSepZ = 0;
    for (let i = 0; i < actors.length; i++) {
      const other = actors[i];
      if (other === a || !other.alive) continue;
      const sx = a.pos.x - other.pos.x;
      const sz = a.pos.z - other.pos.z;
      const dSq = sx * sx + sz * sz;
      if (dSq > 0.0001 && dSq < sepRadiusSq) {
        const d = Math.sqrt(dSq);
        const nx = sx / d, nz = sz / d;
        const weight = (sepRadius - d) / sepRadius;
        const push = weight * (inAimStance ? 0.85 : 1.35);
        rawSepX += nx * push;
        rawSepZ += nz * push;
        // Gentle deterministic tangential slide so teammates pass smoothly through doorways/corridors!
        if (!inAimStance && other.team === a.team && (wishX !== 0 || wishZ !== 0)) {
          const slideSign = a.id < other.id ? 1 : -1;
          rawSepX += (-nz) * slideSign * weight * 0.55;
          rawSepZ += (nx) * slideSign * weight * 0.55;
        }
      }
    }
    const sepAlpha = 1 - Math.exp(-12 * dt);
    this._smoothSepX += (rawSepX - this._smoothSepX) * sepAlpha;
    this._smoothSepZ += (rawSepZ - this._smoothSepZ) * sepAlpha;
    wishX += this._smoothSepX;
    wishZ += this._smoothSepZ;

    // Normalize wish direction
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) { wishX /= wishLen; wishZ /= wishLen; }

    a.crouching = crouch;
    a.walking = walk;
    const isActiveFirearm = (wDef.slot === 1 || wDef.slot === 2);
    const baseSpeedMult = wDef.speedMult || 0.9;
    const adsBlend = Math.max(0, Math.min(1, a.adsBlend || 0));
    const targetAdsMult = (wDef.hasScope && wDef.scopedSpeedMult)
      ? Math.min(wDef.scopedSpeedMult, wDef.adsSpeedMult ?? wDef.scopedSpeedMult)
      : (wDef.adsSpeedMult !== undefined ? wDef.adsSpeedMult : baseSpeedMult);
    const speedMult = isActiveFirearm ? (baseSpeedMult + (targetAdsMult - baseSpeedMult) * adsBlend) : baseSpeedMult;
    const speed = PLAYER_PHYSICS.BASE_SPEED * speedMult;
    const moveRes = resolveEntityMovement(a, wishX, wishZ, { maxSpeed: speed, crouch, walk, jump }, map.colliders, dt);
    const surface = moveRes.surface;

    // Bot footsteps sound (audible to player!)
    const hSpeed = Math.hypot(a.vel.x, a.vel.z);
    if (a.onGround && hSpeed > 2.0 && !walk && !crouch) {
      a.stepTimer -= dt;
      if (a.stepTimer <= 0) {
        a.stepTimer = 0.36;
        game.playSpatialFootstep(a.pos, surface);
      }
    }

    // Allow bots to pick up dropped C4 or dropped/floor primary rifles!
    game._checkWeaponPickup(a);
    a.updateMesh(dt);
  }

  // =========================================================================
  // 0. Critically-Damped Angular Velocity Springs (Organic Human Aim & Turns)
  // =========================================================================
  _stepAimSpring(dt, targetYaw, targetPitch, omegaYaw, omegaPitch, maxYawRate = 11.5, maxPitchRate = 6.5) {
    const a = this.actor;
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));

    // Yaw critically-damped smooth damp (C1 continuous, ZERO overshoot, ZERO 1-frame snaps!)
    const yawErr = angleDiff(a.yaw, targetYaw);
    const wy = omegaYaw;
    const expY = Math.exp(-wy * safeDt);
    const x0y = -yawErr;
    const tempY = (this.yawVel + wy * x0y) * safeDt;
    let nextYawVel = (this.yawVel - wy * tempY) * expY;
    const nextXy = (x0y + tempY) * expY;
    let dYaw = nextXy - x0y;
    const maxStepY = maxYawRate * safeDt;
    if (dYaw > maxStepY) { dYaw = maxStepY; nextYawVel = maxYawRate; }
    else if (dYaw < -maxStepY) { dYaw = -maxStepY; nextYawVel = -maxYawRate; }
    a.yaw = wrapAngle(a.yaw + dYaw);
    this.yawVel = nextYawVel;

    // Pitch critically-damped smooth damp
    const clampedPitch = Math.max(-1.15, Math.min(1.15, targetPitch));
    const pitchErr = clampedPitch - a.pitch;
    const wp = omegaPitch;
    const expP = Math.exp(-wp * safeDt);
    const x0p = -pitchErr;
    const tempP = (this.pitchVel + wp * x0p) * safeDt;
    let nextPitchVel = (this.pitchVel - wp * tempP) * expP;
    const nextXp = (x0p + tempP) * expP;
    let dPitch = nextXp - x0p;
    const maxStepP = maxPitchRate * safeDt;
    if (dPitch > maxStepP) { dPitch = maxStepP; nextPitchVel = maxPitchRate; }
    else if (dPitch < -maxStepP) { dPitch = -maxStepP; nextPitchVel = -maxPitchRate; }
    a.pitch = Math.max(-1.15, Math.min(1.15, a.pitch + dPitch));
    this.pitchVel = nextPitchVel;
  }

  // =========================================================================
  // 1. CS2 Counter-Strafe Peeking & Realistic Burst Control
  // =========================================================================
  _enterCombatState(dist, wDef, diff, map, smokes, enemy, isInitial = false) {
    const skill = diff.moveSkill; // 0.45 Easy, 0.70 Normal, 0.88 Hard, 1.00 Expert
    const isSniper = wDef.type === 'sniper';
    const isDeagle = wDef.id === 'deagle';
    const isShotgun = wDef.type === 'shotgun';
    const isSmg = wDef.type === 'smg';
    const isMelee = wDef.type === 'melee';

    this.combatHysteresisTimer = 0.26;

    if (isMelee) {
      this.combatState = 'CLOSE_FIGHT';
      this.combatStateTimer = 0.5;
      this.wantCrouch = false;
      return;
    }

    // Medium/long range (>10m rifles, >7m sniper/deagle, >14m SMG) with hysteresis deadband
    const enterLongDist = isSniper || isDeagle
      ? (this.combatState === 'CLOSE_FIGHT' ? 8.2 : 7.0)
      : (isSmg ? (this.combatState === 'CLOSE_FIGHT' ? 15.0 : 14.0)
               : (this.combatState === 'CLOSE_FIGHT' ? 11.8 : 10.0));
    const needCounterStrafe = dist > enterLongDist;

    if (!needCounterStrafe || (isShotgun && dist <= 11.0)) {
      this.combatState = 'CLOSE_FIGHT';
      this.combatStateTimer = 0.40 + Math.random() * 0.35;
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      if (this.crouchCommitTimer <= 0) {
        this.wantCrouch = dist > 5.0 && !isSmg && Math.random() < (0.18 + skill * 0.18) &&
          this._hasClearCrouchLOS(enemy, map, smokes);
        this.crouchCommitTimer = 0.38;
      }
      this.targetBurstLen = isShotgun ? 1 : (isDeagle ? 2 : Math.min(6, diff.burstLen + 1));
      this.burstShots = 0;
      return;
    }

    this.combatState = 'COUNTER_STRAFE';
    this.burstShots = 0;
    // 0.18s-0.32s counter-strafe settle window smoothly scaled by difficulty
    const minHalt = 0.25 - skill * 0.07; // Expert: 0.18s, Hard: 0.19s, Normal: 0.20s, Easy: 0.22s
    const maxHalt = 0.34 - skill * 0.09; // Expert: 0.25s, Hard: 0.26s, Normal: 0.28s, Easy: 0.30s
    this.combatStateTimer = minHalt + Math.random() * Math.max(0.05, maxHalt - minHalt);
    if (isInitial) {
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    }

    // Optional duck-peek when stopping at medium/long range (with crouchCommitTimer anti-bobbing)
    if (this.crouchCommitTimer <= 0) {
      const duckProb = isSniper ? 0.18 : (0.10 + skill * 0.26);
      this.wantCrouch = dist > 11.0 && Math.random() < duckProb && this._hasClearCrouchLOS(enemy, map, smokes);
      this.crouchCommitTimer = 0.42;
    }
    this.targetBurstLen = this._pickBurstLength(wDef, dist, diff);
  }

  _pickBurstLength(wDef, dist, diff) {
    const skill = diff.moveSkill;
    if (wDef.type === 'sniper' || wDef.type === 'shotgun') return 1;
    if (wDef.id === 'deagle') return dist > 16 ? 1 : (Math.random() < 0.5 ? 1 : 2);
    if (wDef.type === 'pistol') return dist > 18 ? 2 : 3;
    if (wDef.type === 'smg') return dist > 20 ? 3 : Math.min(5, 3 + Math.round(skill * 2));

    // Rifles (AK-47, M4A1, Galil, FAMAS): realistic 2-4 round bursts at mid/long range!
    if (dist > 25) return Math.random() < 0.55 ? 2 : 3;
    if (dist > 14) {
      const base = skill >= 0.85 ? 3 : 2;
      return base + (Math.random() < 0.5 ? 1 : 0); // 2-4 rounds
    }
    return Math.min(4, Math.max(2, diff.burstLen - 1));
  }

  _hasClearCrouchLOS(enemy, map, smokes) {
    const a = this.actor;
    const targetY = enemy.pos.y + (enemy.crouching ? 0.90 : this.aimHeightOffset);
    _crouchEye.set(a.pos.x, a.pos.y + PLAYER_PHYSICS.CROUCH_EYE_HEIGHT, a.pos.z);
    _enemyAim.set(enemy.pos.x, targetY, enemy.pos.z);
    return hasLineOfSight(_crouchEye, _enemyAim, map.colliders, smokes);
  }

  _pickClearStrafeDir(desiredDir, map) {
    const a = this.actor;
    const rightX = Math.cos(a.yaw);
    const rightZ = -Math.sin(a.yaw);
    const eyeY = a.pos.y + 1.05;
    _crouchEye.set(a.pos.x, eyeY, a.pos.z);
    _probePt.set(a.pos.x + rightX * desiredDir * 1.25, eyeY, a.pos.z + rightZ * desiredDir * 1.25);
    if (hasLineOfSight(_crouchEye, _probePt, map.colliders, [])) return desiredDir;

    // Flip if desired strafe hits a nearby wall
    _probePt.set(a.pos.x - rightX * desiredDir * 1.25, eyeY, a.pos.z - rightZ * desiredDir * 1.25);
    if (hasLineOfSight(_crouchEye, _probePt, map.colliders, [])) return -desiredDir;
    return 0;
  }

  _updateCombat(dt, game, map, diff, wDef, bestEnemy, bestDist, smokes) {
    const a = this.actor;
    const now = game.elapsedTime;
    const myEyeH = a.crouching ? PLAYER_PHYSICS.CROUCH_EYE_HEIGHT : PLAYER_PHYSICS.EYE_HEIGHT;
    const targetY = bestEnemy.pos.y + (bestEnemy.crouching ? 0.90 : this.aimHeightOffset);
    const dx = bestEnemy.pos.x - a.pos.x;
    const dy = targetY - (a.pos.y + myEyeH);
    const dz = bestEnemy.pos.z - a.pos.z;
    const horiz = Math.max(0.01, Math.hypot(dx, dz));
    const desiredYaw = Math.atan2(-dx, -dz);
    const desiredPitch = Math.atan2(dy, horiz);

    // Critically-damped human aim tracking (smooth acceleration onto flick, zero overshoot/twitch!)
    const omegaYaw = 10.5 + diff.moveSkill * 6.5;
    const omegaPitch = 11.0 + diff.moveSkill * 4.5;
    const maxYawRate = 8.8 + diff.moveSkill * 4.7;
    this._stepAimSpring(dt, desiredYaw, desiredPitch, omegaYaw, omegaPitch, maxYawRate, 7.2);

    const isSniper = wDef.type === 'sniper';
    const isSmg = wDef.type === 'smg';
    const isMelee = wDef.type === 'melee';
    const isDeagle = wDef.id === 'deagle';
    const hSpeed = Math.hypot(a.vel.x, a.vel.z);

    if (this.combatState === 'NONE') {
      this._enterCombatState(bestDist, wDef, diff, map, smokes, bestEnemy, false);
    }

    const isFirearm = (wDef.slot === 1 || wDef.slot === 2);
    const drawReady = now >= a.drawEndTime;
    const inAdsCombatState = (this.combatState === 'COUNTER_STRAFE' || this.combatState === 'BURST');
    const sniperMinDist = diff.moveSkill <= 0.50 ? 11.0 : 9.0;
    const adsMinDist = diff.moveSkill <= 0.50 ? 13.0 : (diff.moveSkill <= 0.75 ? 9.5 : 8.0);
    const sniperSettleTime = 0.24 - diff.moveSkill * 0.155; // Easy ~0.17s, Normal ~0.13s, Hard ~0.10s, Expert ~0.085s

    // Universal BattleBit ADS: strictly gated on drawReady & !reloading; range-scaled by difficulty so Easy/Normal feel fair!
    if (isSniper) {
      const boltReadySoon = now >= a.nextFireTime - 0.32;
      const wantScope = drawReady && !a.reloading && bestDist > sniperMinDist && boltReadySoon && this.combatState !== 'JIGGLE';
      a.zoomLevel = wantScope ? 1 : 0;
      a.adsActive = wantScope;
    } else {
      a.zoomLevel = 0;
      a.adsActive = isFirearm && !isMelee && drawReady && !a.reloading && bestDist > adsMinDist && inAdsCombatState;
    }

    let wishX = 0, wishZ = 0;
    let crouch = this.wantCrouch;
    let allowFire = false;

    if (isMelee) {
      // Knife bot rushes straight toward target
      wishX = -Math.sin(a.yaw);
      wishZ = -Math.cos(a.yaw);
      crouch = false;
      allowFire = bestDist < 2.6;
    } else if (this.combatState === 'COUNTER_STRAFE') {
      // Crisp CS2 counter-strafe braking: oppose current velocity until halted below move-spread threshold!
      if (hSpeed > 1.35) {
        wishX = -a.vel.x / hSpeed;
        wishZ = -a.vel.z / hSpeed;
      } else {
        wishX = 0;
        wishZ = 0;
      }
      crouch = this.wantCrouch;

      const settled = hSpeed < PLAYER_PHYSICS.MOVE_SPREAD_THRESH * 0.78;
      if (settled && this.combatStateTimer <= 0.14) {
        // Halted cleanly -> enter accurate BURST (preserve any settled 1st-shot burstShots count!)
        this.combatState = 'BURST';
        this.combatStateTimer = isSniper ? 0.45 : (0.48 + this.targetBurstLen * 0.11);
      } else if (this.combatStateTimer <= 0) {
        this.combatState = 'BURST';
        this.combatStateTimer = 0.55;
      }
      // Allow immediate 1st shot once stabilized (and sniper scope settled by difficulty at mid/long range)
      const sniperSettled = !isSniper || bestDist <= sniperMinDist || (a.zoomLevel > 0 && (a.zoomTime === undefined || a.zoomTime >= sniperSettleTime));
      allowFire = settled && (!isSniper || hSpeed < 1.9) && sniperSettled;
    } else if (this.combatState === 'BURST') {
      // Stationary/duck-peeking accurate burst!
      if (hSpeed > 1.6) {
        wishX = -a.vel.x / hSpeed;
        wishZ = -a.vel.z / hSpeed;
      } else {
        wishX = 0;
        wishZ = 0;
      }
      crouch = this.wantCrouch;
      const sniperSettled = !isSniper || bestDist <= sniperMinDist || (a.zoomLevel > 0 && (a.zoomTime === undefined || a.zoomTime >= sniperSettleTime));
      allowFire = (!isSniper || hSpeed < 2.0) && sniperSettled;

      // Timeout safety if enemy keeps ducking or weapon was reloading
      if (this.combatStateTimer <= 0) {
        this._startJiggle(wDef, bestDist, diff, map);
      }
    } else if (this.combatState === 'JIGGLE') {
      // Dynamic ADAD strafe reposition between bursts (holds fire at >10m for readable realistic gunfights!)
      crouch = false;
      this.wantCrouch = false;
      const rightX = Math.cos(a.yaw);
      const rightZ = -Math.sin(a.yaw);
      wishX = rightX * this.strafeDir;
      wishZ = rightZ * this.strafeDir;

      // Close distance with short-range weapons (SMG/Shotgun) if enemy is very far
      if (bestDist > 26 && (isSmg || wDef.type === 'shotgun')) {
        wishX += -Math.sin(a.yaw) * 0.65;
        wishZ += -Math.cos(a.yaw) * 0.65;
      } else if (bestDist < 5.5 && !isSmg) {
        wishX += Math.sin(a.yaw) * 0.45;
        wishZ += Math.cos(a.yaw) * 0.45;
      }

      // Only SMGs at close-mid (<14m) keep light suppressive fire while strafing
      allowFire = isSmg && bestDist < 14.0;

      if (this.combatStateTimer <= 0) {
        // Snap back into counter-strafe halt (or smooth close-fight if enemy rushed inside deadband!)
        const closeCut = isSniper || isDeagle ? 5.8 : (isSmg ? 11.5 : 8.5);
        if (bestDist < closeCut && this.combatHysteresisTimer <= 0) {
          this._enterCombatState(bestDist, wDef, diff, map, smokes, bestEnemy, false);
        } else {
          this._enterCombatState(Math.max(bestDist, closeCut + 2.0), wDef, diff, map, smokes, bestEnemy, false);
        }
      }
    } else {
      // CLOSE_FIGHT (<= 10m): responsive close-range strafe/micro-stop duel
      const rightX = Math.cos(a.yaw);
      const rightZ = -Math.sin(a.yaw);
      if (this.combatStateTimer <= 0) {
        this.strafeDir = this._pickClearStrafeDir(this.strafeDir === 0 ? (Math.random() < 0.5 ? 1 : -1) : -this.strafeDir, map);
        this.combatStateTimer = 0.34 + Math.random() * 0.38;
        if (this.crouchCommitTimer <= 0) {
          this.wantCrouch = bestDist > 4.5 && !isSmg && Math.random() < 0.25 && this._hasClearCrouchLOS(bestEnemy, map, smokes);
          this.crouchCommitTimer = 0.38;
        }
      }
      wishX = rightX * this.strafeDir * (this.wantCrouch ? 0.35 : 0.92);
      wishZ = rightZ * this.strafeDir * (this.wantCrouch ? 0.35 : 0.92);
      if (bestDist < 4.5 && wDef.type !== 'shotgun') {
        wishX += Math.sin(a.yaw) * 0.55;
        wishZ += Math.cos(a.yaw) * 0.55;
      }
      crouch = this.wantCrouch;
      allowFire = true;

      // Wide hysteresis deadband + dwell timer prevents 9.9m/10.1m state flip-flopping!
      const exitCloseDist = isSniper || isDeagle ? 8.2 : (isSmg ? 15.0 : 11.8);
      if (bestDist > exitCloseDist && this.combatHysteresisTimer <= 0) {
        this._enterCombatState(bestDist, wDef, diff, map, smokes, bestEnemy, false);
      }
    }

    // Teammate line-of-fire sidestep (avoid shooting straight into teammate's back!)
    let teammateBlocking = false;
    const aimDirX = dx / horiz, aimDirZ = dz / horiz;
    const actors = game.actors;
    for (let i = 0; i < actors.length; i++) {
      const mate = actors[i];
      if (mate === a || !mate.alive || mate.team !== a.team) continue;
      const mx = mate.pos.x - a.pos.x, mz = mate.pos.z - a.pos.z;
      const proj = mx * aimDirX + mz * aimDirZ;
      if (proj > 0.4 && proj < bestDist - 0.5) {
        const perpSigned = mx * (-aimDirZ) + mz * aimDirX;
        if (Math.abs(perpSigned) < 0.64) {
          teammateBlocking = true;
          const side = perpSigned >= 0 ? -1 : 1;
          wishX = Math.cos(a.yaw) * side;
          wishZ = -Math.sin(a.yaw) * side;
          crouch = false;
          break;
        }
      }
    }

    // Shoot after reaction time with difficulty-scaled burst precision & recoil compensation!
    if (allowFire && !teammateBlocking && this.seeTimer >= this.engageReaction && this.burstPauseTimer <= 0 && !a.reloading) {
      const angleErr = Math.abs(angleDiff(a.yaw, desiredYaw));
      const aimTol = isSniper ? 0.11 : (isDeagle ? 0.15 : 0.21);
      if (angleErr < aimTol) {
        // Difficulty-scaled halted stance factor (balances BattleBit ADS multiplier so Easy/Normal feel fair & Hard/Expert stay crisp!)
        const haltedFactor = 1.04 - diff.moveSkill * 0.28; // Easy ~0.91, Normal ~0.84, Hard ~0.79, Expert ~0.76
        const stanceFactor = hSpeed < 1.5
          ? haltedFactor
          : (hSpeed < PLAYER_PHYSICS.MOVE_SPREAD_THRESH ? Math.min(1.06, haltedFactor + 0.14) : 1.18);
        const extraSpread = diff.aimSpread * stanceFactor;
        const fired = game.fireWeapon(a, extraSpread);
        if (fired) {
          // Immediately drop ADS/scope if last clip round synchronously triggered auto-reload!
          if (a.reloading) {
            a.adsActive = false;
            a.zoomLevel = 0;
          }
          // Difficulty-scaled recoil compensation (Expert tight bursts, Easy/Normal natural climb with BattleBit ADS)
          const recKeep = 0.84 - diff.moveSkill * 0.50; // Easy ~0.62, Normal ~0.49, Hard ~0.40, Expert ~0.34
          a.punchAngle.x *= recKeep;
          a.punchAngle.y *= (recKeep + 0.08);
          this.burstShots++;

          if (isDeagle && bestDist > 12) {
            // Crisp single-tap spacing for Desert Eagle
            this.burstPauseTimer = 0.24 + (1.0 - diff.moveSkill) * 0.18;
          }

          if (this.burstShots >= this.targetBurstLen) {
            this.burstShots = 0;
            const hsProb = Math.max(0.08, (diff.moveSkill - 0.34) * 0.72);
            this.aimHeightOffset = Math.random() < hsProb ? 1.49 : 1.18;

            if (this.combatState === 'BURST' || this.combatState === 'COUNTER_STRAFE') {
              this._startJiggle(wDef, bestDist, diff, map);
            } else {
              // Close-fight brief pause between bursts
              this.burstPauseTimer = 0.16 + (1.0 - diff.moveSkill) * 0.18 + Math.random() * 0.10;
            }
          }
        }
      }
    }

    // Sync nav steering filter gently so leaving combat flows seamlessly into movement
    this._smoothNavWishX = wishX;
    this._smoothNavWishZ = wishZ;
    _combatOut.wishX = wishX;
    _combatOut.wishZ = wishZ;
    _combatOut.crouch = crouch;
    return _combatOut;
  }

  _startJiggle(wDef, dist, diff, map) {
    const skill = diff.moveSkill;
    this.combatState = 'JIGGLE';
    this.wantCrouch = false;
    this.burstShots = 0;
    this.actor.adsActive = false;
    this.actor.zoomLevel = 0;

    // Alternate strafe direction for authentic ADAD jiggle-peeking (checking walls so bot doesn't grind a wall!)
    const nextDir = this.strafeDir === 0 ? (Math.random() < 0.5 ? 1 : -1) : (Math.random() < 0.80 ? -this.strafeDir : this.strafeDir);
    this.strafeDir = this._pickClearStrafeDir(nextDir, map);

    if (wDef.type === 'sniper' || wDef.type === 'shotgun') {
      // Sidestep evasive movement during bolt/pump cycle
      this.combatStateTimer = 0.58 + Math.random() * 0.30;
    } else if (wDef.id === 'deagle') {
      this.combatStateTimer = (0.32 - skill * 0.08) + Math.random() * 0.18;
    } else {
      // Crisp ADAD jiggle cadence scaled by difficulty (Expert 0.24-0.38s, Normal 0.34-0.52s, Easy 0.44-0.62s)
      const baseJiggle = 0.54 - skill * 0.28;
      this.combatStateTimer = baseJiggle + Math.random() * 0.16;
    }
    this.burstPauseTimer = 0.08 + (1.0 - skill) * 0.14;
  }

  _findDestructibleCoverNear(pos, map) {
    if (!pos || !map || !map.destructibles || map.destructibles.length === 0) return null;
    const a = this.actor;
    let bestScore = Infinity;
    let found = false;
    let bestX = 0, bestY = 0, bestZ = 0;
    for (let i = 0; i < map.destructibles.length; i++) {
      const d = map.destructibles[i];
      if (!d || d.destroyed || !d.bounds || (d.collider && d.collider.disabled)) continue;
      const b = d.bounds;
      // Never target elevated top-stacked crates (a_stack_top / b_stack_top); breaching the base crate cascades both!
      if (b.minY > pos.y + 1.35 || b.maxY < pos.y + 0.35 || Math.abs(b.minY - a.pos.y) > 3.2) continue;

      const cx = (b.minX + b.maxX) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const dxE = cx - pos.x, dzE = cz - pos.z;
      const dEnemySq = dxE * dxE + dzE * dzE;
      if (dEnemySq > 4.5 * 4.5) continue;

      const dBot = Math.hypot(cx - a.pos.x, cz - a.pos.z);
      if (dBot < 7.5 || dBot > 21.5) continue;

      // Aim at nearest outer face of the wooden crate/door pulled 0.55m toward bot so HE lands cleanly & breaches it!
      const clX = Math.max(b.minX, Math.min(b.maxX, a.pos.x));
      const clZ = Math.max(b.minZ, Math.min(b.maxZ, a.pos.z));
      const toBotX = a.pos.x - clX, toBotZ = a.pos.z - clZ;
      const toBotLen = Math.max(0.01, Math.hypot(toBotX, toBotZ));
      const tx = clX + (toBotX / toBotLen) * 0.55;
      const ty = b.minY + 0.15;
      const tz = clZ + (toBotZ / toBotLen) * 0.55;

      _probePt.set(tx, b.minY + Math.min(1.4, (b.maxY - b.minY) * 0.55), tz);
      if (!hasLineOfSight(_eyePos, _probePt, map.colliders, [])) continue;

      const cascadeBonus = (d.cascadeChildren && d.cascadeChildren.length > 0) ? -1.5 : 0;
      const score = dEnemySq + cascadeBonus;
      if (score < bestScore) {
        bestScore = score;
        bestX = tx; bestY = ty; bestZ = tz;
        found = true;
      }
    }
    if (!found) return null;
    _breachTarget.set(bestX, bestY, bestZ);
    return _breachTarget;
  }

  // =========================================================================
  // 2. Active Tactical Grenade Deployment (Smoke / Flash / HE via slot-4 fireWeapon)
  // =========================================================================
  _hasTeamGrenadeInFlight(activeGrenades, gType, targetPos, radius) {
    const team = this.actor.team;
    for (let i = 0; i < activeGrenades.length; i++) {
      const g = activeGrenades[i];
      if (g.type !== gType) continue;
      if (g.owner && g.owner.team === team) {
        if (!targetPos || g.pos.distanceTo(targetPos) < radius) return true;
      }
    }
    return false;
  }

  _isFriendlyNear(actors, targetPos, safeDist) {
    const a = this.actor;
    for (let i = 0; i < actors.length; i++) {
      const m = actors[i];
      if (m === a || !m.alive || m.team !== a.team) continue;
      if (m.pos.distanceTo(targetPos) < safeDist) return true;
    }
    return false;
  }

  _startGrenadeThrow(map, now, gType, targetPos, isAirPop = false, throwMode = 'far') {
    const a = this.actor;
    const invG = a.inventory.grenades;
    const gIdx = invG.indexOf(gType);
    if (gIdx < 0) return false;
    // Quick lob sight check toward elevated midpoint so bot doesn't slam grenades into closed walls
    _lobPt.set(targetPos.x, targetPos.y + (isAirPop ? 2.1 : 1.5), targetPos.z);
    if (!hasLineOfSight(_eyePos, _lobPt, map.colliders, [])) return false;

    if (a.activeSlot === 4 || a.switchSlot(4, now)) {
      a.adsActive = false;
      a.zoomLevel = 0;
      a.activeGrenadeIdx = gIdx;
      a.pendingThrowMode = throwMode;
      a.grenadeHolding = throwMode;
      a.updateWeaponVisual();
      const plan = this._grenadePlan;
      plan.type = gType;
      plan.targetPos.copy(targetPos);
      plan.startTime = now;
      plan.isAirPop = isAirPop;
      plan.throwMode = throwMode;
      this.pendingGrenade = plan;
      return true;
    }
    return false;
  }

  _abortPendingGrenade(now, wantWeaponSlot, cooldown = 2.5) {
    const a = this.actor;
    this.pendingGrenade = null;
    a.pendingThrowMode = null;
    a.grenadeHolding = null;
    a.adsActive = false;
    a.zoomLevel = 0;
    this.grenadeCooldown = Math.max(this.grenadeCooldown, cooldown);
    if (a.activeSlot !== wantWeaponSlot) {
      a.switchSlot(wantWeaponSlot, now);
      a.updateWeaponVisual();
    }
  }

  _tryPlanTacticalGrenade(game, map, bombPlanted, bestEnemy, bestDist, isDesignatedDefuser) {
    const a = this.actor;
    const now = game.elapsedTime;
    const invG = a.inventory.grenades;
    if (!invG || invG.length === 0) return;

    // Never pull out a grenade when an enemy is right in our face!
    if (bestEnemy && bestDist < 11.5) return;

    const hasSmoke = invG.includes('smokegrenade');
    const hasFlash = invG.includes('flashbang');
    const hasHe = invG.includes('hegrenade');
    const smokes = game.world.smokes || [];
    const activeGrenades = game.world.grenades || [];
    const actors = game.actors;

    // PRIORITY 1: CT Smoke on Planted C4 before defusing ('short' underhand when close, 'mid' medium, 'far' long!)
    if (a.team === TEAMS.CT && bombPlanted && hasSmoke && game.world.plantedC4) {
      const c4Pos = game.world.plantedC4.pos;
      const dC4 = a.pos.distanceTo(c4Pos);
      if (dC4 >= 3.4 && dC4 <= 19.0 && (!bestEnemy || bestDist > 12.0)) {
        const alreadySmoked = isPointInSmoke(c4Pos, smokes, 5.2) || this._hasTeamGrenadeInFlight(activeGrenades, 'smokegrenade', c4Pos, 10);
        if (!alreadySmoked && (isDesignatedDefuser || dC4 < 14)) {
          const mode = dC4 < 8.5 ? 'short' : (dC4 < 13.5 ? 'mid' : 'far');
          if (this._startGrenadeThrow(map, now, 'smokegrenade', c4Pos, false, mode)) return;
        }
      }
    }

    // PRIORITY 2: Destructible Wood Cover Breach HE OR Flashbang/HE at LIVING enemy behind cover (`lastSeenPos`)!
    // Uses 'short' underhand pop-flashes around close corners (6-10.5m), 'mid' lobs over crates (10.5-16m), 'far' deep (>16m)
    if (!bestEnemy && this.targetEnemy && this.targetEnemy.alive && this.lastSeenPos &&
        this.loseTimer >= 0.30 && this.loseTimer <= 3.2 && (hasHe || hasFlash)) {
      // Tactical breach: if enemy ducked behind an intact destructible wood crate/door & we carry HE, blow it open!
      if (hasHe && this.loseTimer < 2.6) {
        const woodTarget = this._findDestructibleCoverNear(this.lastSeenPos, map);
        if (woodTarget && !this._isFriendlyNear(actors, woodTarget, 6.2) && !this._hasTeamGrenadeInFlight(activeGrenades, 'hegrenade', woodTarget, 12)) {
          const dWood = a.pos.distanceTo(woodTarget);
          const breachMode = dWood < 14.5 ? 'mid' : 'far';
          if (this._startGrenadeThrow(map, now, 'hegrenade', woodTarget, false, breachMode)) return;
        }
      }

      const dLast = a.pos.distanceTo(this.lastSeenPos);
      if (dLast >= 6.0 && dLast <= 23.5 && !this._isFriendlyNear(actors, this.lastSeenPos, 6.2)) {
        let pickType = null;
        let throwMode = 'far';
        if (dLast < 10.5) {
          // Close corner/pillar: crisp underhand 'short' pop-flash (avoid self-HE at <8.5m!)
          if (hasFlash) {
            pickType = 'flashbang';
            throwMode = 'short';
          } else if (hasHe && dLast >= 8.5) {
            pickType = 'hegrenade';
            throwMode = 'mid';
          }
        } else if (dLast <= 16.0) {
          // Medium crate lob
          pickType = (hasHe && this.loseTimer < 2.2) ? 'hegrenade' : (hasFlash ? 'flashbang' : 'hegrenade');
          throwMode = 'mid';
        } else {
          pickType = (hasHe && this.loseTimer < 2.2 && dLast < 21.5) ? 'hegrenade' : (hasFlash ? 'flashbang' : 'hegrenade');
          throwMode = 'far';
        }
        if (pickType && !this._hasTeamGrenadeInFlight(activeGrenades, pickType, this.lastSeenPos, 14)) {
          if (this._startGrenadeThrow(map, now, pickType, this.lastSeenPos, pickType === 'flashbang', throwMode)) return;
        }
      }
    }

    // PRIORITY 3: Dust2 Choke-Point Smokes ('far' long smokes, 'mid' closer lobs)
    if (map.name === 'de_dust2' && hasSmoke && (!bestEnemy || bestDist > 14)) {
      const activeSite = bombPlanted
        ? (game.round.bombSiteId || game.world.plantedC4?.siteId || this.targetSite)
        : (a.team === TEAMS.T ? this.targetSite : (this.role === 'anchor_a' ? 'A' : (this.role === 'anchor_b' ? 'B' : null)));

      const fwdX = -Math.sin(a.yaw), fwdZ = -Math.cos(a.yaw);
      for (let i = 0; i < DUST2_SMOKE_CHOKES.length; i++) {
        const ch = DUST2_SMOKE_CHOKES[i];
        if (ch.teams !== 'BOTH' && ch.teams !== a.team) continue;
        if (activeSite && !ch.sites.includes(activeSite) && ch.id !== 'mid_doors') continue;

        const d = a.pos.distanceTo(ch.pos);
        if (d < ch.minDist || d > ch.maxDist) continue;

        // Only smoke chokes generally ahead of our movement/facing
        const tx = ch.pos.x - a.pos.x, tz = ch.pos.z - a.pos.z;
        const dot = (tx * fwdX + tz * fwdZ) / Math.max(0.01, Math.hypot(tx, tz));
        if (dot < 0.28) continue;

        if (isPointInSmoke(ch.pos, smokes, 6.2) || this._hasTeamGrenadeInFlight(activeGrenades, 'smokegrenade', ch.pos, 10)) continue;
        const mode = d < 12.5 ? 'mid' : 'far';
        if (this._startGrenadeThrow(map, now, 'smokegrenade', ch.pos, false, mode)) return;
      }
    }

    // PRIORITY 4: Retake Flash into Planted Site, Contact Utility during JIGGLE, or Corner Pop-Flash on Heard Steps!
    if (a.team === TEAMS.CT && bombPlanted && hasFlash && game.world.plantedC4 && !bestEnemy) {
      const c4Pos = game.world.plantedC4.pos;
      const dC4 = a.pos.distanceTo(c4Pos);
      if (dC4 >= 9.0 && dC4 <= 22.0 && !this._isFriendlyNear(actors, c4Pos, 7.2) && !this._hasTeamGrenadeInFlight(activeGrenades, 'flashbang', c4Pos, 15)) {
        const mode = dC4 < 14.0 ? 'mid' : 'far';
        if (this._startGrenadeThrow(map, now, 'flashbang', c4Pos, true, mode)) return;
      }
    } else if (bestEnemy && bestDist >= 12.5 && bestDist <= 22.5 && this.combatState === 'JIGGLE' && this.seeTimer > 0.45 && (hasHe || hasFlash)) {
      if (!this._isFriendlyNear(actors, bestEnemy.pos, 6.5)) {
        const pickType = hasHe ? 'hegrenade' : 'flashbang';
        const mode = bestDist < 16.0 ? 'mid' : 'far';
        if (!this._hasTeamGrenadeInFlight(activeGrenades, pickType, bestEnemy.pos, 14) && Math.random() < 0.35) {
          if (this._startGrenadeThrow(map, now, pickType, bestEnemy.pos, pickType === 'flashbang', mode)) return;
        }
      }
    } else if (!bestEnemy && this.heardTimer > 1.8 && this.heardPos && (hasFlash || hasHe)) {
      const dH = a.pos.distanceTo(this.heardPos);
      if (dH >= 6.5 && dH <= 21.0 && !this._isFriendlyNear(actors, this.heardPos, 6.8)) {
        const pickType = (dH < 10.5 && hasFlash) ? 'flashbang' : (hasFlash ? 'flashbang' : 'hegrenade');
        if (pickType === 'hegrenade' && dH < 9.0) return;
        const mode = dH < 10.5 ? 'short' : (dH < 15.5 ? 'mid' : 'far');
        if (!this._hasTeamGrenadeInFlight(activeGrenades, pickType, this.heardPos, 14) && Math.random() < 0.34) {
          if (this._startGrenadeThrow(map, now, pickType, this.heardPos, pickType === 'flashbang', mode)) return;
        }
      }
    }
  }

  _updatePendingGrenade(dt, game, map, isLive, bestEnemy, bestDist, wantWeaponSlot) {
    const a = this.actor;
    const now = game.elapsedTime;
    const plan = this.pendingGrenade;

    // Safety aborts: close enemy rush, flashed, phase ended, timeout, or missing grenade
    if (!isLive || a.flashBlind >= 0.45 || (bestEnemy && bestDist < 9.5) ||
        now - plan.startTime > 1.25 || a.inventory.grenades.length === 0 || a.activeSlot !== 4) {
      this._abortPendingGrenade(now, wantWeaponSlot, 2.2);
      _grenOut.active = false; _grenOut.wishX = 0; _grenOut.wishZ = 0;
      return _grenOut;
    }

    const gIdx = a.inventory.grenades.indexOf(plan.type);
    if (gIdx < 0) {
      this._abortPendingGrenade(now, wantWeaponSlot, 2.0);
      _grenOut.active = false; _grenOut.wishX = 0; _grenOut.wishZ = 0;
      return _grenOut;
    }
    a.activeGrenadeIdx = gIdx;
    a.grenadeHolding = plan.throwMode || 'far';

    // Closed-form ballistic throw calculation calibrated per CS2 3-mode throw strength ('far' | 'mid' | 'short')
    const prof = GRENADE_THROW_PROFILES[plan.throwMode] || GRENADE_THROW_PROFILES.far;
    const tx = plan.targetPos.x - _eyePos.x;
    const tz = plan.targetPos.z - _eyePos.z;
    const horiz = Math.max(1.5, Math.hypot(tx, tz));
    const targetY = plan.targetPos.y + (plan.isAirPop ? (plan.throwMode === 'short' ? 1.45 : 1.85) : 0.20);
    const dy = targetY - _eyePos.y;
    const estT = Math.min(prof.maxT, Math.max(0.26, horiz / (prof.speed * 0.92)));
    const sinPitch = Math.max(-0.42, Math.min(0.56, (dy / estT + 9.25 * estT - prof.loftVy) / prof.speed));
    let desiredPitch = Math.asin(sinPitch);

    // Cap vertical loft inside Dust2 B tunnels (ceiling at y=4.6m) so grenades never bounce off ceiling!
    if (map.name === 'de_dust2' && isPointInDust2Tunnel(a.pos)) {
      desiredPitch = Math.min(desiredPitch, 0.20);
    }
    const desiredYaw = Math.atan2(-tx, -tz);

    // Critically-damped grenade aim (smooth windup arc, zero snapping!)
    this._stepAimSpring(dt, desiredYaw, desiredPitch, 13.0, 12.0, 9.5, 6.5);

    // Brake smoothly during throw windup
    let wishX = 0, wishZ = 0;
    const hSpeed = Math.hypot(a.vel.x, a.vel.z);
    if (hSpeed > 1.5) {
      wishX = -a.vel.x / hSpeed;
      wishZ = -a.vel.z / hSpeed;
    }

    // Release grenade cleanly via game.fireWeapon(a, 0) with actor.pendingThrowMode set!
    if (now >= a.drawEndTime && now >= a.nextFireTime &&
        Math.abs(angleDiff(a.yaw, desiredYaw)) < 0.18 &&
        Math.abs(a.pitch - desiredPitch) < 0.18) {
      // Verify 1.5m forward wall clearance so bot never throws an HE/Flashbang into its own face
      const cp = Math.cos(a.pitch);
      const aimX = -Math.sin(a.yaw) * cp;
      const aimY = Math.sin(a.pitch);
      const aimZ = -Math.cos(a.yaw) * cp;
      _probePt.set(_eyePos.x + aimX * 1.5, _eyePos.y + aimY * 1.5, _eyePos.z + aimZ * 1.5);

      if (!hasLineOfSight(_eyePos, _probePt, map.colliders, [])) {
        this._abortPendingGrenade(now, wantWeaponSlot, 2.8);
        _grenOut.active = false; _grenOut.wishX = 0; _grenOut.wishZ = 0;
        return _grenOut;
      }

      a.pendingThrowMode = plan.throwMode || 'far';
      const thrown = game.fireWeapon(a, 0);
      a.pendingThrowMode = null;
      a.grenadeHolding = null;

      if (thrown) {
        const msg = plan.type === 'smokegrenade'
          ? (plan.throwMode === 'short' ? '近点投烟掩护！' : '烟雾弹掩护！')
          : (plan.type === 'flashbang'
            ? (plan.throwMode === 'short' ? '低抛闪光，注意背闪！' : '投掷闪光弹！')
            : '高爆手雷，注意隐蔽！');
        this._tryTeamRadio(game, msg);
        this.pendingGrenade = null;
        this.grenadeCooldown = 11.0 + Math.random() * 6.5;
        a.switchSlot(wantWeaponSlot, now);
        a.updateWeaponVisual();
        _grenOut.active = false; _grenOut.wishX = 0; _grenOut.wishZ = 0;
        return _grenOut;
      }
    }

    _grenOut.active = true; _grenOut.wishX = wishX; _grenOut.wishZ = wishZ;
    return _grenOut;
  }

  // =========================================================================
  // 2B. Authentic CS Tactical Radio Comms (Strictly >= 6.5s Per-Team Throttle)
  // =========================================================================
  _tryTeamRadio(game, text) {
    const a = this.actor;
    if (!a.alive || !text || !game || !game.player || !game.ui || typeof game.ui.addRadioMessage !== 'function') {
      return false;
    }
    if (a.team !== game.player.team) return false;
    const now = game.elapsedTime || 0;
    const team = a.team;
    if (_teamRadioLastTime[team] > now) _teamRadioLastTime[team] = -999;
    if (now - _teamRadioLastTime[team] < TEAM_RADIO_COOLDOWN) return false;
    _teamRadioLastTime[team] = now;
    game.ui.addRadioMessage(a.name, text);
    return true;
  }

  _buildRoundStratMessage(map) {
    const a = this.actor;
    if (map.mode === GAME_MODES.ELIMINATION) {
      return Math.random() < 0.55 ? '两翼绕柱包抄，抢占中路火力！' : '默认控图，稳步推进！';
    }
    if (a.team === TEAMS.T) {
      if (this.buyPlan === 'ECO') return '经济局存钱，抱团打近点！';
      if (Math.random() < 0.28) return '默认控图，稳步推进！';
      return `全员集结进攻 ${this.targetSite} 点！`;
    }
    if (this.buyPlan === 'ECO') return '经济局保守卡点，准备集火补枪！';
    return Math.random() < 0.50 ? '默认控图，守好 A/B 包点！' : '双人卡点控中，注意及时补防！';
  }

  // =========================================================================
  // 3. Smart Site Executes, Post-Plant Crossfires, CT Retakes & Iceworld Flanking
  // =========================================================================
  _isDesignatedDefuser(game) {
    const a = this.actor;
    if (!game.world.plantedC4 || a.team !== TEAMS.CT) return false;
    const c4Pos = game.world.plantedC4.pos;

    // If any living CT (including player) is already actively defusing, respect them!
    let activeDefuser = null;
    for (let i = 0; i < game.actors.length; i++) {
      const o = game.actors[i];
      if (o.alive && o.team === TEAMS.CT && o.defusing) {
        activeDefuser = o;
        break;
      }
    }
    if (activeDefuser) return activeDefuser === a;

    // Deterministic single CT bot selection: prioritize Defuse Kit (-8m bonus) & proximity to C4
    let bestActor = null;
    let bestScore = Infinity;
    for (let i = 0; i < game.actors.length; i++) {
      const o = game.actors[i];
      if (!o.alive || o.team !== TEAMS.CT || o.isPlayer) continue;
      const dist = o.pos.distanceTo(c4Pos);
      const score = dist - (o.hasDefuseKit ? 8.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestActor = o;
      }
    }
    return bestActor === a;
  }

  _checkCornerLookAheadClear(nextWp, map) {
    const a = this.actor;
    const y = a.pos.y + 0.92;
    const dx = nextWp.x - a.pos.x;
    const dz = nextWp.z - a.pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return true;
    const perpX = (-dz / len) * 0.42;
    const perpZ = (dx / len) * 0.42;

    // Check center AND left/right shoulder lines so corner rounding never clips door frames or pillars!
    _cornerA.set(a.pos.x, y, a.pos.z);
    _cornerB.set(nextWp.x, nextWp.y + 0.92, nextWp.z);
    if (!hasLineOfSight(_cornerA, _cornerB, map.colliders, [])) return false;

    _cornerA.set(a.pos.x + perpX, y, a.pos.z + perpZ);
    _cornerB.set(nextWp.x + perpX, nextWp.y + 0.92, nextWp.z + perpZ);
    if (!hasLineOfSight(_cornerA, _cornerB, map.colliders, [])) return false;

    _cornerA.set(a.pos.x - perpX, y, a.pos.z - perpZ);
    _cornerB.set(nextWp.x - perpX, nextWp.y + 0.92, nextWp.z - perpZ);
    return hasLineOfSight(_cornerA, _cornerB, map.colliders, []);
  }

  _updateWallWhiskers(dt, wishX, wishZ, map) {
    const a = this.actor;
    let targetAvoidX = this._wallAvoidX;
    let targetAvoidZ = this._wallAvoidZ;

    if (this.wallWhiskerTimer <= 0) {
      this.wallWhiskerTimer = 0.08; // ~12Hz lightweight analytical feelers
      const len = Math.hypot(wishX, wishZ);
      if (len > 0.25) {
        const fx = wishX / len, fz = wishZ / len;
        const cosA = 0.883, sinA = 0.469; // +-28 deg whiskers
        const reach = 1.35;
        const y = a.pos.y + 0.90;
        _whiskerA.set(a.pos.x, y, a.pos.z);

        // Right whisker
        const rx = fx * cosA - fz * sinA;
        const rz = fx * sinA + fz * cosA;
        _whiskerB.set(a.pos.x + rx * reach, y, a.pos.z + rz * reach);
        const rightBlocked = !hasLineOfSight(_whiskerA, _whiskerB, map.colliders, []);

        // Left whisker
        const lx = fx * cosA + fz * sinA;
        const lz = -fx * sinA + fz * cosA;
        _whiskerB.set(a.pos.x + lx * reach, y, a.pos.z + lz * reach);
        const leftBlocked = !hasLineOfSight(_whiskerA, _whiskerB, map.colliders, []);

        if (rightBlocked && !leftBlocked) {
          // Glide smoothly left away from right wall
          targetAvoidX = fz * 0.46;
          targetAvoidZ = -fx * 0.46;
        } else if (leftBlocked && !rightBlocked) {
          // Glide smoothly right away from left wall
          targetAvoidX = -fz * 0.46;
          targetAvoidZ = fx * 0.46;
        } else {
          targetAvoidX = 0;
          targetAvoidZ = 0;
        }
      } else {
        targetAvoidX = 0;
        targetAvoidZ = 0;
      }
      this._wallAvoidTargetX = targetAvoidX;
      this._wallAvoidTargetZ = targetAvoidZ;
    }

    const alpha = 1 - Math.exp(-10 * dt);
    this._wallAvoidX += ((this._wallAvoidTargetX || 0) - this._wallAvoidX) * alpha;
    this._wallAvoidZ += ((this._wallAvoidTargetZ || 0) - this._wallAvoidZ) * alpha;
  }

  _computeNavigationLookYaw(wp, nextWp, distToWp, moveYaw, map, bombPlanted, game) {
    const a = this.actor;
    const now = game.elapsedTime || 0;

    // 1. Heard nearby enemy footsteps/shots: track sound source smoothly!
    if (this.heardTimer > 0 && this.heardPos && a.pos.distanceTo(this.heardPos) < 18) {
      return Math.atan2(-(this.heardPos.x - a.pos.x), -(this.heardPos.z - a.pos.z));
    }

    // 2. Recently lost visual contact while pushing: keep crosshair pre-aimed on lastSeenPos!
    if (this.lastSeenPos && this.loseTimer < 4.5 && a.pos.distanceTo(this.lastSeenPos) < 24) {
      return Math.atan2(-(this.lastSeenPos.x - a.pos.x), -(this.lastSeenPos.z - a.pos.z));
    }

    // 3. Tactical corner pre-aiming: as bot approaches a corner/doorway (<5.5m), pre-aim the upcoming lane or threat angle!
    const subtleScan = Math.sin(now * 1.12 + this.botIndex * 1.73) * 0.075;
    if (wp && distToWp < 5.5) {
      if (nextWp) {
        const nx = nextWp.x - a.pos.x;
        const nz = nextWp.z - a.pos.z;
        if (nx * nx + nz * nz > 1.0) {
          return wrapAngle(Math.atan2(-nx, -nz) + subtleScan * 0.65);
        }
      } else {
        // Approaching final anchor waypoint: pre-aim its curated doorway/choke watch angle before arrival!
        const table = map.mode === GAME_MODES.ELIMINATION ? ICEWORLD_WATCH_ANGLES : DUST2_WATCH_ANGLES;
        const entry = table[wp.name];
        const candidates = entry ? (a.team === TEAMS.T ? entry.T : entry.CT) : null;
        if (candidates && candidates.length > 0) {
          const watchWp = findWaypointByName(map.waypoints, candidates[0]);
          if (watchWp) {
            const wx = watchWp.x - a.pos.x;
            const wz = watchWp.z - a.pos.z;
            if (wx * wx + wz * wz > 1.0) {
              return wrapAngle(Math.atan2(-wx, -wz) + subtleScan * 0.6);
            }
          }
        }
      }
    }

    // 4. Default patrol look: smooth travel tangent with subtle organic head-check sweep
    return wrapAngle(moveYaw + subtleScan);
  }

  _updateNavigationAndMove(dt, game, map, bombPlanted, isDesignatedDefuser, smokes) {
    const a = this.actor;
    const now = game.elapsedTime || 0;
    const diff = DIFFICULTY[game.difficulty] || DIFFICULTY.NORMAL;
    let wishX = 0, wishZ = 0;
    let crouch = false;
    let walk = false;
    let jump = false;

    // 0. Ambush / Flank-Fire Reaction (shot while enemy outside FOV): organic rapid turn + evasive cover sidestep!
    if (this.ambushTimer > 0) {
      const rightX = Math.cos(this.ambushYaw);
      const rightZ = -Math.sin(this.ambushYaw);
      wishX = rightX * this.ambushStrafeDir * 0.85;
      wishZ = rightZ * this.ambushStrafeDir * 0.85;
      crouch = this.ambushTimer > 1.15 && Math.hypot(a.vel.x, a.vel.z) < 2.5;
      const omegaAmbush = 12.0 + diff.moveSkill * 4.5;
      const maxRateAmbush = 9.5 + diff.moveSkill * 3.8;
      this._stepAimSpring(dt, this.ambushYaw, 0, omegaAmbush, 10.0, maxRateAmbush, 6.0);
      this._smoothNavWishX = wishX;
      this._smoothNavWishZ = wishZ;
      _navOut.wishX = wishX; _navOut.wishZ = wishZ; _navOut.crouch = crouch; _navOut.walk = false; _navOut.jump = false;
      return _navOut;
    }

    // In fy_iceworld: rapid pickup steering if lacking primary rifle and a floor weapon is nearby!
    if (map.mode === GAME_MODES.ELIMINATION && !a.inventory.primary) {
      const nearGun = this._findBestFloorPrimary(a.pos, game.world.droppedWeapons || [], 14);
      if (nearGun) {
        const dx = nearGun.pos.x - a.pos.x;
        const dz = nearGun.pos.z - a.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.5) {
          wishX = dx / dist;
          wishZ = dz / dist;
          this._stepAimSpring(dt, Math.atan2(-wishX, -wishZ), 0, 9.5, 8.5, 7.5, 5.0);
          this.holdingAngle = false;
          _navOut.wishX = wishX; _navOut.wishZ = wishZ; _navOut.crouch = false; _navOut.walk = false; _navOut.jump = false;
          return _navOut;
        }
      }
    }

    this._updateNavigation(dt, game, map, bombPlanted, isDesignatedDefuser);

    const siteGoal = (a.team === TEAMS.T && a.inventory.hasC4 && !bombPlanted && map.bombSites && map.bombSites.length > 0)
      ? findBombSiteById(map.bombSites, this.targetSite)
      : null;

    // Advance reached/passed waypoints seamlessly on the SAME frame (eliminates 1-frame dead-stop pauses!)
    let safetyAdvance = 0;
    while (this.path.length > 0 && this.pathIdx < this.path.length && safetyAdvance < 2) {
      safetyAdvance++;
      const curWp = map.waypoints[this.path[this.pathIdx]];
      if (!curWp) {
        this.pathIdx++;
        continue;
      }
      const dCur = Math.hypot(curWp.x - a.pos.x, curWp.z - a.pos.z);
      const dyCur = Math.abs(curWp.y - a.pos.y);
      const nextWp = (this.pathIdx + 1 < this.path.length) ? map.waypoints[this.path[this.pathIdx + 1]] : null;

      let reached = dyCur < 1.7 && dCur < (nextWp ? 1.45 : 1.75);
      // Early smooth handoff to nextWp if bot is close (<2.5m), passed corner plane, and has clean shoulder LOS
      if (!reached && nextWp && dyCur < 1.7 && dCur < 2.55) {
        const segX = nextWp.x - curWp.x, segZ = nextWp.z - curWp.z;
        const relX = a.pos.x - curWp.x, relZ = a.pos.z - curWp.z;
        if (segX * relX + segZ * relZ > 0 && this._checkCornerLookAheadClear(nextWp, map)) {
          reached = true;
        }
      }

      if (reached) {
        this.pathIdx++;
        this._lookAheadPathIdx = -1;
        if (this.pathIdx >= this.path.length) {
          this._onReachGoalWaypoint(curWp, map, bombPlanted, game);
          break;
        }
      } else {
        break;
      }
    }

    const hasPathStep = this.path.length > 0 && this.pathIdx < this.path.length;

    if (hasPathStep) {
      this.holdingAngle = false;
      const wp = map.waypoints[this.path[this.pathIdx]];
      const nextWp = (this.pathIdx + 1 < this.path.length) ? map.waypoints[this.path[this.pathIdx + 1]] : null;
      const dx = wp.x - a.pos.x;
      const dz = wp.z - a.pos.z;
      const dist = Math.max(0.001, Math.hypot(dx, dz));

      let rawWishX = dx / dist;
      let rawWishZ = dz / dist;

      // Smooth Look-Ahead Corner Rounding: blend smoothly toward nextWp inside 3.0m when shoulder LOS is clear!
      if (nextWp && dist < 3.0) {
        if (this._lookAheadPathIdx !== this.pathIdx || this._lookAheadTimer <= 0) {
          this._lookAheadPathIdx = this.pathIdx;
          this._lookAheadTimer = 0.10;
          this._lookAheadClear = this._checkCornerLookAheadClear(nextWp, map);
        }
        if (this._lookAheadClear) {
          const ndx = nextWp.x - a.pos.x;
          const ndz = nextWp.z - a.pos.z;
          const nDist = Math.max(0.001, Math.hypot(ndx, ndz));
          const u = Math.max(0, Math.min(1, (3.0 - dist) / 1.95));
          const blend = u * u * (3 - 2 * u) * 0.78; // C1 Hermite curve!
          rawWishX = rawWishX * (1 - blend) + (ndx / nDist) * blend;
          rawWishZ = rawWishZ * (1 - blend) + (ndz / nDist) * blend;
          const rLen = Math.hypot(rawWishX, rawWishZ);
          if (rLen > 0.001) { rawWishX /= rLen; rawWishZ /= rLen; }
        }
      }

      // Throttled front wall-avoidance whiskers so bots glide cleanly around door frames, boxes & pillars!
      if (this.unstuckTimer <= 0) {
        this._updateWallWhiskers(dt, rawWishX, rawWishZ, map);
        rawWishX += this._wallAvoidX;
        rawWishZ += this._wallAvoidZ;
      }

      // Low-pass filter navigation steering so corner trajectories curve fluidly without velocity kinks
      const navAlpha = 1 - Math.exp(-14 * dt);
      this._smoothNavWishX += (rawWishX - this._smoothNavWishX) * navAlpha;
      this._smoothNavWishZ += (rawWishZ - this._smoothNavWishZ) * navAlpha;
      wishX = this._smoothNavWishX;
      wishZ = this._smoothNavWishZ;

      const moveYaw = Math.atan2(-wishX, -wishZ);
      const lookYaw = this._computeNavigationLookYaw(wp, nextWp, dist, moveYaw, map, bombPlanted, game);

      if (this.heardTimer > 0 && this.heardPos && a.pos.distanceTo(this.heardPos) < 18) {
        if (this.walkTimer <= 0 && (this.role === 'lurk' || (bombPlanted && a.team === TEAMS.CT && !isDesignatedDefuser))) {
          this.wantWalk = true;
          this.walkTimer = 1.4 + Math.random() * 1.2;
        }
      } else if (this.walkTimer <= 0) {
        this.wantWalk = false;
      }
      walk = this.wantWalk;

      // Critically-damped smooth pre-aim & travel look (head height pitch = 0, zero snapping!)
      this._stepAimSpring(dt, lookYaw, 0, 8.2, 8.0, 6.4, 4.5);
    } else if (siteGoal && !isPointInZone(a.pos, siteGoal)) {
      // Ensure C4 planter always walks cleanly INTO the bomb site zone (or A* routes up ramp if on another elevation!)
      this.holdingAngle = false;
      if (Math.abs((siteGoal.center.y || 0) - a.pos.y) > 1.1) {
        this.repathTimer = 0;
      } else {
        const dx = siteGoal.center.x - a.pos.x;
        const dz = siteGoal.center.z - a.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.6) {
          wishX = dx / dist;
          wishZ = dz / dist;
          this._stepAimSpring(dt, Math.atan2(-wishX, -wishZ), 0, 8.5, 8.0, 6.5, 4.5);
        }
      }
    } else if (bombPlanted && a.team === TEAMS.CT && isDesignatedDefuser && game.world.plantedC4) {
      // Designated CT defuser moves straight onto the planted C4 (repathing via ramps if C4 sits on another elevation!)
      this.holdingAngle = false;
      const c4 = game.world.plantedC4.pos;
      const dx = c4.x - a.pos.x;
      const dz = c4.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (Math.abs(c4.y - a.pos.y) > 1.1) {
        this.repathTimer = 0;
      } else if (dist > 1.25) {
        wishX = dx / dist;
        wishZ = dz / dist;
        this._stepAimSpring(dt, Math.atan2(-wishX, -wishZ), 0, 9.0, 8.0, 7.0, 4.5);
      }
    } else {
      // Arrived at tactical anchor / post-plant crossfire / cover angle / pillar corner -> HOLD ANGLE smoothly!
      this.holdingAngle = true;
      this._smoothNavWishX *= Math.exp(-12 * dt);
      this._smoothNavWishZ *= Math.exp(-12 * dt);
      let targetYaw = this.holdLookYaw;

      if (this.heardTimer > 0 && this.heardPos && a.pos.distanceTo(this.heardPos) < 22) {
        targetYaw = Math.atan2(-(this.heardPos.x - a.pos.x), -(this.heardPos.z - a.pos.z));
      } else if (this.lastSeenPos && this.loseTimer < 5.0) {
        targetYaw = Math.atan2(-(this.lastSeenPos.x - a.pos.x), -(this.lastSeenPos.z - a.pos.z));
      } else {
        if (this.holdCycleTimer <= 0) {
          this.holdLookYaw = this._pickHoldWatchYaw(map, bombPlanted, game);
          this.holdCycleTimer = 2.6 + Math.random() * 2.2;
        }
        // Subtle lifelike scan breathing while holding angle (never looks frozen like a statue!)
        targetYaw = wrapAngle(this.holdLookYaw + Math.sin(now * 0.92 + this.botIndex * 2.1) * 0.055);
      }

      this._stepAimSpring(dt, targetYaw, 0, 6.4, 7.5, 5.2, 4.0);

      // Subtle defensive crouch-hold on site anchors when holding an angle
      if (this.crouchTimer <= 0) {
        this.wantCrouch = map.mode === GAME_MODES.BOMB && Math.random() < 0.35;
        this.crouchTimer = 1.8 + Math.random() * 1.6;
      }
      crouch = this.wantCrouch;
    }

    // Time-Window Anti-Stuck Recovery (samples displacement every 0.45s -> ZERO false jumps when holding angles!)
    if (this.unstuckTimer > 0) {
      const ox = wishX, oz = wishZ;
      wishX = ox * 0.35 - oz * this.unstuckSide;
      wishZ = oz * 0.35 + ox * this.unstuckSide;
    } else if (Math.hypot(wishX, wishZ) > 0.1) {
      this.stuckSampleTimer += dt;
      if (this.stuckSampleTimer >= 0.45) {
        const moved = Math.hypot(a.pos.x - this.lastPos.x, a.pos.z - this.lastPos.z);
        this.lastPos.copy(a.pos);
        this.stuckSampleTimer = 0;
        if (moved < 0.32) {
          this.stuckTimer++;
          if (this.stuckTimer >= 2) {
            this.unstuckSide = Math.random() < 0.5 ? 1 : -1;
            this.unstuckTimer = 0.45;
            jump = true;
            this.stuckTimer = 0;
            this.repathTimer = 0;
            this._wallAvoidX = 0;
            this._wallAvoidZ = 0;
            this._wallAvoidTargetX = 0;
            this._wallAvoidTargetZ = 0;
            this._lookAheadPathIdx = -1;
            this._lookAheadClear = false;
          }
        } else {
          this.stuckTimer = 0;
        }
      }
    } else {
      this.stuckTimer = 0;
      this.stuckSampleTimer = 0;
      this.lastPos.copy(a.pos);
    }

    _navOut.wishX = wishX;
    _navOut.wishZ = wishZ;
    _navOut.crouch = crouch;
    _navOut.walk = walk;
    _navOut.jump = jump;
    return _navOut;
  }

  _onReachGoalWaypoint(wp, map, bombPlanted, game) {
    this.holdWpName = wp ? wp.name : null;
    this.holdingAngle = true;
    this.holdLookYaw = this._pickHoldWatchYaw(map, bombPlanted, game);
    this.holdCycleTimer = 2.2 + Math.random() * 1.8;

    if (map.mode === GAME_MODES.ELIMINATION) {
      // Crisp brief pillar angle-hold in fy_iceworld, then keep flanking/hunting!
      this.iceFlankStage = 1;
      const isAngleRole = this.role === 'angle_west' || this.role === 'angle_east';
      this.holdAngleTimer = isAngleRole ? (1.6 + Math.random() * 1.4) : (0.55 + Math.random() * 0.65);
    } else if (bombPlanted) {
      // Post-plant T crossfire or CT cover hold
      this.holdAngleTimer = 3.2 + Math.random() * 2.4;
    } else {
      // Pre-plant CT anchor or T hold
      this.holdAngleTimer = this.actor.team === TEAMS.CT ? (3.5 + Math.random() * 3.0) : (1.2 + Math.random() * 1.2);
    }
  }

  _pickHoldWatchYaw(map, bombPlanted, game) {
    const a = this.actor;
    const table = map.mode === GAME_MODES.ELIMINATION ? ICEWORLD_WATCH_ANGLES : DUST2_WATCH_ANGLES;
    const wpName = this.holdWpName || (findClosestWaypoint(a.pos, map.waypoints)?.name);
    const entry = wpName ? table[wpName] : null;
    const candidates = entry ? (a.team === TEAMS.T ? entry.T : entry.CT) : null;

    if (bombPlanted && game.world.plantedC4 && a.team === TEAMS.T && Math.random() < 0.45) {
      const c4 = game.world.plantedC4.pos;
      if (a.pos.distanceTo(c4) > 2.0) {
        return Math.atan2(-(c4.x - a.pos.x), -(c4.z - a.pos.z));
      }
    }

    if (candidates && candidates.length > 0) {
      const pickName = candidates[Math.floor(Math.random() * candidates.length)];
      const targetWp = findWaypointByName(map.waypoints, pickName);
      if (targetWp) {
        return Math.atan2(-(targetWp.x - a.pos.x), -(targetWp.z - a.pos.z));
      }
    }

    // Fallback: face toward center of arena or opposite side
    return Math.atan2(a.pos.x, a.pos.z);
  }

  _findBestFloorPrimary(pos, droppedWeapons, maxRange) {
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < droppedWeapons.length; i++) {
      const dw = droppedWeapons[i];
      if (dw.pickupCooldown > 0) continue;
      const def = WEAPONS[dw.weaponId];
      if (!def || def.slot !== 1) continue;
      if ((dw.clip || 0) + (dw.reserve || 0) <= 0) continue;
      const d = pos.distanceTo(dw.pos);
      if (d > maxRange) continue;
      // Prefer AK47 / M4A1 / AWP over shotguns/SMGs
      const bonus = (dw.weaponId === 'ak47' || dw.weaponId === 'm4a1') ? -3.0 : (dw.weaponId === 'awp' ? -2.0 : 0);
      if (d + bonus < bestScore) {
        bestScore = d + bonus;
        best = dw;
      }
    }
    return best;
  }

  _updateNavigation(dt, game, map, bombPlanted, isDesignatedDefuser) {
    if (!map || !map.waypoints || map.waypoints.length === 0) return;
    // Keep holding current defensive/post-plant angle until timer expires or threat forces movement
    if (this.holdingAngle && this.holdAngleTimer > 0) {
      // Immediately break hold if CT designated defuser or T hears close defuse/C4 urgent
      const urgentDefuse = bombPlanted && this.actor.team === TEAMS.CT && isDesignatedDefuser;
      const urgentTCheck = bombPlanted && this.actor.team === TEAMS.T &&
        game.round.bombTimer < 13 && this.heardTimer > 0 && game.world.plantedC4 &&
        this.actor.pos.distanceTo(game.world.plantedC4.pos) > 7.5;
      if (!urgentDefuse && !urgentTCheck) {
        return;
      }
      this.holdingAngle = false;
    }

    if (this.path.length > 0 && this.pathIdx < this.path.length && this.repathTimer > 0) {
      return;
    }
    this.repathTimer = bombPlanted ? (1.2 + Math.random() * 0.8) : (1.6 + Math.random() * 1.1);

    const a = this.actor;
    const startWp = findClosestWaypoint(a.pos, map.waypoints);
    if (!startWp) return;

    let goalWp = null;
    let fastRoute = false; // Disable random A* route jitter on urgent CT retakes & C4 recovery!

    if (map.mode === GAME_MODES.ELIMINATION) {
      // fy_iceworld: Fast 4-pillar lane flanking, corner angle-holds, & aggressive hunt!
      goalWp = this._pickIceworldGoal(game, map);
    } else if (bombPlanted && game.world.plantedC4) {
      const plantedSite = game.round.bombSiteId || game.world.plantedC4.siteId || this.targetSite;
      const c4Pos = game.world.plantedC4.pos;

      if (a.team === TEAMS.CT) {
        fastRoute = true; // CTs rotate immediately via fastest direct path!
        const distToC4 = a.pos.distanceTo(c4Pos);
        if (isDesignatedDefuser || distToC4 > 15) {
          goalWp = findClosestWaypoint(c4Pos, map.waypoints);
        } else {
          // Covering CT teammates spread across site retake overwatch angles instead of piling on C4!
          const coverNames = DUST2_SITE_RETAKE_COVER[plantedSite] || DUST2_SITE_RETAKE_COVER.A;
          const pickName = coverNames[this.botIndex % coverNames.length];
          goalWp = findWaypointByName(map.waypoints, pickName) || findClosestWaypoint(c4Pos, map.waypoints);
        }
      } else {
        // Post-plant Terrorists spread cleanly across site crossfire spots!
        const urgentDeny = game.round.bombTimer < 14 && this.heardTimer > 0;
        if (urgentDeny) {
          fastRoute = true;
          goalWp = findClosestWaypoint(c4Pos, map.waypoints);
        } else {
          const postNames = DUST2_SITE_POSTPLANT[plantedSite] || DUST2_SITE_POSTPLANT.A;
          const pickName = postNames[this.botIndex % postNames.length];
          goalWp = findWaypointByName(map.waypoints, pickName) || findClosestWaypoint(c4Pos, map.waypoints);
        }
      }
    } else if (a.team === TEAMS.T) {
      // Pre-plant Terrorists: C4 recovery, coordinated site execute with escorts, Mid lurk!
      const droppedC4 = findDroppedC4(game.world.droppedWeapons);
      if (droppedC4 && !a.inventory.hasC4) {
        // Closest 2 T bots sprint directly to recover dropped C4
        const myDist = a.pos.distanceTo(droppedC4.pos);
        let closerMates = 0;
        for (let i = 0; i < game.actors.length; i++) {
          const m = game.actors[i];
          if (m !== a && m.alive && m.team === TEAMS.T && m.pos.distanceTo(droppedC4.pos) < myDist) {
            closerMates++;
          }
        }
        if (closerMates < 2) {
          fastRoute = true;
          goalWp = findClosestWaypoint(droppedC4.pos, map.waypoints);
        }
      }

      if (!goalWp) {
        // Dynamically follow human player C4 carrier's site commit if player is pushing A or B!
        if (game.player && game.player.alive && game.player.team === TEAMS.T && game.player.inventory.hasC4) {
          if (game.player.pos.x > 15 && game.player.pos.z < 24) this.targetSite = 'A';
          else if (game.player.pos.x < -18 && game.player.pos.z < 24) this.targetSite = 'B';
        }
        const execNames = DUST2_T_EXECUTE_WPS[this.targetSite] || DUST2_T_EXECUTE_WPS.A;
        if (a.inventory.hasC4) {
          // Planter pushes cleanly into target bomb site
          goalWp = findSiteWaypoint(map.waypoints, this.targetSite, this.botIndex) || findWaypointByName(map.waypoints, execNames[0]);
        } else if (this.role === 'lurk' && game.round.timer > 42) {
          const lurkPool = this.targetSite === 'A' ? DUST2_LURK_POOLS.A : DUST2_LURK_POOLS.B;
          const pick = lurkPool[Math.floor(Math.random() * lurkPool.length)];
          goalWp = findWaypointByName(map.waypoints, pick) || findWaypointByName(map.waypoints, execNames[0]);
        } else {
          // Escorts split smoothly around target site waypoints to clear angles ahead of planter!
          const pickName = execNames[this.botIndex % execNames.length];
          goalWp = findWaypointByName(map.waypoints, pickName) || findSiteWaypoint(map.waypoints, this.targetSite, 0);
        }
      }
    } else {
      // Pre-plant CT Defense: spread site anchors, Mid control, & smart early info rotations!
      const spottedSite = this._detectSpottedEnemyExecuteSite(game, map);
      const wantSite = this.role === 'anchor_a' ? 'A' : (this.role === 'anchor_b' ? 'B' : null);

      if (spottedSite && (this.role === 'mid' || (wantSite !== spottedSite && (this.botIndex % 2 === 0)))) {
        // Mid player + 1 anchor from the opposite site rotate promptly on confirmed C4 / multi-T contact!
        fastRoute = true;
        const rotNames = DUST2_CT_ANCHOR_WPS[spottedSite] || DUST2_CT_ANCHOR_WPS.A;
        goalWp = findWaypointByName(map.waypoints, rotNames[this.botIndex % rotNames.length]);
      } else if (this.heardTimer > 0 && this.heardPos && a.pos.distanceTo(this.heardPos) < 20 && Math.random() < 0.45) {
        goalWp = findClosestWaypoint(this.heardPos, map.waypoints);
      } else if (wantSite) {
        const anchorNames = DUST2_CT_ANCHOR_WPS[wantSite] || DUST2_CT_ANCHOR_WPS.A;
        const pickName = anchorNames[this.botIndex % anchorNames.length];
        goalWp = findWaypointByName(map.waypoints, pickName) || findSiteWaypoint(map.waypoints, wantSite, 0);
      } else {
        const pick = DUST2_CT_MID_POOL[this.botIndex % DUST2_CT_MID_POOL.length];
        goalWp = findWaypointByName(map.waypoints, pick) || map.waypoints[0];
      }
    }

    if (!goalWp) return;
    if (goalWp.id === startWp.id) {
      this.path = [];
      this.pathIdx = 0;
      this._onReachGoalWaypoint(goalWp, map, bombPlanted, game);
      return;
    }

    this.path = findPathAStar(startWp.id, goalWp.id, map.waypoints, fastRoute);
    this.pathIdx = 0;
    this._lookAheadPathIdx = -1;
    this._lookAheadClear = false;
    // Skip startWp if bot has already moved past startWp toward path[1] (eliminates yo-yo turnback!)
    if (this.path.length >= 2) {
      const p0 = map.waypoints[this.path[0]];
      const p1 = map.waypoints[this.path[1]];
      const segX = p1.x - p0.x, segZ = p1.z - p0.z;
      const toBotX = a.pos.x - p0.x, toBotZ = a.pos.z - p0.z;
      if (segX * toBotX + segZ * toBotZ > 0) {
        this.pathIdx = 1;
      }
    }
  }

  _pickIceworldGoal(game, map) {
    const a = this.actor;
    const isT = a.team === TEAMS.T;

    // Opening flank & pillar angle-hold stage before transitioning to aggressive hunt
    if (this.iceFlankStage === 0 && this.flankTimer > 0) {
      let targetName = null;
      if (this.role === 'flank_west') targetName = isT ? 'nw' : 'mid_w';
      else if (this.role === 'flank_east') targetName = isT ? 'ne' : 'mid_e';
      else if (this.role === 'mid_push') targetName = isT ? 'mid_n' : 'mid_s';
      else if (this.role === 'angle_west') targetName = Math.random() < 0.55 ? 'c_wl' : 'c_w';
      else if (this.role === 'angle_east') targetName = Math.random() < 0.55 ? 'c_er' : 'c_e';
      const wp = targetName ? findWaypointByName(map.waypoints, targetName) : null;
      if (wp) return wp;
    }

    // Active hunt/flank around the 4 pillars toward nearest living enemy (with flank offset!)
    let nearest = null, bestD = Infinity;
    for (let i = 0; i < game.actors.length; i++) {
      const other = game.actors[i];
      if (!other.alive || other.team === a.team) continue;
      const d = a.pos.distanceTo(other.pos);
      if (d < bestD) { bestD = d; nearest = other; }
    }
    if (nearest) {
      // Flankers occasionally wrap around outer side pillar lanes instead of walking straight into enemy crosshair
      if ((this.role === 'flank_west' || this.role === 'flank_east') && bestD > 14 && Math.random() < 0.45) {
        const flankWps = ICEWORLD_FLANK_POOLS[this.role];
        const pick = flankWps[Math.floor(Math.random() * flankWps.length)];
        const fWp = findWaypointByName(map.waypoints, pick);
        if (fWp) return fWp;
      }
      return findClosestWaypoint(nearest.pos, map.waypoints);
    }
    return map.waypoints[Math.floor(Math.random() * map.waypoints.length)];
  }

  _detectSpottedEnemyExecuteSite(game, map) {
    if (!map.bombSites || map.bombSites.length === 0) return null;
    let countA = 0, countB = 0;
    for (let i = 0; i < game.actors.length; i++) {
      const o = game.actors[i];
      if (!o.alive || o.team !== TEAMS.T || o.spottedTimer <= 0) continue;
      const inA = o.pos.x > 14 && o.pos.z < 12;
      const inB = o.pos.x < -16 && o.pos.z < 4;
      if (o.inventory.hasC4) {
        if (inA) return 'A';
        if (inB) return 'B';
      }
      if (inA) countA++;
      if (inB) countB++;
    }
    if (countA >= 2 && countA > countB) return 'A';
    if (countB >= 2 && countB > countA) return 'B';
    return null;
  }
}

function getCalloutZone(pos, map) {
  if (!pos || !map) return '前方区域';
  if (map.mode === GAME_MODES.ELIMINATION || map.name === 'fy_iceworld') {
    if (pos.x < -11) return '左路冰柱';
    if (pos.x > 11) return '右路冰柱';
    if (pos.z < -10) return 'CT 侧冰区';
    if (pos.z > 10) return 'T 侧冰区';
    return '雪地中路';
  }
  // de_dust2 authentic tactical callout zones
  if (pos.x >= 18 && pos.z <= -18) return 'A 包点';
  if (pos.x >= 24 && pos.z > -18 && pos.z <= 22) return 'A 大';
  if (pos.x >= 12 && pos.x < 24 && pos.z > -18 && pos.z <= 8) return 'A 小道';
  if (pos.x <= -20 && pos.z <= -12) return 'B 包点';
  if (pos.x <= -22 && pos.z > -12 && pos.z <= 22) return 'B 洞';
  if (pos.x > -24 && pos.x <= -10 && pos.z >= -4 && pos.z <= 10) return 'B 下水';
  if (pos.x >= -12 && pos.x <= 12 && pos.z >= -16 && pos.z <= 22) return '中路';
  if (pos.x >= -16 && pos.x <= 18 && pos.z < -16) return 'CT 中门';
  if (pos.z > 24) return 'T 家方向';
  return '前方区域';
}

function isPointInSmoke(pos, smokes, radiusOverride = 0) {
  for (let i = 0; i < smokes.length; i++) {
    const sm = smokes[i];
    if (!sm.active) continue;
    const r = radiusOverride > 0 ? radiusOverride : (sm.radius || 4.4);
    const dx = pos.x - sm.pos.x;
    const dz = pos.z - sm.pos.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

function isPointInDust2Tunnel(pos) {
  return (pos.x <= -22 && pos.z >= -12 && pos.z <= 21) ||
         (pos.x >= -24 && pos.x <= -10 && pos.z >= -2 && pos.z <= 9);
}

function findWaypointByName(waypoints, name) {
  if (!waypoints || !name) return null;
  for (let i = 0; i < waypoints.length; i++) {
    if (waypoints[i].name === name) return waypoints[i];
  }
  return null;
}

function findSiteWaypoint(waypoints, site, slotIdx = 0) {
  if (!waypoints || !site) return null;
  let count = 0;
  for (let i = 0; i < waypoints.length; i++) {
    if (waypoints[i].site === site) count++;
  }
  if (count === 0) return null;
  const target = ((slotIdx % count) + count) % count;
  let seen = 0;
  for (let i = 0; i < waypoints.length; i++) {
    if (waypoints[i].site === site) {
      if (seen === target) return waypoints[i];
      seen++;
    }
  }
  return null;
}

function findBombSiteAtPos(bombSites, pos) {
  if (!bombSites || !pos) return null;
  for (let i = 0; i < bombSites.length; i++) {
    if (isPointInZone(pos, bombSites[i])) return bombSites[i];
  }
  return null;
}

function findBombSiteById(bombSites, id) {
  if (!bombSites || !id) return null;
  for (let i = 0; i < bombSites.length; i++) {
    if (bombSites[i].id === id) return bombSites[i];
  }
  return null;
}

function findDroppedC4(droppedWeapons) {
  if (!droppedWeapons) return null;
  for (let i = 0; i < droppedWeapons.length; i++) {
    if (droppedWeapons[i].weaponId === 'c4') return droppedWeapons[i];
  }
  return null;
}

function isAnotherActorDefusing(actors, self) {
  if (!actors) return false;
  for (let i = 0; i < actors.length; i++) {
    const o = actors[i];
    if (o !== self && o.alive && o.defusing) return true;
  }
  return false;
}

function findClosestWaypoint(pos, waypoints) {
  if (!waypoints || waypoints.length === 0) return null;
  let best = null, bestD = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const w = waypoints[i];
    const d = Math.hypot(w.x - pos.x, w.z - pos.z) + Math.abs(w.y - pos.y) * 1.5;
    if (d < bestD) { bestD = d; best = w; }
  }
  return best;
}

function findPathAStar(startId, goalId, waypoints, fastRoute = false) {
  const open = new Set([startId]);
  const cameFrom = new Map();
  const gScore = new Map([[startId, 0]]);
  const fScore = new Map([[startId, wpDist(waypoints[startId], waypoints[goalId])]]);

  while (open.size > 0) {
    let current = null, lowestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < lowestF) { lowestF = f; current = id; }
    }
    if (current === goalId) {
      const res = [current];
      while (cameFrom.has(current)) {
        current = cameFrom.get(current);
        res.unshift(current);
      }
      return res;
    }
    open.delete(current);
    const curWp = waypoints[current];
    if (!curWp) continue;

    for (let i = 0; i < curWp.neighbors.length; i++) {
      const nId = curWp.neighbors[i];
      const nWp = waypoints[nId];
      if (!nWp) continue;
      // Zero jitter for fast CT retakes & C4 recovery; slight natural split jitter otherwise!
      const jitter = fastRoute ? 1.0 : (1.0 + Math.random() * 0.20);
      const tentative = (gScore.get(current) ?? Infinity) + wpDist(curWp, nWp) * jitter;
      if (tentative < (gScore.get(nId) ?? Infinity)) {
        cameFrom.set(nId, current);
        gScore.set(nId, tentative);
        fScore.set(nId, tentative + wpDist(nWp, waypoints[goalId]));
        open.add(nId);
      }
    }
  }
  return [goalId];
}

function wpDist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y);
}

function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function angleDiff(a, b) {
  return wrapAngle(b - a);
}

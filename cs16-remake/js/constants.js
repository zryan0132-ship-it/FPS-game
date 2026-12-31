// Counter-Strike 1.6 Authentic Constants (Calibrated to ReGameDLL_CS & Half-Life SDK)

export const TEAMS = {
  NONE: 'NONE',
  T: 'T',
  CT: 'CT',
  SPEC: 'SPEC'
};

export const GAME_MODES = {
  BOMB: 'BOMB',       // de_dust2
  ELIMINATION: 'ELIM' // fy_iceworld
};

export const DIFFICULTY = {
  EASY:   { name: '简单 (Easy)',   reaction: 0.72, aimSpread: 0.085, burstLen: 3, moveSkill: 0.45, hearRange: 14 },
  NORMAL: { name: '普通 (Normal)', reaction: 0.46, aimSpread: 0.052, burstLen: 4, moveSkill: 0.70, hearRange: 20 },
  HARD:   { name: '困难 (Hard)',   reaction: 0.28, aimSpread: 0.028, burstLen: 5, moveSkill: 0.88, hearRange: 26 },
  EXPERT: { name: '专家 (Expert)', reaction: 0.16, aimSpread: 0.015, burstLen: 6, moveSkill: 1.00, hearRange: 34 }
};

// GoldSrc Unit-to-Meter calibration: 250 u/s = 6.40 m/s (1 unit = 0.0256 m)
export const GOLDSRC_UNIT = 6.4 / 250; // 0.0256

export const PLAYER_PHYSICS = {
  EYE_HEIGHT: 1.62,
  CROUCH_EYE_HEIGHT: 1.12,
  PLAYER_HEIGHT: 1.82,
  CROUCH_HEIGHT: 1.32,
  PLAYER_RADIUS: 0.38,
  GRAVITY: 20.48,          // sv_gravity 800 * 0.0256
  JUMP_SPEED: 6.95,        // ~271 u/s jump impulse
  BASE_SPEED: 6.40,        // 250 u/s
  WALK_MULT: 0.52,         // ~130 u/s (strictly below 140 u/s move-spread threshold!)
  CROUCH_MULT: 0.34,       // ~85 u/s authentic CS 1.6 duck speed
  // Official GoldSrc pm_shared.c cvars
  SV_ACCELERATE: 5.0,
  SV_FRICTION: 4.0,
  SV_STOPSPEED: 100 * GOLDSRC_UNIT, // 2.56 m/s
  SV_AIRACCELERATE: 10.0,
  CS2_AIR_ACCEL: 12.0,              // Crisp CS2 air-strafe responsiveness
  AIR_WISH_CAP: 30 * GOLDSRC_UNIT,  // 0.768 m/s classic GoldSrc air-strafe cap
  MOVE_SPREAD_THRESH: 140 * GOLDSRC_UNIT, // 3.584 m/s (140 u/s ReGameDLL threshold!)
  COUNTER_STRAFE_DOT: -0.25,        // Opposing wishDir dot threshold for crisp counter-strafe brake
  COUNTER_STRAFE_BRAKE: 2.6,        // Extra opposing deceleration (halts < 140 u/s in ~95-110ms)
  CROUCH_BLEND_RATE: 15.0,          // Silky crouch acceleration/deceleration transition
  QUICKSCOPE_SETTLE_TIME: 0.09,     // Crisp CS2 sniper quickscope accuracy convergence (seconds)
  STEP_HEIGHT: 0.46        // 18 units
};

export const ECONOMY = {
  START_MONEY: 800,
  MAX_MONEY: 16000,
  WIN_ELIM: 3250,
  WIN_BOMB: 3500,
  WIN_DEFUSE: 3500,
  WIN_TIME: 3250,
  LOSS_BASE: 1400,
  LOSS_STEP: 500,
  LOSS_MAX: 3400,
  PLANT_BONUS_TEAM: 800,
  PLANT_BONUS_PLAYER: 300,
  DEFUSE_BONUS_PLAYER: 300,
  KEVLAR_PRICE: 650,
  HELMET_PRICE: 1000,
  HELMET_UPGRADE: 350,
  DEFUSE_KIT_PRICE: 200
};

export const ROUND_TIMING = {
  FREEZE_TIME: 4.5,
  ROUND_TIME_DE: 115,
  ROUND_TIME_FY: 90,
  BOMB_TIME: 45,
  PLANT_TIME: 3.2,
  DEFUSE_TIME: 10.0,
  DEFUSE_KIT_TIME: 5.0,
  END_DELAY: 5.0
};

// ReGameDLL_CS exact weapon tables:
// kickBack: [up_base, lateral_base, up_mod, lateral_mod, up_max, lateral_max, dir_change]
export const WEAPONS = {
  knife: {
    id: 'knife', name: 'Knife', displayName: '匕首 (Knife)', slot: 3, type: 'melee',
    team: 'BOTH', price: 0, killReward: 1500,
    damage: 24, altDamage: 65, backstabDamage: 185, armorRatio: 0.85,
    fireRate: 0.42, altFireRate: 0.95, range: 2.35,
    clipSize: 0, maxReserve: 0, reloadTime: 0,
    maxSpeedUnits: 250, speedMult: 1.0,
    xhDistance: 4, xhDelta: 1,
    auto: true, drawTime: 0.35
  },
  glock18: {
    id: 'glock18', name: 'Glock-18', displayName: 'Glock-18', slot: 2, type: 'pistol',
    team: 'T', price: 400, killReward: 300,
    damage: 25, armorRatio: 0.47, headMult: 4.0,
    fireRate: 0.15, clipSize: 20, maxReserve: 120, reloadTime: 2.2,
    maxSpeedUnits: 250, speedMult: 1.0,
    baseAccuracy: 0.90, isPistolAcc: true, accDecayRate: 0.325, accMin: 0.60, accMax: 0.90,
    recoilResetTime: 0.24,
    spreadStand: 0.10, spreadCrouch: 0.075, spreadMove: 0.165, spreadAir: 1.0,
    kickBack: { stand: [0.95, 0.14, 0.11, 0.018, 2.8, 0.75, 7], duck: [0.68, 0.10, 0.08, 0.012, 2.1, 0.55, 8], move: [1.25, 0.32, 0.14, 0.028, 3.5, 1.15, 5], air: [1.75, 0.55, 0.2, 0.05, 4.4, 1.65, 4] },
    xhDistance: 8, xhDelta: 3,
    adsFov: 66, adsVmFov: 58, adsTime: 0.14, adsSpeedMult: 0.72, adsSpreadMult: 0.42, adsRecoilMult: 0.78, adsType: 'iron',
    auto: false, hasBurst: true, drawTime: 0.55,
    penetration: 1, sound: 'glock'
  },
  usp: {
    id: 'usp', name: 'USP .45', displayName: 'USP .45 战术手枪', slot: 2, type: 'pistol',
    team: 'CT', price: 500, killReward: 300,
    damage: 34, silencedDamage: 30, armorRatio: 0.50, headMult: 4.0,
    fireRate: 0.15, clipSize: 12, maxReserve: 100, reloadTime: 2.7,
    maxSpeedUnits: 250, speedMult: 1.0,
    baseAccuracy: 0.92, isPistolAcc: true, accDecayRate: 0.275, accMin: 0.60, accMax: 0.92,
    recoilResetTime: 0.25,
    spreadStand: 0.10, spreadCrouch: 0.08, spreadMove: 0.225, spreadAir: 1.2,
    kickBack: { stand: [1.05, 0.13, 0.12, 0.018, 3.1, 0.72, 7], duck: [0.78, 0.10, 0.09, 0.012, 2.4, 0.55, 8], move: [1.42, 0.34, 0.16, 0.028, 3.8, 1.2, 5], air: [1.9, 0.60, 0.24, 0.05, 4.8, 1.65, 4] },
    xhDistance: 6, xhDelta: 3,
    adsFov: 66, adsVmFov: 58, adsTime: 0.14, adsSpeedMult: 0.72, adsSpreadMult: 0.42, adsRecoilMult: 0.78, adsType: 'iron',
    auto: false, hasSilencer: true, drawTime: 0.55,
    penetration: 1, sound: 'usp'
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', displayName: '沙漠之鹰 (Deagle)', slot: 2, type: 'pistol',
    team: 'BOTH', price: 650, killReward: 300,
    damage: 54, armorRatio: 0.78, headMult: 4.0,
    fireRate: 0.225, clipSize: 7, maxReserve: 35, reloadTime: 2.2,
    maxSpeedUnits: 250, speedMult: 1.0,
    baseAccuracy: 0.90, isPistolAcc: true, accDecayRate: 0.35, accMin: 0.55, accMax: 0.90,
    recoilResetTime: 0.37,
    spreadStand: 0.13, spreadCrouch: 0.115, spreadMove: 0.25, spreadAir: 1.5,
    kickBack: { stand: [2.15, 0.18, 0.32, 0.04, 5.6, 1.35, 6], duck: [1.55, 0.14, 0.22, 0.025, 4.4, 1.0, 7], move: [2.85, 0.52, 0.42, 0.07, 6.8, 2.1, 4], air: [3.6, 0.85, 0.52, 0.11, 8.2, 2.8, 3] },
    xhDistance: 8, xhDelta: 5,
    adsFov: 66, adsVmFov: 58, adsTime: 0.14, adsSpeedMult: 0.72, adsSpreadMult: 0.42, adsRecoilMult: 0.78, adsType: 'iron',
    auto: false, drawTime: 0.65,
    penetration: 2, sound: 'deagle'
  },
  m3: {
    id: 'm3', name: 'M3 Super 90', displayName: 'M3 霰弹枪', slot: 1, type: 'shotgun',
    team: 'BOTH', price: 1700, killReward: 300,
    damage: 20, pellets: 9, armorRatio: 0.50, headMult: 2.5,
    fireRate: 0.875, clipSize: 8, maxReserve: 32, reloadTime: 2.6,
    maxSpeedUnits: 230, speedMult: 0.92,
    baseAccuracy: 0.2, spreadBase: 0.0675,
    recoilResetTime: 0.36,
    kickBack: { stand: [3.8, 0.28, 0.36, 0.08, 7.0, 1.6, 6], duck: [2.8, 0.22, 0.28, 0.06, 5.2, 1.2, 7], move: [4.4, 0.65, 0.45, 0.11, 8.0, 2.2, 4], air: [5.2, 0.9, 0.55, 0.14, 9.0, 2.8, 4] },
    xhDistance: 8, xhDelta: 6,
    adsFov: 62, adsVmFov: 54, adsTime: 0.20, adsSpeedMult: 0.68, adsSpreadMult: 0.82, adsRecoilMult: 0.85, adsType: 'iron',
    auto: false, drawTime: 0.70,
    penetration: 0, sound: 'shotgun'
  },
  mp5: {
    id: 'mp5', name: 'MP5 Navy', displayName: 'MP5 冲锋枪', slot: 1, type: 'smg',
    team: 'BOTH', price: 1500, killReward: 300,
    damage: 26, armorRatio: 0.52, headMult: 3.6,
    fireRate: 0.075, clipSize: 30, maxReserve: 120, reloadTime: 2.63,
    maxSpeedUnits: 250, speedMult: 1.0,
    baseAccuracy: 0.0, accCubicDiv: 220.1, accOffset: 0.45, accMax: 0.75,
    recoilResetTime: 0.26,
    spreadStand: 0.04, spreadMove: 0.04, spreadAir: 0.20, spreadCrouchMult: 0.80,
    // Authentic ReGameDLL MP5 KickBack (refined tight early-shot control)
    kickBack: {
      stand: [0.46, 0.22, 0.14, 0.018, 2.9, 1.85, 10],
      duck:  [0.36, 0.18, 0.11, 0.014, 2.4, 1.5,  11],
      move:  [0.62, 0.38, 0.17, 0.028, 3.4, 2.3,  8],
      air:   [0.88, 0.45, 0.24, 0.045, 4.6, 2.9,  6]
    },
    // Deterministic compact SMG spray pattern: tight 1-4 start -> smooth SMG weave
    sprayPattern: [
      [0.42, 0.01], [0.50, -0.02], [0.58, 0.03], [0.64, 0.05], [0.70, 0.06],
      [0.68, -0.08], [0.64, -0.22], [0.58, -0.36], [0.54, -0.44], [0.52, -0.40],
      [0.52, -0.26], [0.54, -0.10], [0.56, 0.16], [0.56, 0.36], [0.54, 0.46],
      [0.54, 0.44], [0.54, 0.32], [0.54, 0.14], [0.54, -0.14], [0.53, -0.32],
      [0.53, -0.38], [0.52, -0.30], [0.52, -0.14], [0.52, 0.12]
    ],
    xhDistance: 6, xhDelta: 2,
    adsFov: 60, adsVmFov: 54, adsTime: 0.17, adsSpeedMult: 0.66, adsSpreadMult: 0.45, adsRecoilMult: 0.76, adsType: 'holo',
    auto: true, drawTime: 0.60,
    penetration: 1, sound: 'mp5'
  },
  p90: {
    id: 'p90', name: 'ES C90 (P90)', displayName: 'P90 冲锋枪', slot: 1, type: 'smg',
    team: 'BOTH', price: 2350, killReward: 300,
    damage: 24, armorRatio: 0.68, headMult: 3.4,
    fireRate: 0.066, clipSize: 50, maxReserve: 100, reloadTime: 3.3,
    maxSpeedUnits: 245, speedMult: 0.98,
    baseAccuracy: 0.2, accCubicDiv: 175.0, accOffset: 0.45, accMax: 1.0,
    recoilResetTime: 0.28,
    spreadStand: 0.045, spreadMove: 0.115, spreadAir: 0.30, spreadCrouchMult: 0.80,
    kickBack: {
      stand: [0.42, 0.22, 0.13, 0.022, 3.15, 2.15, 9],
      duck:  [0.34, 0.18, 0.10, 0.018, 2.65, 1.75, 10],
      move:  [0.58, 0.36, 0.16, 0.032, 3.65, 2.5,  7],
      air:   [0.86, 0.44, 0.24, 0.048, 4.85, 3.15, 6]
    },
    // Deterministic P90 spray pattern: crisp 1-4 start -> right sweep -> long left weave -> return
    sprayPattern: [
      [0.38, 0.01], [0.46, 0.03], [0.54, 0.05], [0.60, 0.08], [0.68, 0.14],
      [0.72, 0.12], [0.68, 0.24], [0.64, 0.38], [0.60, 0.48], [0.58, 0.54],
      [0.56, 0.50], [0.56, 0.34], [0.56, 0.10], [0.58, -0.24], [0.58, -0.46],
      [0.58, -0.58], [0.58, -0.60], [0.56, -0.52], [0.56, -0.32], [0.56, -0.08],
      [0.56, 0.24], [0.56, 0.42], [0.56, 0.48], [0.54, 0.38], [0.54, 0.18],
      [0.54, -0.16], [0.54, -0.34], [0.54, -0.40]
    ],
    xhDistance: 7, xhDelta: 2,
    adsFov: 60, adsVmFov: 54, adsTime: 0.17, adsSpeedMult: 0.66, adsSpreadMult: 0.45, adsRecoilMult: 0.76, adsType: 'holo',
    auto: true, drawTime: 0.65,
    penetration: 1, sound: 'mp5'
  },
  galil: {
    id: 'galil', name: 'IDF Defender (Galil)', displayName: 'Galil 步枪', slot: 1, type: 'rifle',
    team: 'T', price: 2000, killReward: 300,
    damage: 30, armorRatio: 0.775, headMult: 3.9,
    fireRate: 0.0875, clipSize: 35, maxReserve: 90, reloadTime: 2.45,
    maxSpeedUnits: 240, speedMult: 0.96,
    baseAccuracy: 0.2, accCubicDiv: 200.0, accOffset: 0.35, accMax: 1.25,
    recoilResetTime: 0.33,
    spreadStand: 0.0375, spreadMoveBase: 0.04, spreadMove: 0.07, spreadAirBase: 0.04, spreadAir: 0.30, spreadCrouchMult: 0.75,
    kickBack: {
      stand: [0.80, 0.22, 0.145, 0.026, 5.0,  1.95, 9],
      duck:  [0.62, 0.18, 0.115, 0.018, 4.35, 1.55, 10],
      move:  [1.15, 0.38, 0.19,  0.042, 5.85, 2.65, 7],
      air:   [1.70, 0.72, 0.38,  0.24,  7.8,  4.85, 5]
    },
    // Deterministic Galil spray pattern: tight 1-4 climb -> wide right-left-right S-wave
    sprayPattern: [
      [0.76, 0.01], [0.92, 0.03], [1.08, 0.06], [1.22, 0.10], [1.34, 0.20],
      [1.32, 0.32], [1.20, 0.46], [1.08, 0.58], [1.00, 0.64], [0.96, 0.62],
      [0.94, 0.48], [0.94, 0.22], [0.96, -0.14], [0.98, -0.48], [0.98, -0.66],
      [0.96, -0.74], [0.94, -0.72], [0.94, -0.58], [0.94, -0.32], [0.94, 0.04],
      [0.94, 0.40], [0.94, 0.58], [0.94, 0.62], [0.93, 0.50], [0.93, 0.26],
      [0.93, -0.06], [0.93, -0.34], [0.93, -0.46]
    ],
    xhDistance: 4, xhDelta: 3,
    adsFov: 54, adsVmFov: 52, adsTime: 0.21, adsSpeedMult: 0.55, adsSpreadMult: 0.34, adsRecoilMult: 0.75, adsType: 'iron',
    auto: true, drawTime: 0.70,
    penetration: 2, sound: 'ak47'
  },
  famas: {
    id: 'famas', name: 'Clarion 5.56 (FAMAS)', displayName: 'FAMAS 步枪', slot: 1, type: 'rifle',
    team: 'CT', price: 2250, killReward: 300,
    damage: 30, armorRatio: 0.70, headMult: 3.9,
    fireRate: 0.0825, clipSize: 25, maxReserve: 90, reloadTime: 3.3,
    maxSpeedUnits: 220, speedMult: 0.88,
    baseAccuracy: 0.2, accCubicDiv: 215.0, accOffset: 0.30, accMax: 1.0,
    recoilResetTime: 0.30,
    spreadStand: 0.020, spreadMoveBase: 0.03, spreadMove: 0.07, spreadAirBase: 0.03, spreadAir: 0.30, spreadCrouchMult: 0.75,
    kickBack: {
      stand: [0.74, 0.19, 0.14, 0.022, 4.6,  1.7, 9],
      duck:  [0.56, 0.16, 0.11, 0.016, 3.85, 1.35, 10],
      move:  [1.06, 0.34, 0.18, 0.036, 5.35, 2.25, 7],
      air:   [1.55, 0.66, 0.34, 0.19,  7.25, 4.35, 5]
    },
    // Deterministic FAMAS spray pattern: razor-tight 1-4 burst -> left hook -> crisp right swing -> center settle
    sprayPattern: [
      [0.68, -0.01], [0.84, 0.02], [0.98, 0.04], [1.10, 0.07], [1.20, 0.06],
      [1.14, -0.14], [1.02, -0.38], [0.94, -0.56], [0.90, -0.62], [0.88, -0.54],
      [0.88, -0.32], [0.90, 0.02], [0.92, 0.36], [0.94, 0.58], [0.94, 0.66],
      [0.92, 0.60], [0.90, 0.42], [0.90, 0.16], [0.90, -0.18], [0.90, -0.42],
      [0.88, -0.52], [0.88, -0.44], [0.88, -0.24], [0.88, -0.06], [0.88, 0.14]
    ],
    xhDistance: 4, xhDelta: 3,
    adsFov: 54, adsVmFov: 52, adsTime: 0.20, adsSpeedMult: 0.55, adsSpreadMult: 0.34, adsRecoilMult: 0.75, adsType: 'holo',
    auto: true, hasBurst: true, drawTime: 0.70,
    penetration: 2, sound: 'm4a1'
  },
  ak47: {
    id: 'ak47', name: 'CV-47 (AK-47)', displayName: 'AK-47 突击步枪', slot: 1, type: 'rifle',
    team: 'T', price: 2500, killReward: 300,
    damage: 36, armorRatio: 0.775, headMult: 4.0, // Iconic 1-tap headshot vs helmet!
    fireRate: 0.0955, clipSize: 30, maxReserve: 90, reloadTime: 2.45,
    maxSpeedUnits: 221, speedMult: 0.884,
    // EXACT ReGameDLL_CS wpn_ak47.cpp cubic accuracy & spread formulas!
    baseAccuracy: 0.2, accCubicDiv: 200.0, accOffset: 0.35, accMax: 1.25,
    recoilResetTime: 0.34,
    spreadStand: 0.0275, spreadMoveBase: 0.04, spreadMove: 0.07, spreadAirBase: 0.04, spreadAir: 0.40, spreadCrouchMult: 0.72,
    // Refined CS2-tight KickBack 7-params (surgical 1-4 burst, authoritative spray pull-down)
    kickBack: {
      stand: [0.92, 0.22, 0.165, 0.032, 5.5,  1.75, 9],
      duck:  [0.78, 0.18, 0.14,  0.022, 5.0,  1.45, 10],
      move:  [1.42, 0.42, 0.215, 0.046, 6.3,  2.45, 7],
      air:   [1.95, 0.95, 0.48,  0.34,  8.8,  5.8,  5]
    },
    // Iconic learnable AK-47 "7"-shape deterministic spray pattern: surgical 1-4 vertical climb -> classic "7" top sweep
    sprayPattern: [
      [0.88, 0.00], [1.10, 0.02], [1.32, 0.04], [1.50, 0.07], [1.64, 0.14],
      [1.60, 0.30], [1.48, 0.42], [1.34, 0.46], [1.20, 0.24], [1.10, -0.34],
      [1.04, -0.66], [1.02, -0.80], [1.00, -0.82], [1.00, -0.72], [1.02, -0.44],
      [1.04, -0.04], [1.06, 0.44], [1.06, 0.74], [1.04, 0.84], [1.02, 0.82],
      [1.02, 0.72], [1.02, 0.52], [1.02, 0.22], [1.02, -0.18], [1.02, -0.50],
      [1.01, -0.66], [1.01, -0.68], [1.00, -0.56], [1.00, -0.32], [1.00, -0.10]
    ],
    xhDistance: 4, xhDelta: 4,
    adsFov: 54, adsVmFov: 52, adsTime: 0.22, adsSpeedMult: 0.55, adsSpreadMult: 0.34, adsRecoilMult: 0.75, adsType: 'iron',
    auto: true, drawTime: 0.75,
    penetration: 2, sound: 'ak47'
  },
  m4a1: {
    id: 'm4a1', name: 'Maverick M4A1', displayName: 'M4A1 卡宾枪', slot: 1, type: 'rifle',
    team: 'CT', price: 3100, killReward: 300,
    damage: 32, silencedDamage: 33, armorRatio: 0.70, headMult: 3.7,
    fireRate: 0.0875, clipSize: 30, maxReserve: 90, reloadTime: 3.05,
    maxSpeedUnits: 230, speedMult: 0.92,
    // EXACT ReGameDLL_CS wpn_m4a1.cpp accuracy & spread formulas (Loud vs Silenced)!
    baseAccuracy: 0.2, accCubicDiv: 220.0, accOffset: 0.30, accMax: 1.0,
    recoilResetTime: 0.30,
    spreadStand: 0.020, spreadSilencedStand: 0.025,
    spreadMoveBase: 0.035, spreadMove: 0.07, spreadAirBase: 0.035, spreadAir: 0.40, spreadCrouchMult: 0.72,
    kickBack: {
      stand: [0.74, 0.20,  0.15,  0.022, 4.8,  1.60, 9],
      duck:  [0.56, 0.16,  0.115, 0.014, 4.05, 1.30, 10],
      move:  [1.14, 0.38,  0.19,  0.038, 5.6,  2.20, 7],
      air:   [1.75, 0.80,  0.44,  0.27,  8.0,  5.0,  5]
    },
    kickBackSilenced: {
      stand: [0.64, 0.16,  0.13,  0.018, 4.2,  1.40, 10],
      duck:  [0.48, 0.13,  0.095, 0.011, 3.55, 1.12, 11],
      move:  [1.00, 0.32,  0.17,  0.032, 4.95, 1.95, 8],
      air:   [1.55, 0.72,  0.38,  0.23,  7.3,  4.6,  5]
    },
    // Iconic learnable M4A1 inverted-T deterministic spray pattern: surgical 1-4 start -> crisp inverted-T
    sprayPattern: [
      [0.72, 0.00], [0.88, 0.01], [1.04, 0.02], [1.18, 0.04], [1.28, 0.05],
      [1.30, 0.02], [1.22, 0.16], [1.10, 0.40], [1.02, 0.58], [0.96, 0.64],
      [0.94, 0.60], [0.92, 0.42], [0.92, 0.10], [0.92, -0.32], [0.94, -0.60],
      [0.94, -0.72], [0.94, -0.74], [0.94, -0.66], [0.94, -0.48], [0.92, -0.22],
      [0.92, 0.14], [0.92, 0.42], [0.92, 0.56], [0.92, 0.58], [0.92, 0.48],
      [0.91, 0.32], [0.91, 0.12], [0.91, -0.10], [0.91, -0.24], [0.91, -0.20]
    ],
    xhDistance: 4, xhDelta: 3,
    adsFov: 54, adsVmFov: 52, adsTime: 0.20, adsSpeedMult: 0.55, adsSpreadMult: 0.34, adsRecoilMult: 0.75, adsType: 'holo',
    auto: true, hasSilencer: true, drawTime: 0.75,
    penetration: 2, sound: 'm4a1'
  },
  scout: {
    id: 'scout', name: 'Schmidt Scout', displayName: 'Scout 轻型狙击枪', slot: 1, type: 'sniper',
    team: 'BOTH', price: 2750, killReward: 300,
    damage: 75, armorRatio: 0.85, headMult: 4.0,
    fireRate: 1.25, clipSize: 10, maxReserve: 90, reloadTime: 2.0,
    maxSpeedUnits: 260, speedMult: 1.04, scopedSpeedMult: 0.88,
    baseAccuracy: 0.0, spreadScoped: 0.0008, spreadUnscoped: 0.028, spreadMove: 0.045, spreadAir: 0.04,
    scopeSettleTime: 0.075, recoilResetTime: 0.32,
    kickBack: { stand: [2.0, 0.10, 0.1, 0.04, 2.8, 0.45, 6], duck: [1.5, 0.08, 0.1, 0.04, 2.1, 0.35, 6], move: [2.4, 0.25, 0.1, 0.05, 3.4, 0.7, 5], air: [2.7, 0.35, 0.1, 0.05, 3.8, 0.9, 5] },
    xhDistance: 5, xhDelta: 4,
    adsFov: 35, adsVmFov: 52, adsTime: 0.24, adsSpeedMult: 0.52, adsSpreadMult: 0.06, adsRecoilMult: 0.90, adsType: 'scope',
    auto: false, hasScope: true, drawTime: 0.70,
    penetration: 2, sound: 'scout'
  },
  awp: {
    id: 'awp', name: 'Magnum Sniper (AWP)', displayName: 'AWP 重型狙击枪', slot: 1, type: 'sniper',
    team: 'BOTH', price: 4750, killReward: 300,
    damage: 115, armorRatio: 0.975, headMult: 4.0,
    fireRate: 1.455, clipSize: 10, maxReserve: 30, reloadTime: 2.9,
    maxSpeedUnits: 210, speedMult: 0.84, scopedSpeedMult: 0.60, // Authentic 150 u/s scoped AWP speed!
    baseAccuracy: 0.0, spreadScoped: 0.0004, spreadUnscoped: 0.085, spreadMove: 0.12, spreadAir: 0.35,
    scopeSettleTime: 0.095, recoilResetTime: 0.38,
    kickBack: { stand: [3.0, 0.16, 0.18, 0.04, 4.2, 0.6, 6], duck: [2.3, 0.12, 0.14, 0.03, 3.3, 0.45, 6], move: [3.5, 0.38, 0.2, 0.05, 4.8, 0.9, 5], air: [4.0, 0.55, 0.25, 0.08, 5.8, 1.3, 5] },
    xhDistance: 6, xhDelta: 5,
    adsFov: 35, adsVmFov: 52, adsTime: 0.26, adsSpeedMult: 0.52, adsSpreadMult: 0.06, adsRecoilMult: 0.90, adsType: 'scope',
    auto: false, hasScope: true, drawTime: 0.85,
    penetration: 3, sound: 'awp'
  },
  hegrenade: {
    id: 'hegrenade', name: 'HE Grenade', displayName: '高爆手雷 (HE)', slot: 4, type: 'grenade',
    team: 'BOTH', price: 300, killReward: 300,
    damage: 98, blastRadius: 8.5, maxSpeedUnits: 250, speedMult: 1.0, xhDistance: 6, xhDelta: 2, drawTime: 0.4, maxCarry: 1
  },
  flashbang: {
    id: 'flashbang', name: 'Flashbang', displayName: '闪光震撼弹 (Flash)', slot: 4, type: 'grenade',
    team: 'BOTH', price: 200, killReward: 0,
    blastRadius: 22, maxSpeedUnits: 250, speedMult: 1.0, xhDistance: 6, xhDelta: 2, drawTime: 0.4, maxCarry: 2
  },
  smokegrenade: {
    id: 'smokegrenade', name: 'Smoke Grenade', displayName: '烟雾弹 (Smoke)', slot: 4, type: 'grenade',
    team: 'BOTH', price: 300, killReward: 0,
    blastRadius: 5.5, maxSpeedUnits: 250, speedMult: 1.0, xhDistance: 6, xhDelta: 2, drawTime: 0.4, maxCarry: 1
  },
  c4: {
    id: 'c4', name: 'C4 Explosive', displayName: 'C4 定时炸弹', slot: 5, type: 'c4',
    team: 'T', price: 0, killReward: 0,
    maxSpeedUnits: 250, speedMult: 1.0, xhDistance: 6, xhDelta: 2, drawTime: 0.45
  }
};

export const BUY_CATEGORIES = [
  {
    key: '1', id: 'pistols', label: '手枪 (Handguns)',
    items: [
      { key: '1', weaponId: 'glock18', team: 'BOTH' },
      { key: '2', weaponId: 'usp',     team: 'BOTH' },
      { key: '4', weaponId: 'deagle',  team: 'BOTH' }
    ]
  },
  {
    key: '2', id: 'shotguns', label: '霰弹枪 (Shotguns)',
    items: [
      { key: '1', weaponId: 'm3', team: 'BOTH' }
    ]
  },
  {
    key: '3', id: 'smgs', label: '冲锋枪 (SMG)',
    items: [
      { key: '1', weaponId: 'mp5', team: 'BOTH' },
      { key: '3', weaponId: 'p90', team: 'BOTH' }
    ]
  },
  {
    key: '4', id: 'rifles', label: '步枪与狙击 (Rifles)',
    items: [
      { key: '1', weaponId: 'galil', team: 'T' },
      { key: '1', weaponId: 'famas', team: 'CT' },
      { key: '2', weaponId: 'ak47',  team: 'T' },
      { key: '2', weaponId: 'scout', team: 'CT' },
      { key: '3', weaponId: 'scout', team: 'T' },
      { key: '3', weaponId: 'm4a1',  team: 'CT' },
      { key: '6', weaponId: 'awp',   team: 'BOTH' }
    ]
  },
  {
    key: '8', id: 'equipment', label: '战术装备 (Equipment)',
    items: [
      { key: '1', equipId: 'kevlar',  name: '防弹衣 (Kevlar Vest)',           price: ECONOMY.KEVLAR_PRICE,     team: 'BOTH' },
      { key: '2', equipId: 'helmet',  name: '防弹衣 + 头盔 (Kevlar + Helmet)', price: ECONOMY.HELMET_PRICE,     team: 'BOTH' },
      { key: '3', weaponId: 'flashbang',    team: 'BOTH' },
      { key: '4', weaponId: 'hegrenade',    team: 'BOTH' },
      { key: '5', weaponId: 'smokegrenade', team: 'BOTH' },
      { key: '6', equipId: 'defuse',  name: '拆弹器 (Defusal Kit)',           price: ECONOMY.DEFUSE_KIT_PRICE, team: 'CT' }
    ]
  }
];

export const BOT_NAMES = {
  T:  ['Viper', 'Crusher', 'Ripper', 'Raptor', 'Phoenix', 'Kobra', 'Wolf', 'Scorpion', 'Blaze', 'Reaper'],
  CT: ['Steel', 'Stone', 'Rock', 'Hawk', 'Falcon', 'Shield', 'Vector', 'Frost', 'Aegis', 'Ghost']
};

export const CLASS_MODELS = {
  T: [
    { key: '1', name: 'Phoenix Connexion', desc: '东欧老牌反叛组织，经典黑色头套与橄榄作战服', color: 0x3b4238, accent: 0x222621, head: 0x1e1f22 },
    { key: '2', name: 'Elite Crew (Leet)', desc: '中东精英小队，经典沙漠绿色衬衫与墨镜', color: 0x5c6b4d, accent: 0x8f7e62, head: 0xd4a985 },
    { key: '3', name: 'Arctic Avengers',   desc: '瑞典极地行动小队，雪地白色伪装服', color: 0xd8dde0, accent: 0x9aa2a8, head: 0x2a2d30 },
    { key: '4', name: 'Guerilla Warfare',  desc: '游击战士，经典红头带与卡其迷彩', color: 0x6b5c43, accent: 0x8f2222, head: 0xc99c74 }
  ],
  CT: [
    { key: '1', name: 'SEAL Team 6',       desc: '海豹六队，经典深绿迷彩战术装', color: 0x2f4338, accent: 0x1c2520, head: 0x252d28 },
    { key: '2', name: 'GSG-9',             desc: '德国第九边防大队，蓝黑战术服与经典护目镜', color: 0x293b4f, accent: 0x454a3f, head: 0x26323e },
    { key: '3', name: 'SAS',               desc: '英国特种空勤团，深蓝防毒面具特种装', color: 0x1e2c3d, accent: 0x111822, head: 0x181c22 },
    { key: '4', name: 'GIGN',              desc: '法国国家宪兵干预队，经典宝蓝防弹头盔', color: 0x253f63, accent: 0x182538, head: 0x213552 }
  ]
};

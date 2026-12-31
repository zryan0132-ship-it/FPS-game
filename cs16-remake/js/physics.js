// GoldSrc Authentic CS 1.6 Physics:
// PM_Move (PM_Jump before PM_Friction, Step-Down Snap, PM_UnDuck Ceiling Check, Air Duck-Jump onto Xbox/Boxes),
// PM_DropPunchAngle, ReGameDLL KickBack & Cubic m_flAccuracy, Headshot-Priority Teammate-Safe Hitscan, Fast Slab LOS
import * as THREE from '../vendor/three.module.min.js';
import { PLAYER_PHYSICS } from './constants.js';

const _raycaster = new THREE.Raycaster();
const _defaultNormal = new THREE.Vector3(0, 1, 0);
const _charMeshes = [];
const _rayEvents = [];
const _targetHitMap = new Map();
const _moveResult = { surface: 'sand', steppedDeltaY: 0, landedVy: 0 };

function _sortRayEvents(a, b) {
  return a.dist - b.dist;
}

/**
 * CS2 Two-Stage Critically-Damped Recoil Recovery (zero overshoot, framerate-invariant):
 * - Stage 1 (`isFiring === true` or 32ms kick apex): gentle active tension so sprays climb smoothly.
 * - Stage 2 (`isFiring === false`): exact analytical critically-damped spring glides back to 0 over weapon `recoilResetTime`.
 * Fully backward-compatible with 2-arg calls `dropPunchAngle(punch, dt)`.
 */
export function dropPunchAngle(punch, dt, isFiring = false) {
  if (!punch || dt <= 0) return;
  const stepDt = Math.min(0.05, dt);
  const x = Number(punch.x) || 0;
  const y = Number(punch.y) || 0;
  let vx = Number.isFinite(punch._vx) ? punch._vx : 0;
  let vy = Number.isFinite(punch._vy) ? punch._vy : 0;

  const len = Math.hypot(x, y);
  if (len <= 0.0004 && Math.hypot(vx, vy) <= 0.005) {
    punch.x = 0;
    punch.y = 0;
    punch._vx = 0;
    punch._vy = 0;
    punch._peakHold = 0;
    return;
  }

  const resetTime = (typeof punch._resetTime === 'number' && punch._resetTime > 0.1) ? punch._resetTime : 0.33;
  const peakHold = Number.isFinite(punch._peakHold) ? punch._peakHold : 0;
  let omega;

  if (isFiring) {
    // Gentle tension during active trigger hold so deterministic sprays climb smoothly without sawtooth bounce
    omega = 5.4;
    punch._peakHold = Math.max(0, peakHold - stepDt);
  } else if (peakHold > 0) {
    // Brief 32ms recoil apex cushion for weighty tactile kick before smooth elastic return
    omega = 6.5;
    punch._peakHold = Math.max(0, peakHold - stepDt);
  } else {
    // Exact critically-damped elastic settle to < 0.05 deg inside weapon resetTime with ZERO overshoot
    const effWindow = Math.max(0.18, resetTime - 0.032);
    omega = 6.9 / effWindow;
  }

  const e = Math.exp(-omega * stepDt);

  // Pitch axis (x) — clamp inward speed to critical envelope so manual mouse pull-down never induces overshoot
  if (x > 0 && vx < -omega * x) vx = -omega * x;
  else if (x < 0 && vx > -omega * x) vx = -omega * x;
  const c2x = vx + omega * x;
  let nextX = (x + c2x * stepDt) * e;
  let nextVx = (vx - omega * c2x * stepDt) * e;
  if (x * nextX < 0 || Math.abs(nextX) < 0.0004) {
    nextX = 0;
    nextVx = 0;
  }

  // Yaw axis (y)
  if (y > 0 && vy < -omega * y) vy = -omega * y;
  else if (y < 0 && vy > -omega * y) vy = -omega * y;
  const c2y = vy + omega * y;
  let nextY = (y + c2y * stepDt) * e;
  let nextVy = (vy - omega * c2y * stepDt) * e;
  if (y * nextY < 0 || Math.abs(nextY) < 0.0004) {
    nextY = 0;
    nextVy = 0;
  }

  punch.x = nextX;
  punch.y = nextY;
  punch._vx = nextVx;
  punch._vy = nextVy;
}

export function applyKickBack(actor, params, def = null) {
  if (!params || !actor || !actor.punchAngle) return;
  const [upBase, latBase, upMod, latMod, upMax, latMax, dirChange] = params;
  const shots = Math.max(1, actor.shotsFired);

  const kbUp = shots === 1 ? upBase : (shots * upMod + upBase);
  const kbLat = shots === 1 ? latBase : (shots * latMod + latBase);

  const weaponDef = def || (typeof actor.getActiveWeaponDef === 'function' ? actor.getActiveWeaponDef() : null);
  const pattern = weaponDef && Array.isArray(weaponDef.sprayPattern) && weaponDef.sprayPattern.length > 0
    ? weaponDef.sprayPattern
    : null;

  // Stamp weapon-tuned recovery window & sync continuous recoil heat for 1:1 phase-locked crosshair reset
  const resetTime = (weaponDef && weaponDef.recoilResetTime)
    ? weaponDef.recoilResetTime
    : (weaponDef && weaponDef.isPistolAcc ? 0.26 : 0.33);
  actor.punchAngle._resetTime = resetTime;
  actor.punchAngle._peakHold = 0.032;
  actor.punchAngle._vx = 0;
  actor.punchAngle._vy = 0;

  if (weaponDef && !weaponDef.isPistolAcc) {
    actor.recoilHeat = shots;
    actor._lastHeatShotTime = actor.lastShotTime;
    const holdDelay = Math.min(0.105, (weaponDef.fireRate || 0.095) * 1.08);
    if (typeof actor.lastShotTime === 'number') {
      actor.decreaseShotsTimer = actor.lastShotTime + holdDelay;
    }
  } else if (weaponDef && weaponDef.isPistolAcc) {
    const accMax = weaponDef.accMax || 0.92;
    const accMin = weaponDef.accMin || 0.55;
    actor.recoilHeat = Math.min(1, Math.max(0, (accMax - (actor.accuracy ?? accMax)) / Math.max(0.1, accMax - accMin)));
    actor._lastHeatShotTime = actor.lastShotTime;
  }

  const adsBlend = Math.max(0, Math.min(1, Number(actor.adsBlend) || 0));
  const adsRecoilMult = (weaponDef && typeof weaponDef.adsRecoilMult === 'number') ? weaponDef.adsRecoilMult : 0.80;
  const adsRecoilScale = 1 + (adsRecoilMult - 1) * adsBlend;
  // Scale punch caps proportionally with ADS recoil factor so sustained ADS sprays stay cleanly framed in zoomed FOV
  const effUpMax = upMax * adsRecoilScale;
  const effLatMax = latMax * adsRecoilScale;

  if (pattern) {
    const standRef = (weaponDef.kickBack && weaponDef.kickBack.stand) ? weaponDef.kickBack.stand : params;
    const upScale = Math.max(0.55, Math.min(2.2, upBase / Math.max(0.1, standRef[0])));
    const latScale = Math.max(0.55, Math.min(2.2, latBase / Math.max(0.1, standRef[1])));
    const step = pattern[Math.min(shots - 1, pattern.length - 1)];

    const patUp = step[0] * upScale;
    const patLat = step[1] * latScale;
    const kbLatSigned = (actor.recoilDir === 1 ? 1 : -1) * kbLat;

    // Initial 1-4 grounded shots track deterministic vertical climb cleanly (zero wild lateral jerking on shot #2!)
    const detWeight = upScale > 1.25 ? 0.55 : (shots <= 4 ? 0.96 : 0.86);
    const latNoiseScale = shots <= 4 && upScale <= 1.25 ? 0.14 : 0.36;
    const kickUp = (patUp * detWeight + kbUp * (1 - detWeight)) * adsRecoilScale;
    const kickLat = (patLat * detWeight + kbLatSigned * (1 - detWeight) * latNoiseScale) * adsRecoilScale;

    actor.punchAngle.x = Math.max(0, Math.min(effUpMax, actor.punchAngle.x + kickUp));
    actor.punchAngle.y = Math.max(-effLatMax, Math.min(effLatMax, actor.punchAngle.y + kickLat));

    if (Math.abs(step[1]) > 0.05) {
      actor.recoilDir = step[1] >= 0 ? 1 : 0;
    } else if (Math.floor(Math.random() * (dirChange + 1)) === 0) {
      actor.recoilDir = actor.recoilDir === 1 ? 0 : 1;
    }
    return;
  }

  // Non-pattern weapons (pistols / shotguns / snipers): calm early-shot lateral kick when grounded
  const groundedEarly = actor.onGround && shots <= 2 && !(Math.hypot(actor.vel?.x || 0, actor.vel?.z || 0) > PLAYER_PHYSICS.MOVE_SPREAD_THRESH);
  const effLat = (groundedEarly ? kbLat * 0.38 : kbLat) * adsRecoilScale;

  actor.punchAngle.x = Math.min(effUpMax, actor.punchAngle.x + kbUp * adsRecoilScale);

  if (actor.recoilDir === 1) {
    actor.punchAngle.y = Math.min(effLatMax, actor.punchAngle.y + effLat);
  } else {
    actor.punchAngle.y = Math.max(-effLatMax, actor.punchAngle.y - effLat);
  }

  if (Math.floor(Math.random() * (dirChange + 1)) === 0) {
    actor.recoilDir = actor.recoilDir === 1 ? 0 : 1;
  }
}

/**
 * CS2 Follow-Recoil screen-space pixel offset (`cl_crosshair_recoil`).
 * Returns finite `{ xPx, yPx }` (+xPx = right, -yPx = up for direct CSS translate),
 * guaranteed `{ xPx: 0, yPx: 0 }` when stationary/unfired.
 */
export function getCrosshairRecoilOffset(actor, def = null) {
  if (!actor || !actor.punchAngle) return { xPx: 0, yPx: 0 };
  const px = Number(actor.punchAngle.x) || 0;
  const py = Number(actor.punchAngle.y) || 0;
  if (Math.abs(px) < 1e-4 && Math.abs(py) < 1e-4) return { xPx: 0, yPx: 0 };

  const weaponDef = def || (typeof actor.getActiveWeaponDef === 'function' ? actor.getActiveWeaponDef() : null);
  if (weaponDef && (weaponDef.type === 'melee' || weaponDef.type === 'grenade' || weaponDef.type === 'c4')) {
    return { xPx: 0, yPx: 0 };
  }

  // Exact angular difference between bullet trajectory ((1.55 - 0.55*adsBlend)x punchAngle) and camera view (1.0x punchAngle)
  const adsBlend = Math.max(0, Math.min(1, Number(actor.adsBlend) || 0));
  const extraMult = 0.55 * (1 - adsBlend);
  if (extraMult < 1e-4) return { xPx: 0, yPx: 0 };

  const DEG2RAD = Math.PI / 180;
  const viewH = (typeof window !== 'undefined' && window.innerHeight > 0) ? window.innerHeight : 720;
  const fovDeg = (actor.currentFov > 0 && Number.isFinite(actor.currentFov))
    ? actor.currentFov
    : (actor.zoomLevel === 2 ? 17 : (actor.zoomLevel === 1 ? 35 : 78));
  const focalPx = (viewH * 0.5) / Math.tan((fovDeg * 0.5) * DEG2RAD);

  const deltaPitchRad = Math.max(-0.45, Math.min(0.45, px * extraMult * DEG2RAD));
  const deltaYawRad = Math.max(-0.45, Math.min(0.45, py * extraMult * DEG2RAD));
  const maxOffset = Math.max(90, viewH * 0.22);

  const rawX = Math.tan(deltaYawRad) * focalPx;
  const rawY = -Math.tan(deltaPitchRad) * focalPx;
  const xPx = Number.isFinite(rawX) ? Math.max(-maxOffset, Math.min(maxOffset, rawX)) : 0;
  const yPx = Number.isFinite(rawY) ? Math.max(-maxOffset, Math.min(maxOffset, rawY)) : 0;
  return { xPx, yPx };
}

/**
 * 1:1 Synchronized Crosshair Recovery State for sub-pixel HUD rendering.
 * Strictly driven by live `computeFireSpread` + `punchAngle` + `getCrosshairRecoilOffset`,
 * returning `{ spreadGapPx, punchPxX, punchPxY, recoveryFrac, isAccurate }` (all guaranteed finite!).
 */
export function getCrosshairRecoveryState(actor, def = null, nowSec = 0) {
  if (!actor) {
    return { spreadGapPx: 5, punchPxX: 0, punchPxY: 0, recoveryFrac: 1, isAccurate: true };
  }
  const weaponDef = def || (typeof actor.getActiveWeaponDef === 'function' ? actor.getActiveWeaponDef() : null);
  if (!weaponDef) {
    return { spreadGapPx: 5, punchPxX: 0, punchPxY: 0, recoveryFrac: 1, isAccurate: true };
  }

  const baseDist = weaponDef.xhDistance ?? 5;
  const deltaDist = weaponDef.xhDelta ?? 3;
  const hSpeed = Math.hypot(actor.vel ? actor.vel.x : 0, actor.vel ? actor.vel.z : 0);
  const onGround = !!actor.onGround;
  const crouching = !!actor.crouching;

  if (weaponDef.type === 'melee' || weaponDef.type === 'grenade' || weaponDef.type === 'c4') {
    const rest = (onGround && crouching) ? Math.max(2.5, baseDist * 0.72) : baseDist;
    return { spreadGapPx: rest, punchPxX: 0, punchPxY: 0, recoveryFrac: 1, isAccurate: true };
  }

  const off = getCrosshairRecoilOffset(actor, weaponDef);
  const punchPxX = off.xPx;
  const punchPxY = off.yPx;
  const punchX = actor.punchAngle ? (Number(actor.punchAngle.x) || 0) : 0;
  const punchY = actor.punchAngle ? (Number(actor.punchAngle.y) || 0) : 0;
  const punchMag = Math.hypot(punchX, punchY);

  const wState = typeof actor.getActiveWeaponState === 'function' ? actor.getActiveWeaponState() : null;
  const silenced = !!(wState && wState.silenced);
  const liveSpread = computeFireSpread(actor, weaponDef, silenced, nowSec);

  // Baseline standing/crouched 1st-shot physical spread (synced with live ADS spread scale!)
  const adsBlend = Math.max(0, Math.min(1, Number(actor.adsBlend) || 0));
  const adsSpreadScale = 1 + ((weaponDef.adsSpreadMult ?? 0.45) - 1) * adsBlend;
  let baseSpread = 0.003;
  if (weaponDef.type === 'shotgun') {
    baseSpread = (weaponDef.spreadBase || 0.0675) * adsSpreadScale;
  } else if (weaponDef.type === 'sniper') {
    baseSpread = (weaponDef.spreadScoped || 0.0005) * (crouching ? 0.65 : 1.0);
  } else if (weaponDef.isPistolAcc) {
    const accMax = weaponDef.accMax || 0.92;
    const minFactor = Math.max(0.015, 1.0 - accMax);
    baseSpread = (crouching
      ? (weaponDef.spreadCrouch || 0.08) * minFactor * 0.42
      : (weaponDef.spreadStand || 0.10) * minFactor * 0.45) * 0.68 * adsSpreadScale;
  } else {
    const baseS = (silenced && weaponDef.spreadSilencedStand) ? weaponDef.spreadSilencedStand : (weaponDef.spreadStand || 0.0275);
    baseSpread = baseS * (weaponDef.baseAccuracy ?? 0.2) * 0.55 * (crouching ? (weaponDef.spreadCrouchMult || 0.72) : 1.0) * adsSpreadScale;
  }

  const DEG2RAD = Math.PI / 180;
  const viewH = (typeof window !== 'undefined' && window.innerHeight > 0) ? window.innerHeight : 720;
  const fovDeg = (actor.currentFov > 0 && Number.isFinite(actor.currentFov))
    ? actor.currentFov
    : (actor.zoomLevel === 2 ? 17 : (actor.zoomLevel === 1 ? 35 : 78));
  const focalPx = (viewH * 0.5) / Math.tan((fovDeg * 0.5) * DEG2RAD);

  let restGap = baseDist;
  if (onGround && crouching) {
    restGap = Math.max(2.5, baseDist * 0.64);
  } else if (onGround && hSpeed > 0.6 && hSpeed <= PLAYER_PHYSICS.MOVE_SPREAD_THRESH) {
    restGap += (hSpeed / PLAYER_PHYSICS.MOVE_SPREAD_THRESH) * 1.4;
  }
  if (adsBlend > 0) {
    restGap = Math.max(2.5, restGap * (1 - adsBlend * 0.32));
  }

  // Exact excess physical spread + live recoil displacement -> sub-pixel crosshair gap
  const excessSpread = Math.max(0, liveSpread - baseSpread);
  const spreadPx = excessSpread * focalPx * 0.44;
  const punchBloomPx = punchMag * (deltaDist * 0.68);
  const rawGap = restGap + spreadPx + punchBloomPx;
  const spreadGapPx = Number.isFinite(rawGap) ? Math.max(2.5, Math.min(44.0, rawGap)) : baseDist;

  // Compute 0..1 synchronized recovery progress (1.0 = fully settled)
  const standKb = weaponDef.kickBack && weaponDef.kickBack.stand;
  const refMaxPunch = standKb ? Math.max(1.2, standKb[4] * 0.65) : 3.0;
  const punchFrac = Math.min(1, punchMag / refMaxPunch);

  let accFrac = 0;
  if (weaponDef.isPistolAcc) {
    const accMax = weaponDef.accMax || 0.92;
    const accMin = weaponDef.accMin || 0.55;
    accFrac = Math.min(1, Math.max(0, (accMax - (actor.accuracy ?? accMax)) / Math.max(0.1, accMax - accMin)));
  } else if (weaponDef.accCubicDiv) {
    const heat = typeof actor.recoilHeat === 'number' ? actor.recoilHeat : (actor.shotsFired || 0);
    accFrac = Math.min(1, Math.max(0, heat / 4.5));
  } else {
    accFrac = punchFrac;
  }

  const recoveryFrac = Math.max(0, Math.min(1, 1 - Math.max(punchFrac, accFrac)));
  const movingFast = hSpeed > PLAYER_PHYSICS.MOVE_SPREAD_THRESH;
  let isAccurate = onGround && !movingFast && punchMag < 0.12 && recoveryFrac >= 0.94;
  if (weaponDef.type === 'sniper') {
    const settleDur = weaponDef.scopeSettleTime ?? PLAYER_PHYSICS.QUICKSCOPE_SETTLE_TIME ?? 0.09;
    const settled = actor.zoomTime === undefined || actor.zoomTime >= settleDur * 0.85;
    isAccurate = onGround && !movingFast && (actor.zoomLevel || 0) > 0 && settled && punchMag < 0.15;
  }

  return {
    spreadGapPx,
    punchPxX,
    punchPxY,
    recoveryFrac: Number.isFinite(recoveryFrac) ? recoveryFrac : 1,
    isAccurate: !!isAccurate
  };
}

export function updateWeaponAccuracyDecay(actor, def, nowSec, dt = 0.016) {
  if (!actor) return;
  const stepDt = Number.isFinite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;

  if (actor.alive === false) {
    actor.adsActive = false;
    actor.adsBlend = 0;
    actor.adsTime = 0;
    actor.zoomTime = 0;
    actor._lastZoomLevel = 0;
    return;
  }

  // Track continuous sniper scope settle time (`actor.zoomTime`) for CS2 quickscope curve
  if ((actor.zoomLevel || 0) > 0) {
    if (!actor._lastZoomLevel || actor._lastZoomLevel <= 0) {
      actor.zoomTime = Math.max(stepDt, 0.001);
    } else {
      actor.zoomTime = (Number.isFinite(actor.zoomTime) ? actor.zoomTime : 0) + stepDt;
    }
  } else {
    actor.zoomTime = 0;
  }
  actor._lastZoomLevel = actor.zoomLevel || 0;

  // Universal BattleBit ADS blend (`actor.adsBlend` 0..1 over `def.adsTime`, crisp 0.78x exit) & settled dwell (`actor.adsTime`)
  const canAds = !!(def && (def.slot === 1 || def.slot === 2));
  if (canAds) {
    const adsTarget = (actor.adsActive && !actor.reloading) ? 1 : 0;
    const adsDur = Math.max(0.05, Number(def.adsTime) || 0.20);
    const exitDur = Math.max(0.04, adsDur * 0.78);
    const curBlend = Number.isFinite(actor.adsBlend) ? Math.max(0, Math.min(1, actor.adsBlend)) : 0;
    if (adsTarget > curBlend) {
      actor.adsBlend = Math.min(1, curBlend + stepDt / adsDur);
    } else if (adsTarget < curBlend) {
      actor.adsBlend = Math.max(0, curBlend - stepDt / exitDur);
    } else {
      actor.adsBlend = adsTarget;
    }
    const prevAdsTime = Number.isFinite(actor.adsTime) ? actor.adsTime : 0;
    actor.adsTime = actor.adsBlend > 0.85 ? (prevAdsTime + stepDt) : 0;
  } else {
    actor.adsActive = false;
    actor.adsBlend = 0;
    actor.adsTime = 0;
  }

  if (!def) return;
  const resetTime = def.recoilResetTime || (def.isPistolAcc ? 0.26 : 0.33);
  const sinceShot = nowSec - (actor.lastShotTime || 0);

  if (def.isPistolAcc) {
    // Continuous phase-locked pistol accuracy recovery (matches punchAngle resetTime 1:1!)
    const accMax = def.accMax || 0.92;
    const accMin = def.accMin || 0.55;
    const holdDelay = 0.055;
    let accErr = Math.max(0, accMax - (actor.accuracy ?? accMax));

    if (sinceShot >= holdDelay && (accErr > 0 || actor.shotsFired > 0)) {
      const decayWin = Math.max(0.14, resetTime - holdDelay);
      accErr = Math.max(0, accErr * Math.exp(-(3.2 / decayWin) * stepDt) - (0.035 / decayWin) * stepDt);
      actor.accuracy = accMax - accErr;
      if (accErr <= 0.003) {
        actor.accuracy = accMax;
        actor.shotsFired = 0;
        actor.recoilHeat = 0;
      } else {
        actor.recoilHeat = Math.min(1, accErr / Math.max(0.1, accMax - accMin));
        if (sinceShot > resetTime + 0.04) actor.shotsFired = 0;
      }
    } else {
      actor.recoilHeat = Math.min(1, accErr / Math.max(0.1, accMax - accMin));
    }
    return;
  }

  // Sync newly fired bullet into continuous float `recoilHeat` once per shot timestamp
  if (actor.shotsFired > 0 && actor._lastHeatShotTime !== actor.lastShotTime) {
    actor.recoilHeat = Math.max(actor.recoilHeat || 0, actor.shotsFired);
    actor._lastHeatShotTime = actor.lastShotTime;
  }

  // Continuous phase-locked Rifle / SMG / Shotgun / Sniper recovery (eliminates 400ms frozen bloom stall!)
  const holdDelay = Math.min(0.105, (def.fireRate || 0.095) * 1.08);
  const curHeat = typeof actor.recoilHeat === 'number' ? actor.recoilHeat : (actor.shotsFired || 0);

  if (curHeat > 0 && sinceShot >= holdDelay) {
    const decayWin = Math.max(0.16, resetTime - holdDelay);
    const expRate = 3.6 / decayWin;
    const linRate = 0.52 / decayWin;
    let nextHeat = Math.max(0, curHeat * Math.exp(-expRate * stepDt) - linRate * stepDt);

    if (nextHeat <= 0.05) {
      nextHeat = 0;
      actor.recoilHeat = 0;
      actor.shotsFired = 0;
      actor.accuracy = def.baseAccuracy ?? 0.2;
    } else {
      actor.recoilHeat = nextHeat;
      actor.shotsFired = Math.ceil(nextHeat);
      if (def.accCubicDiv) {
        const baseAcc = def.baseAccuracy ?? 0.2;
        const accOffset = def.accOffset ?? 0.35;
        const accMax = def.accMax ?? 1.25;
        if (nextHeat < 1.0) {
          const accAt1 = Math.min(accMax, (1.0 / def.accCubicDiv) + accOffset);
          actor.accuracy = baseAcc + (accAt1 - baseAcc) * nextHeat;
        } else {
          actor.accuracy = Math.min(accMax, ((nextHeat * nextHeat * nextHeat) / def.accCubicDiv) + accOffset);
        }
      }
    }
  } else if (actor.shotsFired === 0 && curHeat > 0) {
    actor.recoilHeat = 0;
  }
}

export function computeFireSpread(actor, def, silenced, nowSec, subTickVel = null) {
  if (!actor || !def) return 0;
  // Support optional CS2 sub-tick horizontal speed (scalar m/s OR {x, z} velocity vector) for instant counter-strafe stop-and-shoot!
  let hSpeed;
  if (typeof subTickVel === 'number' && Number.isFinite(subTickVel)) {
    hSpeed = Math.max(0, subTickVel);
  } else if (subTickVel && typeof subTickVel === 'object') {
    const sx = Number(subTickVel.x) || 0;
    const sz = Number(subTickVel.z) || 0;
    hSpeed = Math.hypot(sx, sz);
  } else {
    const vx = actor.vel ? (Number(actor.vel.x) || 0) : 0;
    const vz = actor.vel ? (Number(actor.vel.z) || 0) : 0;
    hSpeed = Math.hypot(vx, vz);
  }

  const onGround = actor.onGround;
  const moveThresh = PLAYER_PHYSICS.MOVE_SPREAD_THRESH;
  const movingFast = hSpeed > moveThresh;
  // Smooth sub-tick transition band above MOVE_SPREAD_THRESH so near-stopped counter-strafe shots don't hit a harsh cliff
  const runFrac = movingFast ? Math.min(1.0, (hSpeed - moveThresh) / 0.85) : 0;

  const adsBlend = Math.max(0, Math.min(1, Number(actor.adsBlend) || 0));
  const adsSpreadScale = 1 + ((def.adsSpreadMult ?? 0.45) - 1) * adsBlend;

  if (def.type === 'shotgun') {
    return (def.spreadBase || 0.0675) * adsSpreadScale;
  }

  if (def.type === 'sniper') {
    if (!onGround) return def.spreadAir || 0.35;
    if (!actor.zoomLevel || actor.zoomLevel === 0) {
      const noscope = def.spreadUnscoped || 0.08;
      if (movingFast) {
        const moveS = Math.max(noscope, def.spreadMove || 0.10);
        return noscope + (moveS - noscope) * runFrac;
      }
      return noscope;
    }

    // Crisp CS2 AWP/Scout quickscope settle (~0.075-0.095s): dead-center precision once scoped & stopped!
    const scopedBase = (def.spreadScoped || 0.0005) * (actor.crouching ? 0.65 : 1.0);
    const settleDur = def.scopeSettleTime ?? PLAYER_PHYSICS.QUICKSCOPE_SETTLE_TIME ?? 0.09;
    let settledFrac = 1.0;
    if (typeof actor.zoomTime === 'number' && Number.isFinite(actor.zoomTime)) {
      settledFrac = Math.max(0, Math.min(1, actor.zoomTime / Math.max(0.01, settleDur)));
    }
    const ease = 1 - Math.pow(1 - settledFrac, 3);
    const quickStart = (def.spreadUnscoped || 0.08) * 0.42;
    const settledSpread = scopedBase + (quickStart - scopedBase) * (1 - ease);

    if (movingFast) {
      const moveS = def.spreadMove || 0.10;
      return settledSpread + Math.max(0, moveS - settledSpread) * runFrac;
    }
    return settledSpread;
  }

  if (def.isPistolAcc) {
    // Pure read of current accuracy (smoothly tightens back to razor 1-tap as accuracy recovers!)
    const accMax = def.accMax || 0.92;
    const accMin = def.accMin || 0.55;
    const curAcc = Number.isFinite(actor.accuracy) ? actor.accuracy : accMax;
    const factor = Math.max(0.015, 1.0 - curAcc);
    if (!onGround) return (def.spreadAir || 1.2) * factor * 0.42 * adsSpreadScale;
    const heat = Math.max(0, Math.min(1, (accMax - curAcc) / Math.max(0.05, accMax - accMin)));
    const firstShotMult = 0.68 + 0.32 * Math.min(1, heat * 3.0);
    const standS = (actor.crouching
      ? (def.spreadCrouch || 0.08) * factor * 0.42
      : (def.spreadStand || 0.10) * factor * 0.45) * firstShotMult;
    if (movingFast) {
      const moveS = (def.spreadMove || 0.22) * factor * 0.55;
      return (standS + (moveS - standS) * runFrac) * adsSpreadScale;
    }
    return standS * adsSpreadScale;
  }

  const acc = Number.isFinite(actor.accuracy) ? actor.accuracy : (def.baseAccuracy ?? 0.2);
  if (!onGround) {
    return ((def.spreadAirBase || 0.04) + (def.spreadAir || 0.40) * acc) * adsSpreadScale;
  }
  const baseS = (silenced && def.spreadSilencedStand) ? def.spreadSilencedStand : (def.spreadStand || 0.0275);
  const heat = typeof actor.recoilHeat === 'number' ? actor.recoilHeat : (actor.shotsFired || 0);
  let standSpread = baseS * acc * (0.55 + 0.45 * Math.min(1, Math.max(0, heat)));
  if (actor.crouching) standSpread *= (def.spreadCrouchMult || 0.72);

  if (movingFast) {
    const moveSpread = (def.spreadMoveBase || 0.04) + (def.spreadMove || 0.07) * acc;
    return (standSpread + (moveSpread - standSpread) * runFrac) * adsSpreadScale;
  }
  return standSpread * adsSpreadScale;
}

export function applyHitTagging(victim, damage, isHeadshot = false, hitArmor = false) {
  const slowFactor = Math.max(0.32, 0.64 - damage * 0.005);
  victim.vel.x *= slowFactor;
  victim.vel.z *= slowFactor;
  victim.tagSlowTimer = Math.max(victim.tagSlowTimer || 0, 0.24);

  // Authentic CS 1.6 Kevlar aimpunch protection: Kevlar cuts non-headshot aimpunch by 75%!
  if (victim.punchAngle) {
    const baseJolt = isHeadshot ? 2.6 : Math.min(1.6, 0.4 + damage * 0.024);
    const jolt = (!isHeadshot && hitArmor) ? baseJolt * 0.25 : baseJolt;
    victim.punchAngle.x = Math.min(6.5, victim.punchAngle.x + jolt);
    victim.punchAngle.y += (Math.random() - 0.5) * jolt * 1.2;
    victim.punchAngle._vx = 0;
    victim.punchAngle._vy = 0;
    victim.punchAngle._resetTime = 0.28;
    victim.punchAngle._peakHold = 0.02;
  }
}

// Soft horizontal cylinder separation so living actors never clip into each other's camera!
export function resolveActorSeparation(entity, actors, dt) {
  if (!entity.alive) return;
  const minDist = 0.72;
  const minDistSq = minDist * minDist;
  for (let i = 0; i < actors.length; i++) {
    const other = actors[i];
    if (other === entity || !other.alive) continue;
    if (Math.abs(entity.pos.y - other.pos.y) > 1.6) continue;
    const dx = entity.pos.x - other.pos.x;
    const dz = entity.pos.z - other.pos.z;
    const dSq = dx * dx + dz * dz;
    if (dSq > 0.0001 && dSq < minDistSq) {
      const d = Math.sqrt(dSq);
      const push = (minDist - d) * Math.min(1, dt * 14);
      entity.pos.x += (dx / d) * push * 0.5;
      entity.pos.z += (dz / d) * push * 0.5;
    }
  }
}

/**
 * Authentic GoldSrc PM_Move:
 * - PM_UnDuck ceiling clearance check (never clip into tunnel ceiling!)
 * - PM_Jump BEFORE PM_Friction (crisp bhop / responsive jumps!)
 * - Step-Down floor snap (zero airborne crosshair boom / mud slowdown walking down stairs!)
 * - Air Duck-Jump leg tuck (+0.38m clearance to hop cleanly onto Dust2 Xbox & 1.5m boxes!)
 * - High-drop landing stamina only (preLandVy < -8.2), returning { surface, steppedDeltaY, landedVy }
 */
export function resolveEntityMovement(entity, wishDirX, wishDirZ, opts = {}, colliders = [], dt = 0.016) {
  if (!entity || !Number.isFinite(dt) || dt <= 0) {
    _moveResult.surface = 'sand';
    _moveResult.steppedDeltaY = 0;
    _moveResult.landedVy = 0;
    return _moveResult;
  }
  const stepDt = Math.min(0.05, dt);
  const {
    maxSpeed = PLAYER_PHYSICS.BASE_SPEED,
    walk = false,
    jump = false,
    noclip = false
  } = opts || {};

  const radius = PLAYER_PHYSICS.PLAYER_RADIUS;

  // PM_UnDuck: if player/bot tries to stand up under a low ceiling/lintel, stay crouched safely!
  let crouch = !!(opts && opts.crouch);
  if (!crouch && entity._wasCrouching && !noclip) {
    if (overlapsAny(entity.pos.x, entity.pos.y, entity.pos.z, radius, PLAYER_PHYSICS.PLAYER_HEIGHT, colliders)) {
      crouch = true;
    }
  }
  entity.crouching = crouch;
  entity._wasCrouching = crouch;

  const height = crouch ? PLAYER_PHYSICS.CROUCH_HEIGHT : PLAYER_PHYSICS.PLAYER_HEIGHT;
  // Classic CS 1.6 Air Duck-Jump leg tuck: pressing crouch in mid-air tucks feet +0.36m higher!
  const footTuck = (!entity.onGround && crouch) ? 0.36 : 0;

  if (noclip) {
    const flySpeed = maxSpeed * 1.9;
    entity.pos.x += wishDirX * flySpeed * stepDt;
    entity.pos.z += wishDirZ * flySpeed * stepDt;
    if (jump) entity.pos.y += flySpeed * stepDt;
    if (crouch) entity.pos.y -= flySpeed * stepDt;
    entity.vel.set(0, 0, 0);
    entity.onGround = false;
    _moveResult.surface = 'sand';
    _moveResult.steppedDeltaY = 0;
    _moveResult.landedVy = 0;
    return _moveResult;
  }

  if (entity.tagSlowTimer > 0) entity.tagSlowTimer = Math.max(0, entity.tagSlowTimer - stepDt);
  if (entity.landingSlowTimer > 0) entity.landingSlowTimer = Math.max(0, entity.landingSlowTimer - stepDt);

  // Smooth horizontal crouch acceleration/deceleration blend (preserves instant height/footTuck for Dust2 Xbox duck-jump!)
  if (typeof entity._crouchBlend !== 'number' || !Number.isFinite(entity._crouchBlend)) entity._crouchBlend = crouch ? 1 : 0;
  if (maxSpeed <= 0 && !crouch) {
    entity._crouchBlend = 0;
  } else {
    const blendRate = PLAYER_PHYSICS.CROUCH_BLEND_RATE ?? 15.0;
    entity._crouchBlend += ((crouch ? 1 : 0) - entity._crouchBlend) * (1 - Math.exp(-blendRate * stepDt));
  }

  const standOrWalkMult = walk ? PLAYER_PHYSICS.WALK_MULT : 1.0;
  const stanceMult = standOrWalkMult + (PLAYER_PHYSICS.CROUCH_MULT - standOrWalkMult) * entity._crouchBlend;
  let targetSpeed = maxSpeed * stanceMult;
  if (entity.tagSlowTimer > 0) targetSpeed *= 0.52;
  else if (entity.landingSlowTimer > 0) targetSpeed *= 0.78;

  const wasOnGround = entity.onGround;
  let didJump = false;

  // PM_Jump BEFORE PM_Friction (GoldSrc authentic responsive jump / bunnyhop feel!)
  if (entity.onGround && jump) {
    entity.vel.y = PLAYER_PHYSICS.JUMP_SPEED;
    entity.onGround = false;
    didJump = true;
  }

  if (entity.onGround) {
    const speed = Math.hypot(entity.vel.x, entity.vel.z);
    const wishLen = Math.hypot(wishDirX, wishDirZ);
    let counterBrake = 0;
    if (speed > 0.25 && wishLen > 0.1) {
      const dot = (entity.vel.x * wishDirX + entity.vel.z * wishDirZ) / (speed * wishLen);
      const thresh = PLAYER_PHYSICS.COUNTER_STRAFE_DOT ?? -0.25;
      if (dot < thresh) {
        // CS2-grade counter-strafing: opposing input boosts braking cleanly so speed drops < 140 u/s in ~95-110ms!
        const oppose = Math.min(1, (thresh - dot) / (1 + thresh));
        counterBrake = (PLAYER_PHYSICS.COUNTER_STRAFE_BRAKE ?? 2.6) * oppose;
      }
    }
    const crouchBrake = (entity._crouchBlend > 0.05 && speed > targetSpeed + 0.15)
      ? 1.8 * entity._crouchBlend
      : 0;
    const adsBlend = Math.max(0, Math.min(1, Number(entity.adsBlend) || 0));
    const adsBrake = (adsBlend > 0.15 && speed > targetSpeed + 0.25)
      ? 1.4 * adsBlend
      : 0;

    if (speed > 0.001) {
      const control = speed < PLAYER_PHYSICS.SV_STOPSPEED ? PLAYER_PHYSICS.SV_STOPSPEED : speed;
      const drop = control * (PLAYER_PHYSICS.SV_FRICTION + counterBrake + crouchBrake + adsBrake) * stepDt;
      const newSpeed = Math.max(0, speed - drop) / speed;
      entity.vel.x *= newSpeed;
      entity.vel.z *= newSpeed;
    }

    const curProj = entity.vel.x * wishDirX + entity.vel.z * wishDirZ;
    const addSpeed = targetSpeed - curProj;
    if (addSpeed > 0) {
      const accelSpeed = Math.min(addSpeed, PLAYER_PHYSICS.SV_ACCELERATE * targetSpeed * stepDt);
      entity.vel.x += accelSpeed * wishDirX;
      entity.vel.z += accelSpeed * wishDirZ;
    }
  } else {
    // Crisp CS2 air-strafe responsiveness (retains strong air-control even while holding duck during Xbox duck-jumps!)
    const airBaseSpeed = maxSpeed > 0 ? Math.max(targetSpeed, maxSpeed * 0.75) : 0;
    const curProj = entity.vel.x * wishDirX + entity.vel.z * wishDirZ;
    const wishSpd = Math.min(airBaseSpeed, PLAYER_PHYSICS.AIR_WISH_CAP);
    const addSpeed = wishSpd - curProj;
    if (addSpeed > 0) {
      const airAccel = PLAYER_PHYSICS.CS2_AIR_ACCEL ?? PLAYER_PHYSICS.SV_AIRACCELERATE;
      const accelSpeed = Math.min(addSpeed, airAccel * airBaseSpeed * stepDt);
      entity.vel.x += accelSpeed * wishDirX;
      entity.vel.z += accelSpeed * wishDirZ;
    }
  }

  // Gravity
  entity.vel.y -= PLAYER_PHYSICS.GRAVITY * stepDt;
  if (entity.vel.y < -28) entity.vel.y = -28;

  // Sub-step horizontal collision with smooth stair step-up (plus air duck-jump ledge mantle!)
  const effectiveStepH = entity.onGround ? PLAYER_PHYSICS.STEP_HEIGHT : (crouch ? 0.42 : 0.22);

  // Corner-snag depenetration: if actor separation nudged us slightly into a wall/crate edge, push cleanly out along min axis!
  if (overlapsAny(entity.pos.x, entity.pos.y + footTuck, entity.pos.z, radius, height - footTuck, colliders)) {
    const checkMinY = entity.pos.y + footTuck + 0.04;
    const checkMaxY = entity.pos.y + height;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.disabled) continue;
      if (c.maxY <= entity.pos.y + footTuck + effectiveStepH) continue;
      if (checkMaxY <= c.minY || checkMinY >= c.maxY) continue;
      const penL = (entity.pos.x + radius) - c.minX;
      const penR = c.maxX - (entity.pos.x - radius);
      const penB = (entity.pos.z + radius) - c.minZ;
      const penF = c.maxZ - (entity.pos.z - radius);
      if (penL <= 0 || penR <= 0 || penB <= 0 || penF <= 0) continue;
      const minPen = Math.min(penL, penR, penB, penF);
      if (minPen <= 0.24) {
        if (minPen === penL) entity.pos.x -= (penL + 0.001);
        else if (minPen === penR) entity.pos.x += (penR + 0.001);
        else if (minPen === penB) entity.pos.z -= (penB + 0.001);
        else entity.pos.z += (penF + 0.001);
      }
    }
  }

  const dx = entity.vel.x * stepDt;
  const dz = entity.vel.z * stepDt;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.22));
  let sx = dx / steps;
  let sz = dz / steps;
  const startY = entity.pos.y;

  for (let s = 0; s < steps; s++) {
    if (sx !== 0) {
      const oldX = entity.pos.x;
      entity.pos.x += sx;
      if (overlapsAny(entity.pos.x, entity.pos.y + footTuck, entity.pos.z, radius, height - footTuck, colliders)) {
        const steppedY = tryStepUp(entity.pos.x, entity.pos.y + footTuck, entity.pos.z, radius, height - footTuck, effectiveStepH, colliders, height);
        if (steppedY !== null) {
          entity.pos.y = steppedY;
          if (!entity.onGround && entity.vel.y < 0) entity.vel.y = 0;
        } else {
          entity.pos.x = oldX;
          entity.vel.x = 0;
          sx = 0;
        }
      }
    }

    if (sz !== 0) {
      const oldZ = entity.pos.z;
      entity.pos.z += sz;
      if (overlapsAny(entity.pos.x, entity.pos.y + footTuck, entity.pos.z, radius, height - footTuck, colliders)) {
        const steppedY = tryStepUp(entity.pos.x, entity.pos.y + footTuck, entity.pos.z, radius, height - footTuck, effectiveStepH, colliders, height);
        if (steppedY !== null) {
          entity.pos.y = steppedY;
          if (!entity.onGround && entity.vel.y < 0) entity.vel.y = 0;
        } else {
          entity.pos.z = oldZ;
          entity.vel.z = 0;
          sz = 0;
        }
      }
    }
  }

  let steppedDeltaY = entity.pos.y - startY;

  // Vertical move + order-independent landing / ceiling resolution
  const oldY = entity.pos.y;
  const preLandVy = entity.vel.y;
  const nextY = oldY + preLandVy * stepDt;
  entity.pos.y = nextY;
  let groundSurface = 'sand';
  let grounded = false;
  let bestFloorY = -Infinity;
  let bestFloorSurf = 'sand';
  let bestCeilY = Infinity;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.disabled) continue;
    if (entity.pos.x + radius <= c.minX || entity.pos.x - radius >= c.maxX) continue;
    if (entity.pos.z + radius <= c.minZ || entity.pos.z - radius >= c.maxZ) continue;

    if (preLandVy <= 0 && oldY + footTuck >= c.maxY - 0.14 && nextY <= c.maxY) {
      if (c.maxY > bestFloorY) {
        bestFloorY = c.maxY;
        bestFloorSurf = c.surface || 'sand';
      }
    } else if (preLandVy > 0 && oldY + height <= c.minY + 0.12 && nextY + height >= c.minY) {
      if (c.minY < bestCeilY) {
        bestCeilY = c.minY;
      }
    }
  }

  if (bestFloorY > -Infinity) {
    entity.pos.y = bestFloorY;
    entity.vel.y = 0;
    grounded = true;
    groundSurface = bestFloorSurf;
  } else if (bestCeilY < Infinity) {
    entity.pos.y = bestCeilY - height - 0.001;
    entity.vel.y = 0;
  }

  if (entity.pos.y < 0) {
    entity.pos.y = 0;
    entity.vel.y = 0;
    grounded = true;
  }

  // Step-Down Snap: walking cleanly DOWN stairs/ramps keeps player grounded (ZERO airborne bloom or slowdown!)
  if (wasOnGround && !didJump && !grounded) {
    const snapMaxDrop = PLAYER_PHYSICS.STEP_HEIGHT + 0.08;
    let bestTop = -Infinity;
    let bestSurf = 'sand';
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.disabled) continue;
      if (entity.pos.x + radius <= c.minX || entity.pos.x - radius >= c.maxX) continue;
      if (entity.pos.z + radius <= c.minZ || entity.pos.z - radius >= c.maxZ) continue;
      if (c.maxY <= oldY + 0.02 && c.maxY >= oldY - snapMaxDrop && c.maxY > bestTop) {
        bestTop = c.maxY;
        bestSurf = c.surface || 'sand';
      }
    }
    if (bestTop === -Infinity && oldY <= snapMaxDrop && oldY > 0) {
      bestTop = 0;
    }
    if (bestTop > -Infinity && !overlapsAny(entity.pos.x, bestTop, entity.pos.z, radius, height, colliders)) {
      steppedDeltaY += (bestTop - oldY);
      entity.pos.y = bestTop;
      entity.vel.y = 0;
      grounded = true;
      groundSurface = bestSurf;
    }
  }

  // Only high drops trigger landing stamina slowdown (normal jumps & stair steps feel crisp and responsive!)
  let landedVy = 0;
  if (!wasOnGround && grounded) {
    landedVy = Math.abs(preLandVy);
    if (preLandVy < -4.0) {
      entity.landDip = Math.min(0.11, Math.abs(preLandVy) * 0.011);
    }
    if (preLandVy < -8.2) {
      entity.landingSlowTimer = 0.22;
      entity.vel.x *= 0.80;
      entity.vel.z *= 0.80;
    }
  }

  entity.onGround = grounded;
  _moveResult.surface = groundSurface;
  _moveResult.steppedDeltaY = steppedDeltaY;
  _moveResult.landedVy = landedVy;
  return _moveResult;
}

function overlapsAny(x, y, z, r, h, colliders) {
  const minX = x - r, maxX = x + r;
  const minY = y + 0.04, maxY = y + h;
  const minZ = z - r, maxZ = z + r;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.disabled) continue;
    if (maxX > c.minX && minX < c.maxX &&
        maxY > c.minY && minY < c.maxY &&
        maxZ > c.minZ && minZ < c.maxZ) {
      return true;
    }
  }
  return false;
}

function tryStepUp(x, y, z, r, h, stepH, colliders, clearH = h) {
  let highestTop = y;
  const minX = x - r, maxX = x + r;
  const minZ = z - r, maxZ = z + r;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.disabled) continue;
    if (maxX > c.minX && minX < c.maxX && maxZ > c.minZ && minZ < c.maxZ) {
      if (c.maxY > y && c.maxY <= y + stepH && c.minY < y + h) {
        if (c.maxY > highestTop) highestTop = c.maxY;
      }
    }
  }
  if (highestTop > y && !overlapsAny(x, highestTop, z, r, clearH, colliders)) {
    return highestTop;
  }
  return null;
}

function rayHitsCollider(ox, oy, oz, invDx, invDy, invDz, maxT, c) {
  let t1 = (c.minX - ox) * invDx;
  let t2 = (c.maxX - ox) * invDx;
  let tmin = t1 < t2 ? t1 : t2;
  let tmax = t1 > t2 ? t1 : t2;

  t1 = (c.minY - oy) * invDy;
  t2 = (c.maxY - oy) * invDy;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  if (t1 > tmin) tmin = t1;
  if (t2 < tmax) tmax = t2;
  if (tmax < tmin) return false;

  t1 = (c.minZ - oz) * invDz;
  t2 = (c.maxZ - oz) * invDz;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  if (t1 > tmin) tmin = t1;
  if (t2 < tmax) tmax = t2;
  return tmax >= Math.max(0.05, tmin) && tmin < maxT;
}

function rayColliderThickness(ox, oy, oz, dx, dy, dz, c) {
  const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
  const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

  let t1 = (c.minX - ox) * invDx;
  let t2 = (c.maxX - ox) * invDx;
  let tmin = t1 < t2 ? t1 : t2;
  let tmax = t1 > t2 ? t1 : t2;

  t1 = (c.minY - oy) * invDy;
  t2 = (c.maxY - oy) * invDy;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  if (t1 > tmin) tmin = t1;
  if (t2 < tmax) tmax = t2;
  if (tmax < tmin) return Infinity;

  t1 = (c.minZ - oz) * invDz;
  t2 = (c.maxZ - oz) * invDz;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  if (t1 > tmin) tmin = t1;
  if (t2 < tmax) tmax = t2;
  if (tmax < tmin || tmax < 0) return Infinity;

  return Math.max(0.05, tmax - Math.max(0, tmin));
}

export function hasLineOfSight(p1, p2, shootMeshesOrColliders, smokes = []) {
  if (!p1 || !p2) return true;
  const dx = p2.x - p1.x, dy = p2.y - p1.y, dz = p2.z - p1.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const nx = dx / dist, ny = dy / dist, nz = dz / dist;

  for (let i = 0; i < smokes.length; i++) {
    const sm = smokes[i];
    if (!sm.active) continue;
    const sx = sm.pos.x - p1.x, sy = sm.pos.y - p1.y, sz = sm.pos.z - p1.z;
    const proj = Math.max(0, Math.min(dist, sx * nx + sy * ny + sz * nz));
    const cx = p1.x + nx * proj - sm.pos.x;
    const cy = p1.y + ny * proj - sm.pos.y;
    const cz = p1.z + nz * proj - sm.pos.z;
    const r = sm.radius * 0.88;
    if (cx * cx + cy * cy + cz * cz < r * r) {
      let clearedByHole = false;
      if (sm.holes && sm.holes.length > 0) {
        for (let k = 0; k < sm.holes.length; k++) {
          const hole = sm.holes[k];
          if (!hole || (hole.ttl !== undefined && hole.ttl <= 0) || !hole.pos) continue;
          const hsx = hole.pos.x - p1.x, hsy = hole.pos.y - p1.y, hsz = hole.pos.z - p1.z;
          const hProj = Math.max(0, Math.min(dist, hsx * nx + hsy * ny + hsz * nz));
          const hdx = p1.x + nx * hProj - hole.pos.x;
          const hdy = p1.y + ny * hProj - hole.pos.y;
          const hdz = p1.z + nz * hProj - hole.pos.z;
          const hr = (hole.radius || 1.2) * 0.85;
          if (hdx * hdx + hdy * hdy + hdz * hdz < hr * hr) {
            clearedByHole = true;
            break;
          }
        }
      }
      if (!clearedByHole) return false;
    }
  }

  const invDx = Math.abs(nx) > 1e-6 ? 1 / nx : 1e9;
  const invDy = Math.abs(ny) > 1e-6 ? 1 / ny : 1e9;
  const invDz = Math.abs(nz) > 1e-6 ? 1 / nz : 1e9;
  const maxT = dist - 0.1;

  if (Array.isArray(shootMeshesOrColliders)) {
    for (let i = 0; i < shootMeshesOrColliders.length; i++) {
      const item = shootMeshesOrColliders[i];
      if (!item) continue;
      const c = item.userData ? item.userData.collider : item;
      if (!c || c.disabled) continue;
      if (rayHitsCollider(p1.x, p1.y, p1.z, invDx, invDy, invDz, maxT, c)) return false;
    }
  }
  return true;
}

export function castBulletRay(origin, direction, maxRange, shooter, targets, shootMeshes, penetrationPower = 1) {
  _raycaster.set(origin, direction);
  _raycaster.near = 0.05;
  _raycaster.far = maxRange;

  const mapHits = (Array.isArray(shootMeshes) && shootMeshes.length > 0)
    ? _raycaster.intersectObjects(shootMeshes, false)
    : [];

  // Skip dead actors, self, AND teammates (reuses module scratch buffers for zero per-shot array/Map churn!)
  _charMeshes.length = 0;
  if (Array.isArray(targets)) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || !t.alive || t === shooter || (shooter && t.team === shooter.team)) continue;
      if (t.hitboxes) {
        for (let h = 0; h < t.hitboxes.length; h++) _charMeshes.push(t.hitboxes[h]);
      }
    }
  }
  const entityHits = _charMeshes.length ? _raycaster.intersectObjects(_charMeshes, false) : null;
  _charMeshes.length = 0;

  _rayEvents.length = 0;
  for (let i = 0; i < mapHits.length; i++) {
    _rayEvents.push({ kind: 'map', dist: mapHits[i].distance, hit: mapHits[i] });
  }
  if (entityHits) {
    for (let i = 0; i < entityHits.length; i++) {
      _rayEvents.push({ kind: 'entity', dist: entityHits[i].distance, hit: entityHits[i] });
    }
  }
  if (_rayEvents.length > 1) _rayEvents.sort(_sortRayEvents);

  const hits = [];
  const worldImpacts = [];
  _targetHitMap.clear(); // Allows upgrading chest -> head if same ray pierces head within 0.35m!
  let remainingPen = penetrationPower;
  let dmgMult = 1.0;
  let wallbanged = false;
  let endPoint = origin.clone().addScaledVector(direction, maxRange);

  for (let i = 0; i < _rayEvents.length; i++) {
    const ev = _rayEvents[i];
    if (ev.kind === 'map') {
      const udata = ev.hit.object && ev.hit.object.userData ? ev.hit.object.userData : null;
      const col = udata ? udata.collider : null;
      if ((col && col.disabled) || (ev.hit.object && ev.hit.object.visible === false)) continue;
      const surface = col ? (col.surface || 'stone') : 'stone';
      const normal = ev.hit.face
        ? ev.hit.face.normal.clone().transformDirection(ev.hit.object.matrixWorld)
        : _defaultNormal.clone();

      // Surface-aware CS2 wallbang penetration (wood doors/crates retain higher power; thin sandstone/ice corners retain realistic lower power!)
      let canPenetrate = false;
      let penCost = 1;
      let retention = 0.56;

      if (col && remainingPen > 0 && !col.isFloor) {
        const thickness = rayColliderThickness(origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, col);
        if (col.penetrable || surface === 'wood') {
          canPenetrate = true;
          penCost = 1;
          retention = thickness <= 0.85
            ? 0.74
            : Math.max(0.46, 0.74 - (thickness - 0.85) * 0.11);
        } else if ((surface === 'sand' || surface === 'snow') && remainingPen >= 2) {
          const maxCornerThick = remainingPen >= 3 ? 1.15 : 0.78;
          if (thickness <= maxCornerThick) {
            canPenetrate = true;
            penCost = 2;
            retention = surface === 'snow'
              ? Math.max(0.28, 0.46 - thickness * 0.14)
              : Math.max(0.24, 0.42 - thickness * 0.15);
          }
        } else if (surface === 'stone' && remainingPen >= 3 && thickness <= 0.48) {
          canPenetrate = true;
          penCost = 2;
          retention = 0.28;
        }
      }

      worldImpacts.push({
        point: ev.hit.point.clone(),
        normal,
        penetrable: !!(canPenetrate || (col && col.penetrable)),
        surface,
        destructibleId: udata ? (udata.destructibleId ?? null) : null
      });

      if (canPenetrate && dmgMult * retention >= 0.15) {
        remainingPen = Math.max(0, remainingPen - penCost);
        dmgMult *= retention;
        wallbanged = true;
        continue;
      } else {
        endPoint = ev.hit.point.clone();
        break;
      }
    } else {
      const udata = ev.hit.object && ev.hit.object.userData ? ev.hit.object.userData : null;
      const target = udata ? udata.entity : null;
      const zone = (udata && udata.hitZone) ? udata.hitZone : 'chest';
      if (!target || !target.alive) continue;

      const prev = _targetHitMap.get(target);
      if (prev) {
        // Headshot priority: if bullet grazes shoulder/collar then hits head within 0.35m, reward the headshot!
        if (zone === 'head' && prev.zone !== 'head' && Math.abs(ev.dist - prev.dist) < 0.35) {
          prev.zone = 'head';
          prev.point = ev.hit.point.clone();
        }
        continue;
      }

      const hitRec = {
        target,
        zone,
        dist: ev.dist,
        point: ev.hit.point.clone(),
        wallbang: wallbanged,
        damageMult: dmgMult
      };
      _targetHitMap.set(target, hitRec);
      hits.push(hitRec);

      if (remainingPen > 0) {
        remainingPen -= 1;
        dmgMult *= 0.65;
      } else {
        endPoint = ev.hit.point.clone();
        break;
      }
    }
  }

  _rayEvents.length = 0;
  _targetHitMap.clear();
  return { hits, worldImpacts, endPoint };
}

export function isPointInZone(pos, zone) {
  if (!zone) return false;
  return pos.x >= zone.minX && pos.x <= zone.maxX &&
         pos.z >= zone.minZ && pos.z <= zone.maxZ;
}

// CS 1.6 Round Lifecycle, Bomb Defusal, Economy & Loss-Bonus Manager
import { TEAMS, GAME_MODES, ECONOMY, ROUND_TIMING } from './constants.js';

export class RoundManager {
  constructor(game) {
    this.game = game;
    this.roundNumber = 0;
    this.scores = { T: 0, CT: 0 };
    this.lossStreak = { T: 0, CT: 0 };

    // Phases: 'IDLE', 'FREEZE', 'LIVE', 'END'
    this.phase = 'IDLE';
    this.timer = 0;

    // Bomb state
    this.bombPlanted = false;
    this.bombTimer = 0;
    this.bombSiteId = null;
    this.bombBeepAccum = 0;
    this.endReason = '';
    this.winnerTeam = null;
    this.buyTimeLeft = 0;

    // Per-round MVP & combat summary tracking
    this.roundPlanter = null;
    this.roundDefuser = null;
    this._bombExploded = false;
    this._roundKillRecorded = new Set();
    this.combatLog = new Map();
    this.lastRoundSummary = null;
  }

  getLossBonus(team) {
    const streak = Math.max(0, Math.min(5, this.lossStreak[team] || 0));
    if (streak <= 0) return ECONOMY.LOSS_BASE;
    return Math.min(ECONOMY.LOSS_MAX, ECONOMY.LOSS_BASE + (streak - 1) * ECONOMY.LOSS_STEP);
  }

  recordDamage(attacker, victim, dmg, isKill = undefined, isHeadshot = false) {
    const raw = Math.max(0, Math.round(Number(dmg) || 0));
    if (raw <= 0) return;

    // Cap single-hit credit to realistic effective HP lost (handles calls before or after victim.hp -= amount)
    let effectiveDmg = raw;
    if (victim) {
      if (victim.hp < 0) {
        effectiveDmg = Math.max(1, Math.min(100, Math.min(raw, raw + victim.hp)));
      } else {
        effectiveDmg = Math.min(100, raw);
      }
      victim.roundDamageTaken = (victim.roundDamageTaken || 0) + effectiveDmg;
    }

    const lethal = isKill === true || (isKill === undefined && victim && (victim.hp <= 0 || !victim.alive));

    if (attacker && attacker !== victim && (!victim || attacker.team !== victim.team)) {
      attacker.roundDamage = (attacker.roundDamage || 0) + effectiveDmg;
      attacker.totalDamage = (attacker.totalDamage || 0) + effectiveDmg;
      attacker.roundHits = (attacker.roundHits || 0) + 1;
      if (!attacker.roundsPlayed) {
        attacker.roundsPlayed = Math.max(1, this.roundNumber || 1);
      }

      if (lethal && victim && !this._roundKillRecorded.has(victim)) {
        this._roundKillRecorded.add(victim);
        attacker.roundKills = (attacker.roundKills || 0) + 1;
        if (isHeadshot) {
          attacker.headshotKills = (attacker.headshotKills || 0) + 1;
        }
      }
      if (typeof attacker._roundStartKills === 'number') {
        const deltaKills = Math.max(0, (attacker.kills || 0) - attacker._roundStartKills);
        if (deltaKills > (attacker.roundKills || 0)) {
          attacker.roundKills = deltaKills;
        }
      }
    }

    // Per-round player combat interaction log (for CS2 death / round-end Damage Report Card)
    const player = this.game ? this.game.player : null;
    if (player && attacker && victim && attacker !== victim && attacker.team !== victim.team) {
      if (attacker === player) {
        const key = victim.id || victim.name;
        let rec = this.combatLog.get(key);
        if (!rec) {
          rec = {
            name: victim.name || 'Enemy',
            team: victim.team,
            dmgGiven: 0,
            hitsGiven: 0,
            dmgTaken: 0,
            hitsTaken: 0,
            killedPlayer: false,
            killedByPlayer: false
          };
          this.combatLog.set(key, rec);
        }
        rec.dmgGiven += effectiveDmg;
        rec.hitsGiven += 1;
        if (lethal || !victim.alive) rec.killedByPlayer = true;
      } else if (victim === player) {
        const key = attacker.id || attacker.name;
        let rec = this.combatLog.get(key);
        if (!rec) {
          rec = {
            name: attacker.name || 'Enemy',
            team: attacker.team,
            dmgGiven: 0,
            hitsGiven: 0,
            dmgTaken: 0,
            hitsTaken: 0,
            killedPlayer: false,
            killedByPlayer: false
          };
          this.combatLog.set(key, rec);
        }
        rec.dmgTaken += effectiveDmg;
        rec.hitsTaken += 1;
        if (lethal || !player.alive) rec.killedPlayer = true;
      }
    }
  }

  getPlayerCombatReport() {
    if (!this.combatLog || this.combatLog.size === 0) return [];
    const list = Array.from(this.combatLog.values());
    list.sort((a, b) => {
      if (a.killedPlayer !== b.killedPlayer) return a.killedPlayer ? -1 : 1;
      const sumA = (a.dmgGiven || 0) + (a.dmgTaken || 0);
      const sumB = (b.dmgGiven || 0) + (b.dmgTaken || 0);
      if (sumB !== sumA) return sumB - sumA;
      if (a.killedByPlayer !== b.killedByPlayer) return a.killedByPlayer ? -1 : 1;
      return (b.dmgGiven || 0) - (a.dmgGiven || 0);
    });
    return list.slice(0, 4).map(e => ({
      name: e.name,
      team: e.team,
      dmgGiven: Math.round(e.dmgGiven || 0),
      hitsGiven: e.hitsGiven || 0,
      dmgTaken: Math.round(e.dmgTaken || 0),
      hitsTaken: e.hitsTaken || 0,
      killedPlayer: !!e.killedPlayer,
      killedByPlayer: !!e.killedByPlayer
    }));
  }

  getRoundMvpSummary(winnerTeam) {
    const g = this.game;
    const actors = g && Array.isArray(g.actors) ? g.actors : [];

    // Sync roundKills with match kill delta in case any kill bypassed recordDamage
    for (const a of actors) {
      if (typeof a._roundStartKills === 'number') {
        const deltaKills = Math.max(0, (a.kills || 0) - a._roundStartKills);
        a.roundKills = Math.max(a.roundKills || 0, deltaKills);
      } else {
        a.roundKills = a.roundKills || 0;
      }
      a.roundDamage = a.roundDamage || 0;
      a.roundHits = a.roundHits || 0;
    }

    const winners = actors.filter(a => a.team === winnerTeam);
    let mvp = null;
    let reason = '';

    if (winnerTeam === TEAMS.CT && this.roundDefuser && this.roundDefuser.team === TEAMS.CT) {
      mvp = this.roundDefuser;
      reason = '成功拆除 C4 炸弹';
    } else if (winnerTeam === TEAMS.T && this._bombExploded && this.roundPlanter && this.roundPlanter.team === TEAMS.T) {
      mvp = this.roundPlanter;
      reason = '成功引爆 C4 炸弹';
    } else if (winners.length > 0) {
      let bestScore = -1;
      for (const a of winners) {
        const score = (a.roundKills || 0) * 1000 + (a.roundDamage || 0) + (a.alive ? 10 : 0);
        if (score > bestScore) {
          bestScore = score;
          mvp = a;
        }
      }
      const k = mvp ? (mvp.roundKills || 0) : 0;
      const d = mvp ? Math.round(mvp.roundDamage || 0) : 0;
      if (k >= 5) reason = '五杀灭队 (ACE!)';
      else if (k >= 3) reason = `单回合 ${k} 杀主宰战局`;
      else if (k >= 1) reason = `单回合 ${k} 次击杀`;
      else if (d > 0) reason = `关键输出 ${d} 伤害`;
      else reason = '坚守防线赢得回合';
    } else {
      reason = '赢得本回合胜利';
    }

    const p = g ? g.player : null;
    return {
      mvpName: mvp ? mvp.name : (winnerTeam === TEAMS.CT ? 'Counter-Terrorists' : 'Terrorists'),
      reason,
      kills: mvp ? (mvp.roundKills || 0) : 0,
      damage: mvp ? Math.round(mvp.roundDamage || 0) : 0,
      playerDmgDealt: p ? Math.round(p.roundDamage || 0) : 0,
      playerHitsDealt: p ? (p.roundHits || 0) : 0
    };
  }

  resetMatch() {
    if (!this.game || !this.game.currentMap) return;
    this.roundNumber = 0;
    this.scores = { T: 0, CT: 0 };
    this.lossStreak = { T: 0, CT: 0 };
    this.phase = 'IDLE';
    this.bombPlanted = false;
    this.bombSiteId = null;
    this._roundKillRecorded.clear();
    this.combatLog.clear();
    this.lastRoundSummary = null;
    const isElim = this.game.currentMap.mode === GAME_MODES.ELIMINATION;
    for (const a of this.game.actors) {
      a.money = isElim ? 16000 : ECONOMY.START_MONEY;
      a.kills = 0;
      a.deaths = 0;
      a.totalDamage = 0;
      a.headshotKills = 0;
      a.roundsPlayed = 0;
      a.roundDamage = 0;
      a.roundDamageTaken = 0;
      a.roundKills = 0;
      a.roundHits = 0;
      a._roundStartKills = 0;
      a.inventory.primary = null;
      a.inventory.pistol = null;
      a.inventory.grenades = [];
      a.armor = 0;
      a.hasHelmet = false;
      a.hasDefuseKit = false;
      a.roundBuySnapshot = [];
      a.lastBuyList = [];
      a.roundPurchases = [];
    }
    this.startNewRound(true);
  }

  startNewRound(isFirstRound = false) {
    const g = this.game;
    const map = g && g.currentMap;
    if (!map) return;
    this.roundNumber++;
    this.phase = 'FREEZE';
    this.timer = map.mode === GAME_MODES.ELIMINATION ? 2.5 : ROUND_TIMING.FREEZE_TIME;
    this.buyTimeLeft = 45;
    this.bombPlanted = false;
    this.bombTimer = 0;
    this.bombSiteId = null;
    this.bombBeepAccum = 0;
    this.winnerTeam = null;
    this.endReason = '';
    this.roundPlanter = null;
    this.roundDefuser = null;
    this._bombExploded = false;
    this._roundKillRecorded.clear();
    this.combatLog.clear();
    this.lastRoundSummary = null;

    g.sound?.cancelWeaponSfx?.();
    g._cancelPlayerAds?.(true);
    g.world.clearRoundObjects();
    g.resetDestructibles?.();

    // Spawn floor weapons in fy_iceworld
    if (map.floorWeapons && map.floorWeapons.length > 0) {
      for (const fw of map.floorWeapons) {
        g.world.spawnDroppedWeapon(fw.weaponId, { x: fw.x, y: fw.y, z: fw.z, clone() { return { x: fw.x, y: fw.y, z: fw.z }; } }, null, null, true);
      }
    }

    // Reset all actors to team spawn points & clear per-round combat counters (increment cumulative roundsPlayed)
    for (const a of g.actors) {
      a.totalDamage = a.totalDamage || 0;
      a.headshotKills = a.headshotKills || 0;
      a.roundsPlayed = (a.roundsPlayed || 0) + 1;
      a.roundDamage = 0;
      a.roundDamageTaken = 0;
      a.roundKills = 0;
      a.roundHits = 0;
      a._roundStartKills = a.kills || 0;
    }

    const tActors = g.actors.filter(a => a.team === TEAMS.T);
    const ctActors = g.actors.filter(a => a.team === TEAMS.CT);

    if (map.spawns && Array.isArray(map.spawns.T) && map.spawns.T.length > 0) {
      tActors.forEach((a, i) => {
        const sp = map.spawns.T[i % map.spawns.T.length];
        const keepGear = !isFirstRound && a.alive && map.mode === GAME_MODES.BOMB;
        a.resetForRound(sp, keepGear);
      });
    }
    if (map.spawns && Array.isArray(map.spawns.CT) && map.spawns.CT.length > 0) {
      ctActors.forEach((a, i) => {
        const sp = map.spawns.CT[i % map.spawns.CT.length];
        const keepGear = !isFirstRound && a.alive && map.mode === GAME_MODES.BOMB;
        a.resetForRound(sp, keepGear);
      });
    }

    // Clear all physics/ADS/recoil transient fields after spawn reset so zero stale state leaks across rounds!
    for (const a of g.actors) {
      a.recoilHeat = 0;
      a._lastHeatShotTime = -1;
      a.zoomTime = 0;
      a._lastZoomLevel = 0;
      a._crouchBlend = 0;
      a.adsActive = false;
      a.adsBlend = 0;
      a.adsTime = 0;
      if (a.punchAngle) {
        a.punchAngle.x = 0;
        a.punchAngle.y = 0;
        a.punchAngle._vx = 0;
        a.punchAngle._vy = 0;
        a.punchAngle._peakHold = 0;
      }
    }

    // Assign C4 to one Terrorist in Bomb Defusal mode
    if (map.mode === GAME_MODES.BOMB && tActors.length > 0) {
      // Give player a higher chance (45%) or random T bot
      const playerIsT = g.player && g.player.team === TEAMS.T;
      const carrier = (playerIsT && Math.random() < 0.45)
        ? g.player
        : tActors[Math.floor(Math.random() * tActors.length)];
      carrier.giveWeapon('c4', false);
      carrier.updateWeaponVisual();
      if (carrier === g.player) {
        g.ui.showCenterNotice('你携带了 C4 炸弹，前往 A 或 B 包点按 [5] 埋包！', 4.0);
      }
    }

    // Pick a coordinated T attack site for this round & assign bot roles + bot buying
    const roundTargetSite = Math.random() < 0.52 ? 'A' : 'B';
    let tIdx = 0, ctIdx = 0;
    for (const bot of g.bots) {
      bot.buyForRound(map.mode, g);
      if (bot.actor.team === TEAMS.T) bot.assignRoundRole(tIdx++, map, roundTargetSite);
      else bot.assignRoundRole(ctIdx++, map, roundTargetSite);
    }

    // Equip player viewmodel cleanly, reset FOV (fixes stuck 17° AWP zoom!), clear spectator & buy menu
    g.spectateTarget = null;
    if (g.player) {
      const st = g.player.getActiveWeaponState();
      const def = g.player.getActiveWeaponDef();
      g.viewModel.equip(st.id, st.silenced, def.drawTime);
      g.viewModel.setVisible(!g.thirdPerson);
      g._updateCameraFov(true);
      g.player.roundBuySnapshot = [];
    }
    g.ui.closeBuyMenu(false);

    g.ui.showCenterNotice(`第 ${this.roundNumber} 回合 — 购买准备时间`, 2.5);
    g.ui.updateHud(g);
  }

  update(dt) {
    const g = this.game;
    if (this.phase === 'IDLE' || !g || !g.currentMap || !Number.isFinite(dt) || dt <= 0) return;

    if (this.buyTimeLeft > 0 && this.phase !== 'END') {
      this.buyTimeLeft = Math.max(0, this.buyTimeLeft - dt);
    }

    if (this.phase === 'FREEZE') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.phase = 'LIVE';
        this.timer = g.currentMap.mode === GAME_MODES.ELIMINATION ? ROUND_TIMING.ROUND_TIME_FY : ROUND_TIMING.ROUND_TIME_DE;
        const call = Math.random() < 0.5 ? "OK, let's go!" : 'Go, go, go!';
        g.sound.announce(call, true);
        g.ui.addRadioMessage('Radio', call);
        g.ui.showCenterNotice('战斗开始！', 1.6);
      }
      return;
    }

    if (this.phase === 'LIVE') {
      if (this.bombPlanted) {
        this.bombTimer -= dt;
        // Frame-synced LED blink timer (replaces racy setTimeout!)
        if (g.world.plantedC4 && g.world.plantedC4.ledTimer > 0) {
          g.world.plantedC4.ledTimer -= dt;
          if (g.world.plantedC4.ledTimer <= 0) {
            if (g.world.plantedC4.led) g.world.plantedC4.led.visible = false;
            g.world.plantedC4.light.intensity = 0.2;
          }
        }
        const ratio = Math.max(0, this.bombTimer / ROUND_TIMING.BOMB_TIME);
        const interval = 0.14 + ratio * 0.86;
        this.bombBeepAccum += dt;
        if (this.bombBeepAccum >= interval) {
          this.bombBeepAccum = 0;
          if (g.world.plantedC4) {
            const c4Pos = g.world.plantedC4.pos;
            const dist = c4Pos.distanceTo(g.getListenerPos());
            const pan = g.getSpatialPan(c4Pos);
            g.sound.playC4Beep(dist, pan, this.bombTimer);
            if (g.world.plantedC4.led) g.world.plantedC4.led.visible = true;
            g.world.plantedC4.light.intensity = 3.2;
            g.world.plantedC4.ledTimer = 0.095;
          }
        }

        if (this.bombTimer <= 0) {
          this._explodeC4();
          return;
        }
      } else {
        this.timer -= dt;
        if (this.timer <= 0) {
          // Time expired -> CT wins in bomb mode; draw/CT win in elimination
          if (g.currentMap.mode === GAME_MODES.BOMB) {
            this.endRound(TEAMS.CT, '目标已保全 — 反恐精英获胜！', 'Counter-Terrorists win!', ECONOMY.WIN_TIME);
          } else {
            const tAlive = g.actors.filter(a => a.team === TEAMS.T && a.alive).length;
            const ctAlive = g.actors.filter(a => a.team === TEAMS.CT && a.alive).length;
            const win = ctAlive >= tAlive ? TEAMS.CT : TEAMS.T;
            this.endRound(win, '回合时间耗尽！', win === TEAMS.CT ? 'Counter-Terrorists win!' : 'Terrorists win!', ECONOMY.WIN_ELIM);
          }
          return;
        }
      }

      // Check elimination victory conditions (only if BOTH teams exist — prevents solo practice bot_kick 5s loop!)
      const hasT  = g.actors.some(a => a.team === TEAMS.T);
      const hasCT = g.actors.some(a => a.team === TEAMS.CT);
      if (hasT && hasCT) {
        const tAlive = g.actors.filter(a => a.team === TEAMS.T && a.alive).length;
        const ctAlive = g.actors.filter(a => a.team === TEAMS.CT && a.alive).length;

        if (ctAlive === 0 && tAlive > 0) {
          this.endRound(TEAMS.T, '反恐精英全员阵亡 — 匪徒获胜！', 'Terrorists win!', ECONOMY.WIN_ELIM);
        } else if (tAlive === 0 && !this.bombPlanted) {
          this.endRound(TEAMS.CT, '匪徒全员阵亡 — 反恐精英获胜！', 'Counter-Terrorists win!', ECONOMY.WIN_ELIM);
        } else if (tAlive === 0 && ctAlive === 0 && this.bombPlanted) {
          // Both eliminated with bomb ticking: stays live until explosion!
        }
      } else if (g.actors.length > 0 && !this.bombPlanted && !g.actors.some(a => a.alive)) {
        // Solo bot_kick safeguard: if the lone player dies (kill / self-HE), restart cleanly instead of soft-locking dead
        const soloWin = hasT ? TEAMS.CT : TEAMS.T;
        this.endRound(soloWin, '训练回合结束 — 即将重新复活！', null, ECONOMY.WIN_ELIM);
      }
      return;
    }

    if (this.phase === 'END') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.startNewRound(false);
      }
    }
  }

  onBombPlanted(planter, site) {
    const g = this.game;
    this.bombPlanted = true;
    this.bombTimer = ROUND_TIMING.BOMB_TIME;
    this.bombSiteId = site.id;
    this.bombBeepAccum = 0;
    this.roundPlanter = planter;

    planter.inventory.hasC4 = false;
    planter.planting = false;
    planter.plantProgress = 0;
    planter.adsActive = false;
    planter.adsBlend = 0;
    planter.adsTime = 0;
    planter.money = Math.min(ECONOMY.MAX_MONEY, planter.money + ECONOMY.PLANT_BONUS_PLAYER);
    planter.switchSlot(planter.getBestFallbackSlot(5), g.elapsedTime);
    planter.updateWeaponVisual();
    if (planter === g.player) {
      g._cancelPlayerAds?.(true);
      const st = planter.getActiveWeaponState();
      g.viewModel.equip(st.id, st.silenced, planter.getActiveWeaponDef().drawTime);
      g.viewModel.setVisible(!g.thirdPerson);
      g._updateCameraFov?.(true);
      g.ui.showMoneyDelta(ECONOMY.PLANT_BONUS_PLAYER);
    }

    g.world.plantC4(planter.pos, site.id);
    g.sound.announce('The bomb has been planted.', true);
    g.ui.showCenterNotice(`C4 炸弹已在 ${site.id} 包点安放！`, 3.5);
    g.ui.addRadioMessage('System', `C4 已在 ${site.label} 引爆倒计时 (${ROUND_TIMING.BOMB_TIME}s)`);
  }

  onBombDefused(defuser) {
    const g = this.game;
    this.bombPlanted = false;
    this.roundDefuser = defuser;
    defuser.defusing = false;
    defuser.defuseProgress = 0;
    defuser.money = Math.min(ECONOMY.MAX_MONEY, defuser.money + ECONOMY.DEFUSE_BONUS_PLAYER);
    if (defuser === g.player) {
      g.ui.showMoneyDelta(ECONOMY.DEFUSE_BONUS_PLAYER);
    }
    g.world.removePlantedC4();
    g.sound.announce('The bomb has been defused. Counter-Terrorists win!', true);
    this.endRound(TEAMS.CT, `C4 已被 ${defuser.name} 成功拆除 — 反恐精英获胜！`, null, ECONOMY.WIN_DEFUSE);
  }

  _explodeC4() {
    const g = this.game;
    const c4Pos = g.world.plantedC4 ? g.world.plantedC4.pos.clone() : null;
    this.bombPlanted = false;
    this._bombExploded = true;
    g.world.removePlantedC4();
    g.sound.playExplosion(0, 0, true);
    if (c4Pos) {
      g.world._spawnExplosionVisual(c4Pos);
      g.damageDestructiblesInRadius?.(c4Pos, 18.0, 420);
      // Huge C4 blast kills anyone nearby
      for (const a of g.actors) {
        if (!a.alive) continue;
        const d = a.pos.distanceTo(c4Pos);
        if (d < 24) {
          const dmg = Math.round((1 - d / 24) * 260);
          if (dmg > 0) g.applyDamage(null, a, dmg, 'C4', false, false);
        }
      }
    }
    this.endRound(TEAMS.T, '目标已被摧毁 — 匪徒获胜！', 'Terrorists win!', ECONOMY.WIN_BOMB);
  }

  endRound(winnerTeam, bannerText, voiceLine, winReward) {
    if (this.phase === 'END') return;
    const g = this.game;
    this.phase = 'END';
    this.timer = ROUND_TIMING.END_DELAY;
    this.winnerTeam = winnerTeam;
    this.endReason = bannerText;
    this.scores[winnerTeam]++;

    const loserTeam = winnerTeam === TEAMS.T ? TEAMS.CT : TEAMS.T;
    this.lossStreak[winnerTeam] = 0;
    this.lossStreak[loserTeam] = Math.min(5, (this.lossStreak[loserTeam] || 0) + 1);
    const lossReward = this.getLossBonus(loserTeam);

    // Distribute authentic CS round-end economy rewards (saving T on timeout earns $0!)
    const isTimeWin = winReward === ECONOMY.WIN_TIME;
    for (const a of g.actors) {
      let bonus = a.team === winnerTeam ? winReward : lossReward;
      if (isTimeWin && a.team === TEAMS.T && a.alive) {
        bonus = 0; // Classic CS 1.6 rule: surviving T who failed to plant on timeout gets $0!
      } else if (a.team === TEAMS.T && winnerTeam === TEAMS.CT && this.bombSiteId) {
        bonus += ECONOMY.PLANT_BONUS_TEAM;
      }
      a.money = Math.min(ECONOMY.MAX_MONEY, a.money + bonus);
      if (a === g.player && bonus > 0) {
        g.ui.showMoneyDelta(bonus);
      }
    }

    const summary = this.getRoundMvpSummary(winnerTeam);
    this.lastRoundSummary = summary;

    if (voiceLine) g.sound.announce(voiceLine, true);
    if (g.ui && typeof g.ui.showRoundBanner === 'function') {
      g.ui.showRoundBanner(winnerTeam, bannerText, summary);
    } else if (g.ui && typeof g.ui.showCenterNotice === 'function') {
      g.ui.showCenterNotice(bannerText, ROUND_TIMING.END_DELAY - 0.3);
    }
  }
}

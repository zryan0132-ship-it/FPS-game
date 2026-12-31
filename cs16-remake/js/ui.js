// Counter-Strike 1.6 Authentic VGUI, HUD, Radar, Buy Menu, Scoreboard & Console Controller
import { TEAMS, WEAPONS, BUY_CATEGORIES, CLASS_MODELS, ECONOMY } from './constants.js';
import { isPointInZone, getCrosshairRecoilOffset, getCrosshairRecoveryState } from './physics.js';

const CONSOLE_COMMANDS = [
  'help', 'changelevel de_dust2', 'changelevel fy_iceworld',
  'mp_restartgame 1', 'cl_showfps ', 'thirdperson', 'firstperson',
  'cl_dynamiccrosshair ', 'cl_crosshair_recoil ', 'cl_crosshair_dot ', 'cl_ads_toggle ', 'cl_crosshair_size ', 'bot_add', 'bot_kick',
  'sv_cheats 1', 'impulse 101', 'god', 'noclip', 'setpos ', 'setang ', 'kill', 'sensitivity '
];

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class UIManager {
  constructor(game) {
    this.game = game;
    this.buyMenuOpen = false;
    this.buyCategory = null; // null = root category list, or category object
    this.teamMenuOpen = false;
    this.classMenuTeam = null;
    this.scoreboardOpen = false;
    this.consoleOpen = false;
    this.mainMenuOpen = true;
    this.controlsOpen = false;

    this.noticeTimer = 0;
    this._noticeIsWeapon = false;
    this.roundBannerTimer = 0;
    this.damageFlash = 0;
    this.damageDirTimer = 0;
    this.damageSourcePos = null;
    this.hitmarkerTimer = 0;
    this.hitmarkerDuration = 0.16;
    this.moneyDeltaTimer = 0;
    this.crosshairColor = '#3cff3c';
    this.crosshairSpreadPx = 6;
    this.dynamicCrosshair = true;      // cl_dynamiccrosshair 1
    this.followRecoil = false;         // cl_crosshair_recoil 0/1 (CS2 Follow-Recoil)
    this.crosshairDot = false;         // cl_crosshair_dot 0/1
    this.xhRecoilX = 0;
    this.xhRecoilY = 0;
    this.crosshairSizeMode = 'medium'; // small (7px), medium (10px), large (13px)
    this.crosshairLineLen = 10;

    this.killfeedItems = [];
    this.radioMessages = [];
    this.roundKillCards = [];
    this._lastRoundNumber = -1;
    this._lastRoundPhase = '';
    this.radarNoiseRadius = 0;
    this.radarNoiseAlpha = 0;
    this.radarNoisePulses = [];
    this._lastSlotHtml = '';
    this._lastDamageReportHtml = '';
    this._hudCache = Object.create(null);
    this._radarTimer = 0;
    this._scoreboardTimer = 0;
    this._consoleHistory = [];
    this._consoleHistoryIdx = -1;
    this._consoleMaxLines = 200;

    this._cacheDom();
    this._bindEvents();
    this.logConsole('Counter-Strike 1.6 (GoldSrc WebGL Remake) 已就绪。输入 help 查看控制台指令（支持 ↑/↓ 历史与 Tab 补全）。');
  }

  _cacheDom() {
    const $ = id => document.getElementById(id);
    this.el = {
      // Overlays & Menus
      mainMenu: $('main-menu'),
      btnResume: $('btn-resume'),
      btnStartMatch: $('btn-start-match'),
      btnOpenControls: $('btn-open-controls'),
      btnCloseControls: $('btn-close-controls'),
      controlsModal: $('controls-modal'),
      selMap: $('sel-map'),
      selBots: $('sel-bots'),
      selDiff: $('sel-diff'),
      inpName: $('inp-player-name'),
      inpSens: $('inp-sens'),
      lblSens: $('lbl-sens'),
      inpVol: $('inp-vol'),
      lblVol: $('lbl-vol'),
      selXhair: $('sel-xhair'),
      selXhairSize: $('sel-xhair-size'),
      chkDynamicXhair: $('chk-dynamic-xhair'),
      chkRecoilXhair: $('chk-recoil-xhair'),
      chkDotXhair: $('chk-dot-xhair'),
      chkAdsToggle: $('chk-ads-toggle'),
      btnImportCstrike: $('btn-import-cstrike'),
      inpCstrikeFolder: $('inp-cstrike-folder'),
      lblCstrikeStatus: $('lbl-cstrike-status'),

      teamMenu: $('team-menu'),
      classMenu: $('class-menu'),
      classList: $('class-list'),
      classTitle: $('class-title'),

      buyMenu: $('buy-menu'),
      buyTitle: $('buy-title'),
      buyMoney: $('buy-money'),
      buyList: $('buy-list'),
      buyPreview: $('buy-preview'),

      scoreboard: $('scoreboard'),
      sbMap: $('sb-map'),
      sbCtScore: $('sb-ct-score'),
      sbTScore: $('sb-t-score'),
      sbCtBody: $('sb-ct-body'),
      sbTBody: $('sb-t-body'),

      consoleModal: $('console-modal'),
      btnCloseConsole: $('btn-close-console'),
      consoleLog: $('console-log'),
      consoleInput: $('console-input'),

      // HUD
      hud: $('hud'),
      radarCanvas: $('radar-canvas'),
      callout: $('radar-callout'),
      killfeed: $('killfeed'),
      radioBox: $('radio-box'),
      roundBanner: $('round-banner'),
      damageReport: $('damage-report'),
      killCards: $('kill-cards'),
      centerNotice: $('center-notice'),
      actionBarWrap: $('action-bar-wrap'),
      actionBarLabel: $('action-bar-label'),
      actionBarFill: $('action-bar-fill'),
      interactHint: $('interact-hint'),
      spectateBanner: $('spectate-banner'),

      hudHp: $('hud-hp'),
      hudHpBar: $('hud-hp-bar'),
      hudArmor: $('hud-armor'),
      hudArmorBar: $('hud-armor-bar'),
      hudHelmetIcon: $('hud-helmet-icon'),
      hudBuyIcon: $('hud-buy-icon'),
      hudBombIcon: $('hud-bomb-icon'),
      hudDefuseIcon: $('hud-defuse-icon'),
      hudClock: $('hud-clock'),
      hudScoreT: $('hud-score-t'),
      hudScoreCt: $('hud-score-ct'),
      hudRoundLabel: $('hud-round-label'),
      hudMoney: $('hud-money'),
      hudMoneyDelta: $('hud-money-delta'),
      hudAmmoClip: $('hud-ammo-clip'),
      hudAmmoReserve: $('hud-ammo-reserve'),
      hudReloadBar: $('hud-reload-bar'),
      hudReloadFill: $('hud-reload-fill'),
      hudWeaponName: $('hud-weapon-name'),
      hudFireMode: $('hud-fire-mode'),
      weaponSlots: $('weapon-slots'),

      crosshair: $('crosshair'),
      xhTop: $('xh-top'),
      xhBottom: $('xh-bottom'),
      xhLeft: $('xh-left'),
      xhRight: $('xh-right'),
      xhDot: $('xh-dot'),
      hitmarker: $('hitmarker'),
      damageDir: $('damage-dir'),
      scopeOverlay: $('scope-overlay'),
      smokeOverlay: $('smoke-overlay'),
      flashOverlay: $('flash-overlay'),
      damageOverlay: $('damage-overlay'),
      clickToLock: $('click-to-lock'),
      hudFps: $('hud-fps')
    };

    this.radarCtx = this.el.radarCanvas.getContext('2d');
  }

  _bindEvents() {
    this.el.inpSens.addEventListener('input', () => {
      const v = parseFloat(this.el.inpSens.value);
      this.el.lblSens.textContent = v.toFixed(1);
      this.game.sensitivity = v * 0.0022;
    });
    this.el.inpVol.addEventListener('input', () => {
      const v = parseFloat(this.el.inpVol.value);
      this.el.lblVol.textContent = Math.round(v * 100) + '%';
      this.game.sound.setVolume(v);
    });
    this.el.selXhair.addEventListener('change', () => {
      this.setCrosshairColor(this.el.selXhair.value);
    });
    if (this.el.selXhairSize) {
      this.el.selXhairSize.addEventListener('change', () => {
        this.setCrosshairSize(this.el.selXhairSize.value);
      });
    }
    if (this.el.chkDynamicXhair) {
      this.el.chkDynamicXhair.addEventListener('change', () => {
        this.dynamicCrosshair = this.el.chkDynamicXhair.checked;
      });
    }
    if (this.el.chkRecoilXhair) {
      this.el.chkRecoilXhair.addEventListener('change', () => {
        this.followRecoil = this.el.chkRecoilXhair.checked;
      });
    }
    if (this.el.chkDotXhair) {
      this.el.chkDotXhair.addEventListener('change', () => {
        this.setCrosshairDot(this.el.chkDotXhair.checked);
      });
    }
    if (this.el.chkAdsToggle) {
      this.el.chkAdsToggle.addEventListener('change', () => {
        this.game.adsToggleMode = this.el.chkAdsToggle.checked;
        if (!this.game.adsToggleMode) this.game._adsToggleActive = false;
      });
    }
    if (this.el.btnImportCstrike && this.el.inpCstrikeFolder) {
      this.el.btnImportCstrike.addEventListener('click', () => {
        this.el.inpCstrikeFolder.click();
      });
      this.el.inpCstrikeFolder.addEventListener('change', async (e) => {
        const files = e.target.files;
        if (!files || !files.length) return;
        this.el.lblCstrikeStatus.textContent = '正在解析原版 MDL / WAD3 / WAV 资源...';
        const res = await this.game.packLoader.importFileList(files);
        this.el.lblCstrikeStatus.textContent = `已加载: 武器MDL(${res.weaponMdls}) 人物MDL(${res.playerMdls}) 音效(${res.wavs}) WAD(${res.wadTextures})`;
      });
    }

    this.el.btnStartMatch.addEventListener('click', () => {
      const map = this.el.selMap.value;
      const botsPerTeam = parseInt(this.el.selBots.value, 10);
      const diff = this.el.selDiff.value;
      const playerName = (this.el.inpName.value || 'Player').trim().slice(0, 16);
      this.game.sound.init();
      this.game.startNewMatch({ map, botsPerTeam, difficulty: diff, playerName });
      this.closeMainMenu();
      this.openTeamMenu();
    });

    this.el.btnResume.addEventListener('click', () => {
      if (this.game.matchActive) {
        this.closeMainMenu();
        this.game.requestPointerLock();
      }
    });

    this.el.btnOpenControls.addEventListener('click', () => {
      if (this.consoleOpen) this.toggleConsole(false);
      this.controlsOpen = true;
      this.el.controlsModal.classList.remove('hidden');
    });
    this.el.btnCloseControls.addEventListener('click', () => {
      this.controlsOpen = false;
      this.el.controlsModal.classList.add('hidden');
    });
    if (this.el.btnCloseConsole) {
      this.el.btnCloseConsole.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleConsole(false);
      });
    }

    // Team buttons
    document.querySelectorAll('[data-team-choice]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.handleTeamKey(btn.getAttribute('data-team-choice'));
      });
    });

    // Click to resume pointer lock (use mousedown + stopPropagation to avoid duplicate window mousedown lock calls!)
    this.el.clickToLock.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (!this.isAnyOverlayOpen()) {
        this.game.sound.init();
        this.game.requestPointerLock();
      }
    });

    // Console command input (with ↑/↓ history & Tab autocomplete!)
    this.el.consoleInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const cmd = this.el.consoleInput.value.trim();
        this.el.consoleInput.value = '';
        if (cmd) {
          if (this._consoleHistory[this._consoleHistory.length - 1] !== cmd) {
            this._consoleHistory.push(cmd);
            if (this._consoleHistory.length > 50) this._consoleHistory.shift();
          }
          this._consoleHistoryIdx = this._consoleHistory.length;
          this.game.execConsoleCommand(cmd);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this._consoleHistory.length > 0) {
          this._consoleHistoryIdx = Math.max(0, this._consoleHistoryIdx - 1);
          this.el.consoleInput.value = this._consoleHistory[this._consoleHistoryIdx] || '';
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this._consoleHistory.length > 0) {
          this._consoleHistoryIdx = Math.min(this._consoleHistory.length, this._consoleHistoryIdx + 1);
          this.el.consoleInput.value = this._consoleHistory[this._consoleHistoryIdx] || '';
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const prefix = this.el.consoleInput.value.trim().toLowerCase();
        if (prefix) {
          const match = CONSOLE_COMMANDS.find(c => c.toLowerCase().startsWith(prefix));
          if (match) this.el.consoleInput.value = match;
        }
      } else if (e.key === 'Escape' || e.code === 'Backquote') {
        e.preventDefault();
        this.toggleConsole(false);
      }
    });
  }

  isAnyOverlayOpen() {
    return this.mainMenuOpen || this.buyMenuOpen || this.teamMenuOpen ||
           !!this.classMenuTeam || this.consoleOpen || this.controlsOpen;
  }

  _setText(key, el, val) {
    if (!el) return;
    const str = String(val);
    if (this._hudCache[key] !== str) {
      this._hudCache[key] = str;
      el.textContent = str;
    }
  }

  _setHtml(key, el, html) {
    if (!el) return;
    if (this._hudCache[key] !== html) {
      this._hudCache[key] = html;
      el.innerHTML = html;
    }
  }

  _setClass(key, el, cls, flag) {
    if (!el) return;
    const b = !!flag;
    if (this._hudCache[key] !== b) {
      this._hudCache[key] = b;
      el.classList.toggle(cls, b);
    }
  }

  _setStyle(key, el, prop, val) {
    if (!el) return;
    if (this._hudCache[key] !== val) {
      this._hudCache[key] = val;
      el.style[prop] = val;
    }
  }

  setCrosshairColor(hex) {
    this.crosshairColor = hex;
    [this.el.xhTop, this.el.xhBottom, this.el.xhLeft, this.el.xhRight, this.el.xhDot].forEach(el => {
      if (el) el.style.background = hex;
    });
  }

  setCrosshairDot(enabled) {
    this.crosshairDot = !!enabled;
    if (this.el.xhDot) this.el.xhDot.classList.toggle('hidden', !this.crosshairDot);
    if (this.el.chkDotXhair) this.el.chkDotXhair.checked = this.crosshairDot;
  }

  setCrosshairSize(mode) {
    const map = { small: 7, medium: 10, large: 13 };
    if (!map[mode]) return;
    this.crosshairSizeMode = mode;
    this.crosshairLineLen = map[mode];
    this.el.xhTop.style.height = this.crosshairLineLen + 'px';
    this.el.xhBottom.style.height = this.crosshairLineLen + 'px';
    this.el.xhLeft.style.width = this.crosshairLineLen + 'px';
    this.el.xhRight.style.width = this.crosshairLineLen + 'px';
  }

  openMainMenu() {
    this.mainMenuOpen = true;
    this.closeBuyMenu(false);
    this.closeTeamMenu();
    this.game._clearInputState?.();
    this.el.mainMenu.classList.remove('hidden');
    this.el.btnResume.classList.toggle('hidden', !this.game.matchActive);
    this.el.clickToLock.classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeMainMenu() {
    this.mainMenuOpen = false;
    this.el.mainMenu.classList.add('hidden');
  }

  openTeamMenu() {
    this.closeBuyMenu(false);
    this.game._clearInputState?.();
    this.teamMenuOpen = true;
    this.classMenuTeam = null;
    this.el.teamMenu.classList.remove('hidden');
    this.el.classMenu.classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeTeamMenu() {
    this.teamMenuOpen = false;
    this.classMenuTeam = null;
    this.el.teamMenu.classList.add('hidden');
    this.el.classMenu.classList.add('hidden');
  }

  handleTeamKey(key) {
    if (this.teamMenuOpen) {
      let chosen = null;
      if (key === '1') chosen = TEAMS.T;
      else if (key === '2') chosen = TEAMS.CT;
      else if (key === '5') chosen = Math.random() < 0.5 ? TEAMS.T : TEAMS.CT;
      if (chosen) {
        this.teamMenuOpen = false;
        this.el.teamMenu.classList.add('hidden');
        this._openClassMenu(chosen);
      }
      return true;
    }
    if (this.classMenuTeam) {
      const idx = parseInt(key, 10) - 1;
      if (idx >= 0 && idx < 4) {
        const team = this.classMenuTeam;
        this.closeTeamMenu();
        this.game.joinTeam(team, idx);
        this.game.requestPointerLock();
        return true;
      }
    }
    return false;
  }

  _openClassMenu(team) {
    this.classMenuTeam = team;
    this.el.classTitle.textContent = team === TEAMS.T
      ? '选择匪徒兵种 (Select Terrorist Appearance)'
      : '选择反恐精英兵种 (Select Counter-Terrorist Appearance)';
    this.el.classList.innerHTML = '';
    const list = CLASS_MODELS[team];
    list.forEach((cls, i) => {
      const btn = document.createElement('button');
      btn.className = 'vgui-btn vgui-choice';
      btn.innerHTML = `<span class="key-badge">${cls.key}</span><div><div class="choice-name">${cls.name}</div><div class="choice-desc">${cls.desc}</div></div>`;
      btn.addEventListener('click', () => this.handleTeamKey(String(i + 1)));
      this.el.classList.appendChild(btn);
    });
    this.el.classMenu.classList.remove('hidden');
  }

  // =========================================================================
  // Authentic CS 1.6 B-Key Buy Menu
  // =========================================================================
  toggleBuyMenu() {
    if (!this.game.player || !this.game.player.alive) return;
    if (this.buyMenuOpen) {
      this.closeBuyMenu(true);
      return;
    }
    if (!this.game.canPlayerBuy()) {
      this.showCenterNotice('你必须在出生点购买区且在购买时间内才能买枪！', 2.0);
      return;
    }
    this.buyMenuOpen = true;
    this.buyCategory = null;
    if (this.game._clearInputState) this.game._clearInputState();
    this.el.buyMenu.classList.remove('hidden');
    this.el.clickToLock.classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    this._renderBuyMenu();
  }

  closeBuyMenu(relock = true) {
    if (!this.buyMenuOpen) return;
    this.buyMenuOpen = false;
    this.buyCategory = null;
    this.el.buyMenu.classList.add('hidden');
    if (relock && !this.isAnyOverlayOpen()) {
      this.game.requestPointerLock();
    }
  }

  handleBuyKey(key) {
    if (!this.buyMenuOpen) return false;
    if (key === 'Backspace') {
      if (this.game.refundLastPurchase?.(this.game.player)) {
        this._renderBuyMenu();
      }
      return true;
    }
    if (key === '0' || key === 'Escape') {
      if (this.buyCategory) {
        this.buyCategory = null;
        this._renderBuyMenu();
      } else {
        this.closeBuyMenu(true);
      }
      return true;
    }
    if (!this.game.canPlayerBuy()) {
      this.showCenterNotice('不在购买区或购买时间已结束！', 1.4);
      this.closeBuyMenu(true);
      return true;
    }
    if (!this.buyCategory) {
      const cat = BUY_CATEGORIES.find(c => c.key === key);
      if (cat) {
        this.buyCategory = cat;
        this._renderBuyMenu();
        this.game.sound.playClick(0, 1100, 0.16);
        return true;
      }
      if (key === '6' || key === '7') {
        // Classic primary/secondary ammo refill
        this.game.player.refillAmmo();
        this.game.sound.playBuy();
        this.closeBuyMenu(true);
        return true;
      }
    } else {
      const team = this.game.player.team;
      const item = this.buyCategory.items.find(it => it.key === key && (it.team === 'BOTH' || it.team === team));
      if (item) {
        this._executeBuyItem(item);
        return true;
      }
    }
    return false;
  }

  _getItemBuyState(p, item, def) {
    let price = def ? def.price : item.price;
    let owned = false;
    let ownedLabel = '已拥有';

    if (item.equipId === 'kevlar') {
      owned = p.armor >= 100;
    } else if (item.equipId === 'helmet') {
      owned = p.armor >= 100 && p.hasHelmet;
      if (!owned && p.armor >= 100 && !p.hasHelmet) {
        price = ECONOMY.HELMET_UPGRADE;
      }
    } else if (item.equipId === 'defuse') {
      owned = p.hasDefuseKit;
    } else if (def) {
      if (def.slot === 1 && p.inventory.primary?.id === item.weaponId) {
        owned = true;
      } else if (def.slot === 2 && p.inventory.pistol?.id === item.weaponId) {
        owned = true;
      } else if (def.slot === 4) {
        const cnt = p.inventory.grenades.filter(g => g === item.weaponId).length;
        const maxCarry = def.maxCarry || 1;
        if (cnt >= maxCarry) {
          owned = true;
          ownedLabel = maxCarry > 1 ? `已满(${cnt}/${maxCarry})` : '已拥有';
        } else if (cnt > 0) {
          ownedLabel = `${cnt}/${maxCarry}`;
        }
      }
    }
    return { price, owned, ownedLabel };
  }

  _executeBuyItem(item) {
    if (!this.game.canPlayerBuy()) {
      this.showCenterNotice('不在购买区或购买时间已结束！', 1.4);
      this.closeBuyMenu(true);
      return;
    }
    const ok = item.weaponId
      ? this.game.buyWeapon(this.game.player, item.weaponId)
      : this.game.buyEquipment(this.game.player, item.equipId);
    // Keep Equipment/Grenades menu (cat 8) open for rapid multi-buy (armor + nades + defuse kit)!
    if (ok && (!this.buyCategory || this.buyCategory.key !== '8')) {
      this.closeBuyMenu(true);
    } else {
      this._renderBuyMenu();
    }
  }

  _getPurchaseLabel(rec) {
    if (!rec) return '';
    if (rec.weaponId && WEAPONS[rec.weaponId]) return WEAPONS[rec.weaponId].displayName;
    if (rec.equipId === 'kevlar') return '防弹衣 (Kevlar)';
    if (rec.equipId === 'helmet') return '头盔 + 防弹衣';
    if (rec.equipId === 'defuse') return '拆弹器 (Defuse Kit)';
    return rec.weaponId || rec.equipId || '装备';
  }

  _appendRefundLastButton(p) {
    const lastRef = this.game.getRefundablePurchase?.(p);
    if (!lastRef) return;
    const btn = document.createElement('button');
    btn.id = 'btn-buy-refund-last';
    btn.className = 'vgui-btn buy-item buy-refund';
    btn.innerHTML = `<span class="key-badge">⌫</span><span class="item-label">退还上一件: ${escapeHtml(this._getPurchaseLabel(lastRef.rec))}</span><span class="item-price">+$${lastRef.rec.price}</span>`;
    btn.addEventListener('click', () => {
      if (this.game.refundLastPurchase?.(p)) {
        this._renderBuyMenu();
      }
    });
    this.el.buyList.appendChild(btn);
  }

  _renderBuyMenu() {
    const p = this.game.player;
    this.el.buyMoney.textContent = `$ ${p.money}`;
    this.el.buyList.innerHTML = '';

    if (!this.buyCategory) {
      this.el.buyTitle.textContent = '购买菜单 (Buy Menu — 数字热键购买 / Backspace 退还)';
      BUY_CATEGORIES.forEach(cat => {
        const btn = document.createElement('button');
        btn.className = 'vgui-btn buy-item';
        btn.innerHTML = `<span class="key-badge">${cat.key}</span><span>${cat.label}</span>`;
        btn.addEventListener('click', () => this.handleBuyKey(cat.key));
        this.el.buyList.appendChild(btn);
      });
      this._appendRefundLastButton(p);
      // Classic Ammo + Autobuy/Rebuy buttons (all guarded by canPlayerBuy!)
      const extras = [
        { k: '6', label: '补满弹药 (Refill All Ammo — Free)', fn: () => this.handleBuyKey('6') },
        { k: 'F1', label: '自动购买全套装备 (Autobuy)', fn: () => { if (this.game.canPlayerBuy()) this.game.autoBuy(p); this.closeBuyMenu(true); } },
        { k: 'F2', label: '重新购买上回合装备 (Rebuy)', fn: () => { if (this.game.canPlayerBuy()) this.game.reBuy(p); this.closeBuyMenu(true); } },
        { k: '0', label: '关闭菜单 (Cancel)', fn: () => this.closeBuyMenu(true) }
      ];
      extras.forEach(ex => {
        const btn = document.createElement('button');
        btn.className = 'vgui-btn buy-item buy-extra';
        btn.innerHTML = `<span class="key-badge">${ex.k}</span><span>${ex.label}</span>`;
        btn.addEventListener('click', ex.fn);
        this.el.buyList.appendChild(btn);
      });
      this.el.buyPreview.innerHTML = `
        <div class="preview-title">CS 1.6 / CS2 购买快捷键提示</div>
        <p>• <b>B → 4 → 2</b>：匪徒 AK-47 ($2500)</p>
        <p>• <b>B → 4 → 3</b>：反恐精英 M4A1 ($3100)</p>
        <p>• <b>B → 4 → 6</b>：重型狙击枪 AWP ($4750)</p>
        <p>• <b>B → 1 → 4</b>：沙漠之鹰 Deagle ($650)</p>
        <p>• <b>B → 8 → 2</b>：防弹衣 + 头盔 ($1000 / 升级 $350)</p>
        <p>• <b>Backspace / 右键物品</b>：购买期 100% 售出退还 (CS2 Refund)</p>
      `;
    } else {
      const catHint = this.buyCategory.key === '8' ? '可连买 · 右键已购项可退还 · 0/Esc 返回' : '右键已购项可退还 · 0/Esc 返回上级';
      this.el.buyTitle.textContent = `${this.buyCategory.label} — ${catHint}`;
      const items = this.buyCategory.items.filter(it => it.team === 'BOTH' || it.team === p.team);
      items.forEach(item => {
        const def = item.weaponId ? WEAPONS[item.weaponId] : null;
        const name = def ? def.displayName : item.name;
        const st = this._getItemBuyState(p, item, def);
        const canAfford = p.money >= st.price;
        const filter = item.weaponId ? { weaponId: item.weaponId } : { equipId: item.equipId };
        const refMatch = this.game.getRefundablePurchase?.(p, filter) || null;

        const btn = document.createElement('button');
        btn.className = 'vgui-btn buy-item'
          + (st.owned ? ' owned' : '')
          + (refMatch ? ' refundable' : '')
          + (!canAfford && !st.owned ? ' unaffordable' : '');
        const tagHtml = st.owned ? `<span class="item-owned-tag">${st.ownedLabel}</span>` : '';
        const refHtml = refMatch ? `<span class="item-refund-tag">右键退还 $${refMatch.rec.price}</span>` : '';
        btn.innerHTML = `<span class="key-badge">${item.key}</span><span class="item-label">${name}</span>${tagHtml}${refHtml}<span class="item-price">$${st.price}</span>`;
        btn.addEventListener('mouseenter', () => this._showBuyPreview(item, def, st.price, refMatch));
        btn.addEventListener('click', () => this._executeBuyItem(item));
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.game.refundItem?.(p, filter)) {
            this._renderBuyMenu();
          }
        });
        this.el.buyList.appendChild(btn);
      });
      this._appendRefundLastButton(p);
      const backBtn = document.createElement('button');
      backBtn.className = 'vgui-btn buy-item buy-extra';
      backBtn.innerHTML = `<span class="key-badge">0</span><span>返回主分类 (Back)</span>`;
      backBtn.addEventListener('click', () => this.handleBuyKey('0'));
      this.el.buyList.appendChild(backBtn);

      if (items[0]) {
        const firstDef = items[0].weaponId ? WEAPONS[items[0].weaponId] : null;
        const firstSt = this._getItemBuyState(p, items[0], firstDef);
        const firstFilter = items[0].weaponId ? { weaponId: items[0].weaponId } : { equipId: items[0].equipId };
        const firstRef = this.game.getRefundablePurchase?.(p, firstFilter) || null;
        this._showBuyPreview(items[0], firstDef, firstSt.price, firstRef);
      }
    }
  }

  _showBuyPreview(item, def, dynamicPrice = null, refMatch = null) {
    const showPrice = dynamicPrice != null ? dynamicPrice : (def ? def.price : item.price);
    const refundHint = refMatch
      ? `<div class="preview-note" style="margin-top:8px;border-left-color:#7dff8d;color:#b8ffc0;">右键点击或按 Backspace 可 100% 售出退还 +$${refMatch.rec.price}</div>`
      : '';
    if (def) {
      const dmg = def.pellets ? `${def.damage} x ${def.pellets}` : (def.damage || '-');
      const clip = def.clipSize ? `${def.clipSize} / ${def.maxReserve}` : '1 枚';
      const extra = def.hasSilencer
        ? '[右键] 机瞄 ADS · [V] 装卸消音器'
        : (def.hasScope
          ? '[右键] 狙击开镜 · [V] 切换 2.2x / 4.5x 倍率'
          : (def.hasBurst
            ? '[右键] 机瞄 ADS · [V] 切换三连发'
            : (def.type === 'grenade'
              ? '左键远投 / 双键中抛 / 右键低抛'
              : '[右键] 精准机瞄 ADS · 可击碎木质掩体')));
      this.el.buyPreview.innerHTML = `
        <div class="preview-title">${def.displayName}</div>
        <div class="preview-stat"><span>价格</span><b>$${showPrice}</b></div>
        <div class="preview-stat"><span>基础伤害</span><b>${dmg}</b></div>
        <div class="preview-stat"><span>弹匣容量</span><b>${clip}</b></div>
        <div class="preview-stat"><span>护甲穿透</span><b>${Math.round((def.armorRatio || 0.5) * 100)}%</b></div>
        <div class="preview-stat"><span>击杀奖励</span><b>$${def.killReward}</b></div>
        <div class="preview-note">${extra}</div>
        ${refundHint}
      `;
    } else {
      const isUpgrade = item.equipId === 'helmet' && showPrice === ECONOMY.HELMET_UPGRADE;
      const note = item.equipId === 'defuse'
        ? '将拆弹时间从 10 秒缩短至 5 秒'
        : (isUpgrade ? '已拥有满护甲防弹衣，仅需 $350 补购头盔！' : '大幅减免身体与头部所受枪弹伤害');
      this.el.buyPreview.innerHTML = `
        <div class="preview-title">${item.name}</div>
        <div class="preview-stat"><span>价格</span><b>$${showPrice}</b></div>
        <div class="preview-note">${note}</div>
        ${refundHint}
      `;
    }
  }

  // =========================================================================
  // Scoreboard & Developer Console
  // =========================================================================
  setScoreboard(open) {
    this.scoreboardOpen = open;
    this.el.scoreboard.classList.toggle('hidden', !open);
    if (open) this._renderScoreboard();
  }

  _renderScoreboard() {
    const g = this.game;
    if (!g.currentMap) return;
    this.el.sbMap.textContent = `${g.currentMap.displayName}  |  回合 ${g.round.roundNumber}`;
    this.el.sbCtScore.textContent = g.round.scores.CT;
    this.el.sbTScore.textContent = g.round.scores.T;

    const renderTeam = (team, tbody) => {
      const list = g.actors.filter(a => a.team === team).sort((a, b) => b.kills - a.kills || (b.totalDamage || 0) - (a.totalDamage || 0) || a.deaths - b.deaths);
      tbody.innerHTML = list.map(a => {
        const status = !a.alive ? 'DEAD' : (a.inventory.hasC4 ? 'BOMB' : (a.hasDefuseKit ? 'KIT' : ''));
        const showMoney = g.player && a.team === g.player.team ? `$${a.money}` : '---';
        const selfCls = a.isPlayer ? 'sb-self' : '';
        const deadCls = !a.alive ? 'sb-dead' : '';
        const rounds = Math.max(1, a.roundsPlayed || g.round.roundNumber || 1);
        const totalDmg = (typeof a.totalDamage === 'number') ? a.totalDamage : (a.roundDamage || 0);
        const adr = Math.round(totalDmg / rounds);
        const hsPct = a.kills > 0 ? Math.min(100, Math.round(((a.headshotKills || 0) / a.kills) * 100)) : 0;
        return `<tr class="${selfCls} ${deadCls}">
          <td class="sb-name">${escapeHtml(a.name)}${a.isPlayer ? ' (你)' : ''}</td>
          <td class="sb-status">${status}</td>
          <td class="sb-num">${showMoney}</td>
          <td class="sb-num">${a.kills}</td>
          <td class="sb-num">${a.deaths}</td>
          <td class="sb-num sb-adr">${adr}</td>
          <td class="sb-num sb-hs">${hsPct}%</td>
          <td class="sb-num">${a.ping}</td>
        </tr>`;
      }).join('');
    };

    renderTeam(TEAMS.CT, this.el.sbCtBody);
    renderTeam(TEAMS.T, this.el.sbTBody);
  }

  toggleConsole(forceState = null) {
    this.consoleOpen = forceState !== null ? forceState : !this.consoleOpen;
    if (this.consoleOpen && this.controlsOpen) {
      this.controlsOpen = false;
      this.el.controlsModal.classList.add('hidden');
    }
    this.el.consoleModal.classList.toggle('hidden', !this.consoleOpen);
    if (this.consoleOpen) {
      this.game._clearInputState?.();
      if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => this.el.consoleInput.focus(), 20);
    } else if (!this.isAnyOverlayOpen() && this.game.matchActive) {
      this.game.requestPointerLock();
    }
  }

  logConsole(msg) {
    const line = document.createElement('div');
    line.textContent = `] ${msg}`;
    this.el.consoleLog.appendChild(line);
    while (this.el.consoleLog.childElementCount > this._consoleMaxLines) {
      this.el.consoleLog.removeChild(this.el.consoleLog.firstChild);
    }
    this.el.consoleLog.scrollTop = this.el.consoleLog.scrollHeight;
  }

  // =========================================================================
  // Notices, Killfeed, Radio, Hitmarker, Directional Damage & Smoke Fog
  // =========================================================================
  showCenterNotice(text, duration = 2.6, isWeaponNotice = false) {
    // Keep Round End MVP Banner cleanly unobstructed during END phase; dismiss it on new round notices
    if (this.roundBannerTimer > 0) {
      if (this.game.round && this.game.round.phase === 'END') return;
      this.roundBannerTimer = 0;
      if (this.el.roundBanner) this.el.roundBanner.classList.add('hidden');
    }
    this._noticeIsWeapon = !!isWeaponNotice;
    this.el.centerNotice.textContent = text;
    this.el.centerNotice.classList.remove('hidden');
    this.noticeTimer = duration;
  }

  clearWeaponNotice() {
    if (this._noticeIsWeapon && this.noticeTimer > 0) {
      this.noticeTimer = 0;
      this._noticeIsWeapon = false;
      this.el.centerNotice.classList.add('hidden');
    }
  }

  showRoundBanner(winnerTeam, reason, summary = null, duration = 4.6) {
    const el = this.el.roundBanner;
    if (!el) {
      this.showCenterNotice(reason || (winnerTeam === TEAMS.CT ? '反恐精英获胜！' : '匪徒获胜！'), duration);
      return;
    }
    // Hide plain center notice so banners never double-stack
    this.noticeTimer = 0;
    this.el.centerNotice.classList.add('hidden');

    const isCT = winnerTeam === TEAMS.CT;
    const title = isCT ? '反恐精英获胜 // COUNTER-TERRORISTS WIN' : '匪徒获胜 // TERRORISTS WIN';
    const sub = reason || (summary && summary.reason) || '';
    const mvpName = (summary && summary.mvpName) ? summary.mvpName : '—';
    const mvpKills = (summary && typeof summary.kills === 'number') ? summary.kills : 0;
    const mvpReason = (summary && summary.reason) ? summary.reason : (mvpKills > 0 ? `${mvpKills} 击杀` : '');
    const mvpTag = mvpReason ? ` · ${mvpReason}` : '';
    const pDmg = Math.max(0, Math.round(
      (summary && typeof summary.playerDmgDealt === 'number')
        ? summary.playerDmgDealt
        : (this.game.player && this.game.player.roundDamage ? this.game.player.roundDamage : 0)
    ));
    const pHits = Math.max(0, Math.round(
      (summary && typeof summary.playerHitsDealt === 'number')
        ? summary.playerHitsDealt
        : (this.game.player && this.game.player.roundHits ? this.game.player.roundHits : 0)
    ));

    el.className = isCT ? 'rb-ct' : 'rb-t';
    el.innerHTML = `
      <div class="rb-winner">${escapeHtml(title)}</div>
      <div class="rb-reason">${escapeHtml(sub)}</div>
      <div class="rb-footer">
        <span class="rb-mvp">★ MVP: ${escapeHtml(mvpName)}${escapeHtml(mvpTag)}</span>
        <span class="rb-dmg">本回合输出: ${pDmg} 伤害 (${pHits} 命中)</span>
      </div>
    `;
    el.classList.remove('hidden');
    this.roundBannerTimer = duration;
    this._renderDamageReport(this.game, true);
  }

  _renderDamageReport(g, forceShow = false) {
    const el = this.el.damageReport;
    if (!el || !g || !g.player || !g.round) return;
    const shouldShow = forceShow || !g.player.alive || g.round.phase === 'END' || this.roundBannerTimer > 0;
    if (!shouldShow) {
      if (this._lastDamageReportHtml !== '') {
        this._lastDamageReportHtml = '';
        el.innerHTML = '';
        el.classList.add('hidden');
      }
      return;
    }

    const report = typeof g.round.getPlayerCombatReport === 'function'
      ? g.round.getPlayerCombatReport()
      : [];
    if (!Array.isArray(report) || report.length === 0) {
      if (this._lastDamageReportHtml !== '') {
        this._lastDamageReportHtml = '';
        el.innerHTML = '';
        el.classList.add('hidden');
      }
      return;
    }

    const rowsHtml = report.slice(0, 4).map(entry => {
      const enemyCls = entry.team === TEAMS.CT ? 'ct-name' : 't-name';
      const given = Math.max(0, Math.round(entry.dmgGiven || 0));
      const givenHits = Math.max(0, Math.round(entry.hitsGiven || 0));
      const taken = Math.max(0, Math.round(entry.dmgTaken || 0));
      const takenHits = Math.max(0, Math.round(entry.hitsTaken || 0));
      const tag = entry.killedByPlayer
        ? '<span class="dr-tag dr-tag-kill">击杀</span>'
        : (entry.killedPlayer ? '<span class="dr-tag dr-tag-killer">淘汰你</span>' : '');
      return `<div class="dr-row">
        <span class="dr-enemy ${enemyCls}">${escapeHtml(entry.name)}${tag}</span>
        <span class="dr-col${given > 0 ? '' : ' dr-dim'}">造成 <b class="dr-given">${given}</b> (${givenHits}中)</span>
        <span class="dr-col${taken > 0 ? '' : ' dr-dim'}">受到 <b class="dr-taken">${taken}</b> (${takenHits}中)</span>
      </div>`;
    }).join('');

    const html = `<div class="dr-header"><span>⚔ 本回合战损报告 (COMBAT REPORT)</span><span>造成 / 受到</span></div>${rowsHtml}`;
    if (html !== this._lastDamageReportHtml) {
      this._lastDamageReportHtml = html;
      el.innerHTML = html;
    }
    el.classList.remove('hidden');
  }

  recordPlayerKill(headshot = false) {
    if (!this.el.killCards) return;
    if (this.roundKillCards.length < 6) {
      this.roundKillCards.push({ headshot: !!headshot });
    }
    this._renderKillCards();
  }

  _renderKillCards() {
    const el = this.el.killCards;
    if (!el) return;
    if (this.roundKillCards.length === 0) {
      el.innerHTML = '';
      el.classList.add('hidden');
      el.classList.remove('kc-ace');
      return;
    }
    el.classList.remove('hidden');
    el.classList.toggle('kc-ace', this.roundKillCards.length >= 5);
    el.innerHTML = this.roundKillCards.map(k =>
      `<div class="kill-card${k.headshot ? ' kc-hs' : ''}"><span>${k.headshot ? '☠' : '✦'}</span></div>`
    ).join('');
  }

  resetRoundHud(clearFeed = false) {
    this.clearWeaponNotice();
    this.roundKillCards = [];
    this._renderKillCards();
    this.roundBannerTimer = 0;
    if (this.el.roundBanner) this.el.roundBanner.classList.add('hidden');
    this._lastDamageReportHtml = '';
    if (this.el.damageReport) {
      this.el.damageReport.innerHTML = '';
      this.el.damageReport.classList.add('hidden');
    }
    this.radarNoisePulses = [];
    this.radarNoiseAlpha = 0;
    this.radarNoiseRadius = 0;
    this.setSmokeFog(0);
    if (clearFeed) {
      for (const item of this.killfeedItems) item.el.remove();
      this.killfeedItems = [];
      if (this.el.killfeed) this.el.killfeed.innerHTML = '';
      for (const msg of this.radioMessages) msg.el.remove();
      this.radioMessages = [];
      if (this.el.radioBox) this.el.radioBox.innerHTML = '';
      this.damageFlash = 0;
      this.damageDirTimer = 0;
      this._setStyle('dmgOverlayOp', this.el.damageOverlay, 'opacity', '0');
      this._setStyle('dmgDirOp', this.el.damageDir, 'opacity', '0');
      this._setStyle('flashOp', this.el.flashOverlay, 'opacity', '0');
    }
  }

  triggerRadarNoise(worldRadius = 15, isGunshot = false) {
    const clampedR = Math.max(6, Math.min(34, worldRadius));
    this.radarNoiseRadius = Math.max(this.radarNoiseRadius, clampedR);
    this.radarNoiseAlpha = Math.max(this.radarNoiseAlpha, isGunshot ? 0.85 : 0.48);
    this.radarNoisePulses.push({
      maxRadiusWorld: clampedR,
      age: 0,
      ttl: isGunshot ? 0.52 : 0.36,
      isGunshot: !!isGunshot
    });
    if (this.radarNoisePulses.length > 4) {
      this.radarNoisePulses.shift();
    }
  }

  showMoneyDelta(amount) {
    const el = this.el.hudMoneyDelta;
    el.textContent = amount >= 0 ? `+$${amount}` : `-$${Math.abs(amount)}`;
    el.className = 'hud-money-delta ' + (amount >= 0 ? 'plus' : 'minus');
    this.moneyDeltaTimer = 2.2;
  }

  triggerHitmarker(isHead = false, killed = false) {
    const el = this.el.hitmarker;
    if (!el) return;
    el.classList.toggle('hm-head', !!isHead && !killed);
    el.classList.toggle('hm-kill', !!killed);
    this.hitmarkerDuration = (isHead || killed) ? 0.22 : 0.15;
    this.hitmarkerTimer = this.hitmarkerDuration;
    this._setStyle('hmOp', el, 'opacity', '1');
    this._setStyle('hmTf', el, 'transform', 'translate3d(-50%, -50%, 0) scale(1.18)');
  }

  triggerDamageFlash(attackerPos = null) {
    this.damageFlash = 0.65;
    if (attackerPos) {
      this.damageSourcePos = { x: attackerPos.x, z: attackerPos.z };
      this.damageDirTimer = 1.25;
    }
  }

  setSmokeFog(density) {
    if (!this.el.smokeOverlay) return;
    const clamped = Math.max(0, Math.min(0.95, density || 0));
    this._setStyle('smokeOp', this.el.smokeOverlay, 'opacity', clamped.toFixed(2));
  }

  addKillFeed(killer, victim, weaponName, headshot, wallbang) {
    const kName = escapeHtml(killer ? killer.name : 'C4');
    const vName = escapeHtml(victim.name);
    const wName = escapeHtml(weaponName);
    const kCls = killer ? (killer.team === TEAMS.CT ? 'ct-name' : 't-name') : 't-name';
    const vCls = victim.team === TEAMS.CT ? 'ct-name' : 't-name';
    const badges = (wallbang ? '<span class="kf-wb">[穿墙]</span>' : '') + (headshot ? '<span class="kf-hs">☠ 爆头</span>' : '');
    const involvesPlayer = (killer && killer.isPlayer) || victim.isPlayer;
    const div = document.createElement('div');
    div.className = 'kf-row' + (involvesPlayer ? ' kf-player' : '');
    div.innerHTML = `<span class="${kCls}">${kName}</span> <span class="kf-weap">[${wName}]</span> ${badges} <span class="${vCls}">${vName}</span>`;
    this.el.killfeed.appendChild(div);
    this.killfeedItems.push({ el: div, ttl: 6.0 });
    while (this.killfeedItems.length > 5) {
      const old = this.killfeedItems.shift();
      old.el.remove();
    }
  }

  addRadioMessage(sender, text) {
    const div = document.createElement('div');
    div.className = 'radio-line';
    div.textContent = `(RADIO) ${sender}: ${text}`;
    this.el.radioBox.appendChild(div);
    this.radioMessages.push({ el: div, ttl: 5.5 });
    while (this.radioMessages.length > 4) {
      const old = this.radioMessages.shift();
      old.el.remove();
    }
  }

  // =========================================================================
  // Per-Frame HUD & Top-Down Radar Update
  // =========================================================================
  update(dt, game) {
    // Timers
    if (this.roundBannerTimer > 0) {
      this.roundBannerTimer -= dt;
      if (this.roundBannerTimer <= 0 && this.el.roundBanner) {
        this.el.roundBanner.classList.add('hidden');
      }
    }
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) {
        this._noticeIsWeapon = false;
        this.el.centerNotice.classList.add('hidden');
      }
    }
    if (this.moneyDeltaTimer > 0) {
      this.moneyDeltaTimer -= dt;
      if (this.moneyDeltaTimer <= 0) this.el.hudMoneyDelta.textContent = '';
    }
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
      this._setStyle('dmgOverlayOp', this.el.damageOverlay, 'opacity', this.damageFlash.toFixed(2));
    }
    if (this.hitmarkerTimer > 0 && this.el.hitmarker) {
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
      const frac = this.hitmarkerTimer / Math.max(0.01, this.hitmarkerDuration);
      this._setStyle('hmOp', this.el.hitmarker, 'opacity', frac.toFixed(2));
      const scale = 1.0 + frac * 0.16;
      this._setStyle('hmTf', this.el.hitmarker, 'transform', `translate3d(-50%, -50%, 0) scale(${scale.toFixed(2)})`);
    }
    if (this.damageDirTimer > 0 && this.el.damageDir && this.damageSourcePos && game.player) {
      this.damageDirTimer = Math.max(0, this.damageDirTimer - dt);
      const p = game.player;
      const dx = this.damageSourcePos.x - p.pos.x;
      const dz = this.damageSourcePos.z - p.pos.z;
      const dotFwd = dx * (-Math.sin(p.yaw)) + dz * (-Math.cos(p.yaw));
      const dotRight = dx * Math.cos(p.yaw) + dz * (-Math.sin(p.yaw));
      const deg = Math.atan2(dotRight, dotFwd) * (180 / Math.PI);
      this._setStyle('dmgDirTf', this.el.damageDir, 'transform', `rotate(${deg.toFixed(1)}deg)`);
      this._setStyle('dmgDirOp', this.el.damageDir, 'opacity', Math.min(1, this.damageDirTimer / 0.85).toFixed(2));
    } else if (this.el.damageDir && this.damageDirTimer <= 0) {
      this._setStyle('dmgDirOp', this.el.damageDir, 'opacity', '0');
    }

    for (let i = this.killfeedItems.length - 1; i >= 0; i--) {
      this.killfeedItems[i].ttl -= dt;
      if (this.killfeedItems[i].ttl <= 0) {
        this.killfeedItems[i].el.remove();
        this.killfeedItems.splice(i, 1);
      }
    }
    for (let i = this.radioMessages.length - 1; i >= 0; i--) {
      this.radioMessages[i].ttl -= dt;
      if (this.radioMessages[i].ttl <= 0) {
        this.radioMessages[i].el.remove();
        this.radioMessages.splice(i, 1);
      }
    }

    // Throttle Tab Scoreboard DOM rebuild to 5Hz instead of 60Hz!
    if (this.scoreboardOpen) {
      this._scoreboardTimer -= dt;
      if (this._scoreboardTimer <= 0) {
        this._scoreboardTimer = 0.20;
        this._renderScoreboard();
      }
    }
    this.updateHud(game, dt);
  }

  updateHud(g, dt = 0.016) {
    const active = !!(g.matchActive && g.player);
    this._setClass('hudHid', this.el.hud, 'hidden', !active);
    if (!active) return;

    if (this.el.hudFps) {
      this._setClass('fpsHid', this.el.hudFps, 'hidden', !g.showFps);
      if (g.showFps) {
        this._setText('fpsTxt', this.el.hudFps, `${g.fps} FPS · ${g.frameMs.toFixed(1)}ms`);
        this._setStyle('fpsCol', this.el.hudFps, 'color', g.fps >= 45 ? '#9eff7a' : (g.fps >= 28 ? '#ffd052' : '#ff5e52'));
      }
    }

    const p = g.player;
    const viewActor = p.alive ? p : (g.spectateTarget || p);

    // Auto-reset per-round CS2 kill cards & round banner whenever a new round begins or restarts!
    if (g.round) {
      const roundChanged = g.round.roundNumber !== this._lastRoundNumber;
      const enteredFreeze = g.round.phase === 'FREEZE' && this._lastRoundPhase !== 'FREEZE';
      if (roundChanged || enteredFreeze) {
        this._lastRoundNumber = g.round.roundNumber;
        this.resetRoundHud();
      } else if (g.round.phase === 'FREEZE' && this.roundBannerTimer > 0) {
        this.roundBannerTimer = 0;
        if (this.el.roundBanner) this.el.roundBanner.classList.add('hidden');
      }
      this._lastRoundPhase = g.round.phase;
    }

    // Auto-close Buy Menu immediately if player dies, leaves buy zone, or buy time expires!
    if (this.buyMenuOpen && (!p.alive || !g.canPlayerBuy())) {
      this.closeBuyMenu(false);
    }

    // Click-to-lock prompt when pointer unlocked and no overlay open (offset below spectator banner when dead)
    const locked = document.pointerLockElement === g.renderer.domElement;
    this._setClass('lockHid', this.el.clickToLock, 'hidden', locked || this.isAnyOverlayOpen());
    this._setClass('lockSpec', this.el.clickToLock, 'spectating', !p.alive);

    // Spectator banner
    if (!p.alive && g.spectateTarget) {
      this._setClass('specHid', this.el.spectateBanner, 'hidden', false);
      this._setText('specTxt', this.el.spectateBanner, `观战中: ${g.spectateTarget.name} (HP ${Math.ceil(g.spectateTarget.hp)}) — 左键/空格切换队友`);
    } else if (!p.alive) {
      this._setClass('specHid', this.el.spectateBanner, 'hidden', false);
      this._setText('specTxt', this.el.spectateBanner, '你已阵亡 — 等待本回合结束');
    } else {
      this._setClass('specHid', this.el.spectateBanner, 'hidden', true);
    }

    // HP & Armor + sleek tactical micro-bars (dirty-checked!)
    const hpVal = Math.max(0, Math.ceil(viewActor.hp));
    const apVal = Math.max(0, Math.ceil(viewActor.armor));
    this._setText('hp', this.el.hudHp, hpVal);
    this._setClass('hpLow', this.el.hudHp, 'low-hp', viewActor.hp <= 25);
    this._setStyle('hpBarW', this.el.hudHpBar, 'width', `${Math.min(100, hpVal)}%`);
    this._setClass('hpBarMid', this.el.hudHpBar, 'hp-mid', hpVal > 25 && hpVal <= 50);
    this._setClass('hpBarLow', this.el.hudHpBar, 'hp-low', hpVal <= 25);
    this._setText('armor', this.el.hudArmor, apVal);
    this._setStyle('apBarW', this.el.hudArmorBar, 'width', `${Math.min(100, apVal)}%`);
    this._setText('helmet', this.el.hudHelmetIcon, viewActor.hasHelmet ? '⛑' : '🛡');

    // Buy zone / Bomb / Defuse icons
    const inBuy = p.alive && g.canPlayerBuy();
    this._setClass('buyIcon', this.el.hudBuyIcon, 'hidden', !inBuy);
    this._setClass('bombIcon', this.el.hudBombIcon, 'hidden', !viewActor.inventory.hasC4);
    this._setClass('defuseIcon', this.el.hudDefuseIcon, 'hidden', !viewActor.hasDefuseKit);

    // Clock & Score
    this._setText('scoreT', this.el.hudScoreT, g.round.scores.T);
    this._setText('scoreCt', this.el.hudScoreCt, g.round.scores.CT);
    if (g.round.bombPlanted) {
      this._setText('clock', this.el.hudClock, '💣 C4');
      this._setClass('clockBomb', this.el.hudClock, 'bomb-alert', true);
      this._setText('roundLbl', this.el.hudRoundLabel, `C4 已安放 (${g.round.bombSiteId}点)`);
    } else {
      this._setClass('clockBomb', this.el.hudClock, 'bomb-alert', false);
      const t = Math.max(0, Math.ceil(g.round.timer));
      const m = Math.floor(t / 60);
      const s = String(t % 60).padStart(2, '0');
      this._setText('clock', this.el.hudClock, `${m}:${s}`);
      this._setText('roundLbl', this.el.hudRoundLabel, g.round.phase === 'FREEZE' ? '购买时间 (B)' : `R${g.round.roundNumber}`);
    }

    // Money & Ammo (clean low-ammo alert + reload progress bar with ZERO layout width jitter!)
    this._setText('money', this.el.hudMoney, `$ ${p.money}`);
    const wSt = viewActor.getActiveWeaponState();
    const wDef = viewActor.getActiveWeaponDef();
    this._setText('wName', this.el.hudWeaponName, wDef.displayName);
    if (wDef.clipSize > 0) {
      this._setText('clip', this.el.hudAmmoClip, wSt.clip);
      this._setText('res', this.el.hudAmmoReserve, wSt.reserve);
      const isLowAmmo = wSt.clip <= Math.max(1, Math.ceil(wDef.clipSize * 0.25));
      this._setClass('clipLow', this.el.hudAmmoClip, 'low-ammo', isLowAmmo && !viewActor.reloading);
      this._setClass('clipRel', this.el.hudAmmoClip, 'reloading-dim', !!viewActor.reloading);
      if (this.el.hudReloadBar && this.el.hudReloadFill) {
        this._setClass('relHid', this.el.hudReloadBar, 'hidden', !viewActor.reloading);
        if (viewActor.reloading && wDef.reloadTime > 0) {
          const left = Math.max(0, viewActor.reloadEndTime - g.elapsedTime);
          const pct = Math.max(0, Math.min(100, (1 - left / wDef.reloadTime) * 100));
          this._setStyle('relW', this.el.hudReloadFill, 'width', `${pct.toFixed(1)}%`);
        }
      }
    } else if (wDef.type === 'grenade') {
      const cnt = viewActor.inventory.grenades.filter(id => id === wDef.id).length;
      this._setText('clip', this.el.hudAmmoClip, cnt);
      this._setText('res', this.el.hudAmmoReserve, '-');
      this._setClass('clipLow', this.el.hudAmmoClip, 'low-ammo', false);
      this._setClass('clipRel', this.el.hudAmmoClip, 'reloading-dim', false);
      this._setClass('relHid', this.el.hudReloadBar, 'hidden', true);
    } else {
      this._setText('clip', this.el.hudAmmoClip, '--');
      this._setText('res', this.el.hudAmmoReserve, '--');
      this._setClass('clipLow', this.el.hudAmmoClip, 'low-ammo', false);
      this._setClass('clipRel', this.el.hudAmmoClip, 'reloading-dim', false);
      this._setClass('relHid', this.el.hudReloadBar, 'hidden', true);
    }

    // Fire mode / ADS / Silencer / Reloading keycap pills (crisp high-contrast inside dark weapon card!)
    let fireModeHtml = '';
    if (viewActor.reloading) {
      fireModeHtml = '<span class="hud-key-pill hud-key-warn"><kbd>R</kbd>换弹中</span>';
    } else if (wDef.hasScope) {
      fireModeHtml = viewActor.zoomLevel > 0
        ? `<span class="hud-key-pill hud-key-active"><kbd>V</kbd>倍镜 ${viewActor.zoomLevel === 1 ? '2.2x' : '4.5x'}</span>`
        : '<span class="hud-key-pill"><kbd>右键</kbd>开镜</span><span class="hud-key-pill"><kbd>V</kbd>倍率</span>';
    } else if (wDef.hasSilencer) {
      const adsPill = (viewActor.adsBlend || 0) > 0.55
        ? `<span class="hud-key-pill hud-key-active"><kbd>ADS</kbd>${wDef.adsType === 'holo' ? '全息' : '机瞄'}</span>`
        : '<span class="hud-key-pill"><kbd>右键</kbd>机瞄</span>';
      const silPill = wSt.silenced
        ? '<span class="hud-key-pill hud-key-active"><kbd>V</kbd>消音:开</span>'
        : '<span class="hud-key-pill"><kbd>V</kbd>消音:关</span>';
      fireModeHtml = adsPill + silPill;
    } else if (wDef.hasBurst) {
      const adsPill = (viewActor.adsBlend || 0) > 0.55
        ? `<span class="hud-key-pill hud-key-active"><kbd>ADS</kbd>${wDef.adsType === 'holo' ? '全息' : '机瞄'}</span>`
        : '<span class="hud-key-pill"><kbd>右键</kbd>机瞄</span>';
      const burstPill = wSt.burstMode
        ? '<span class="hud-key-pill hud-key-active"><kbd>V</kbd>三连发</span>'
        : '<span class="hud-key-pill"><kbd>V</kbd>连发</span>';
      fireModeHtml = adsPill + burstPill;
    } else if (wDef.type === 'grenade') {
      if (viewActor.grenadeHolding) {
        const modeText = viewActor.grenadeHolding === 'short' ? '低抛' : (viewActor.grenadeHolding === 'mid' ? '中抛' : '远投');
        fireModeHtml = `<span class="hud-key-pill hud-key-active"><kbd>松手</kbd>${modeText}</span>`;
      } else {
        fireModeHtml = '<span class="hud-key-pill"><kbd>左</kbd>远投</span><span class="hud-key-pill"><kbd>双</kbd>中抛</span><span class="hud-key-pill"><kbd>右</kbd>低抛</span>';
      }
    } else if (wDef.slot === 1 || wDef.slot === 2) {
      if ((viewActor.adsBlend || 0) > 0.55) {
        fireModeHtml = `<span class="hud-key-pill hud-key-active"><kbd>ADS</kbd>${wDef.adsType === 'holo' ? '全息瞄准' : '机械瞄准'}</span>`;
      } else {
        fireModeHtml = '<span class="hud-key-pill"><kbd>右键</kbd>机瞄</span><span class="hud-key-pill"><kbd>F</kbd>检视</span>';
      }
    } else if (wDef.type !== 'c4') {
      fireModeHtml = '<span class="hud-key-pill"><kbd>右键</kbd>重刀</span><span class="hud-key-pill"><kbd>F</kbd>检视</span>';
    } else {
      fireModeHtml = '<span class="hud-key-pill hud-key-warn"><kbd>E</kbd>安放 C4</span>';
    }
    this._setHtml('fireMode', this.el.hudFireMode, fireModeHtml);

    // CS2 Combat Damage Report Card (shown cleanly on death/spectate and docked under Round Banner!)
    this._renderDamageReport(g, false);

    // Weapon slots strip (1-5) — shows viewActor (player OR spectated teammate!) with cached diff
    this._renderWeaponSlots(viewActor);

    // Scope & 1:1 Synchronized Sub-Pixel Dynamic Crosshair (Smooth ADS fade + GPU translate3d!)
    const adsBlend = Math.max(0, Math.min(1, p.adsBlend || 0));
    const adsFadeT = Math.max(0, Math.min(1, (adsBlend - 0.15) / (0.72 - 0.15)));
    const adsFadeSmooth = adsFadeT * adsFadeT * (3 - 2 * adsFadeT);
    const scoped = !!(p.alive && wDef.hasScope && p.zoomLevel > 0 && adsBlend > 0.72);
    const hideCrosshair = scoped || !p.alive || wDef.hasScope;
    this._setClass('scopeHid', this.el.scopeOverlay, 'hidden', !scoped);
    this._setClass('xhHid', this.el.crosshair, 'hidden', hideCrosshair);
    const xhOpacity = hideCrosshair ? 0 : (1 - adsFadeSmooth);
    this._setStyle('xhOp', this.el.crosshair, 'opacity', xhOpacity.toFixed(3));

    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    const baseDist = wDef.xhDistance ?? 5;
    const deltaDist = wDef.xhDelta ?? 3;
    const punchMag = Math.hypot(p.punchAngle.x, p.punchAngle.y);
    const recState = getCrosshairRecoveryState(p, wDef, g.elapsedTime);

    let targetGap = baseDist;
    if (recState && Number.isFinite(recState.spreadGapPx)) {
      if (this.dynamicCrosshair) {
        targetGap = recState.spreadGapPx;
      } else {
        // Static movement crosshair (cl_dynamiccrosshair 0): keep crisp base gap while moving, reflect live firing recovery
        const fireOnly = punchMag * (deltaDist * 0.68) + (typeof p.recoilHeat === 'number' ? Math.min(14, p.recoilHeat * deltaDist * 0.75) : 0);
        targetGap = Math.max(2.5, Math.min(34, baseDist + fireOnly));
      }
    } else {
      targetGap = Math.max(2.5, Math.min(44, baseDist + punchMag * (deltaDist * 1.15)));
    }

    // Crisp 1:1 phase-locked recovery (matches critically-damped physics within <1 frame, zero 1px stepping!)
    const expanding = targetGap > this.crosshairSpreadPx;
    const rate = expanding ? 64.0 : 48.0;
    this.crosshairSpreadPx += (targetGap - this.crosshairSpreadPx) * (1 - Math.exp(-rate * Math.min(0.05, dt)));
    if (Math.abs(targetGap - this.crosshairSpreadPx) < 0.03) {
      this.crosshairSpreadPx = targetGap;
    }

    const gapVal = Math.max(1.5, this.crosshairSpreadPx);
    const lineLen = this.crosshairLineLen;
    const gapStr = gapVal.toFixed(2);
    const negStr = (-gapVal - lineLen).toFixed(2);
    const tickKey = `${gapStr}|${lineLen}`;
    if (this._hudCache.xhTicks !== tickKey) {
      this._hudCache.xhTicks = tickKey;
      this.el.xhTop.style.transform = `translate3d(-50%, ${negStr}px, 0)`;
      this.el.xhBottom.style.transform = `translate3d(-50%, ${gapStr}px, 0)`;
      this.el.xhLeft.style.transform = `translate3d(${negStr}px, -50%, 0)`;
      this.el.xhRight.style.transform = `translate3d(${gapStr}px, -50%, 0)`;
    }

    // CS2 Follow-Recoil Crosshair (cl_crosshair_recoil 1): 1:1 synced sub-pixel GPU translate3d, paused during ADS!
    let targetRx = 0, targetRy = 0;
    const recoilFollowWeight = 1 - adsFadeSmooth;
    if (this.followRecoil && p.alive && !scoped && !wDef.hasScope && recoilFollowWeight > 0.02) {
      if (recState && Number.isFinite(recState.punchPxX) && Number.isFinite(recState.punchPxY)) {
        targetRx = Math.max(-150, Math.min(150, recState.punchPxX)) * recoilFollowWeight;
        targetRy = Math.max(-150, Math.min(150, recState.punchPxY)) * recoilFollowWeight;
      } else {
        const off = getCrosshairRecoilOffset(p, wDef);
        if (off && Number.isFinite(off.xPx) && Number.isFinite(off.yPx)) {
          targetRx = Math.max(-150, Math.min(150, off.xPx)) * recoilFollowWeight;
          targetRy = Math.max(-150, Math.min(150, off.yPx)) * recoilFollowWeight;
        }
      }
    }
    const recoilLerp = 1 - Math.exp(-60.0 * Math.min(0.05, dt));
    this.xhRecoilX += (targetRx - this.xhRecoilX) * recoilLerp;
    this.xhRecoilY += (targetRy - this.xhRecoilY) * recoilLerp;
    if (Math.abs(targetRx - this.xhRecoilX) < 0.04) this.xhRecoilX = targetRx;
    if (Math.abs(targetRy - this.xhRecoilY) < 0.04) this.xhRecoilY = targetRy;

    const xhPosTf = (Math.abs(this.xhRecoilX) > 0.04 || Math.abs(this.xhRecoilY) > 0.04)
      ? `translate3d(${this.xhRecoilX.toFixed(2)}px, ${this.xhRecoilY.toFixed(2)}px, 0)`
      : 'translate3d(0px, 0px, 0)';
    this._setStyle('xhPosTf', this.el.crosshair, 'transform', xhPosTf);

    // Update CS2 Radar Footstep / Gunshot Noise Ring state
    const viewSpeed = Math.hypot(viewActor.vel.x, viewActor.vel.z);
    const isRunningLoud = viewActor.alive && viewActor.onGround && !viewActor.walking && !viewActor.crouching && viewSpeed > 1.8;
    if (isRunningLoud) {
      const footRadius = 11.5 + Math.min(4.5, (viewSpeed - 1.8) * 1.1);
      this.radarNoiseRadius += (Math.max(footRadius, this.radarNoiseRadius) - this.radarNoiseRadius) * Math.min(1, dt * 10);
      this.radarNoiseAlpha = Math.max(this.radarNoiseAlpha, 0.42);
    }
    this.radarNoiseAlpha = Math.max(0, this.radarNoiseAlpha - dt * (isRunningLoud ? 0.55 : 1.85));
    if (!isRunningLoud) {
      this.radarNoiseRadius = Math.max(0, this.radarNoiseRadius - dt * 18);
    } else if (this.radarNoiseRadius > 16.5) {
      this.radarNoiseRadius = Math.max(15.5, this.radarNoiseRadius - dt * 24);
    }
    for (let i = this.radarNoisePulses.length - 1; i >= 0; i--) {
      this.radarNoisePulses[i].age += dt;
      if (this.radarNoisePulses[i].age >= this.radarNoisePulses[i].ttl) {
        this.radarNoisePulses.splice(i, 1);
      }
    }

    // Flashbang whiteout
    this._setStyle('flashOp', this.el.flashOverlay, 'opacity', Math.min(1, p.flashBlind * 1.15).toFixed(2));

    // Plant / Defuse progress bar + contextual prompt
    if (p.alive && p.planting) {
      this._setClass('actHid', this.el.actionBarWrap, 'hidden', false);
      this._setText('actLbl', this.el.actionBarLabel, '正在安放 C4 炸弹...');
      this._setStyle('actW', this.el.actionBarFill, 'width', `${Math.min(100, p.plantProgress * 100).toFixed(1)}%`);
      this._setClass('hintHid', this.el.interactHint, 'hidden', true);
    } else if (p.alive && p.defusing) {
      this._setClass('actHid', this.el.actionBarWrap, 'hidden', false);
      this._setText('actLbl', this.el.actionBarLabel, p.hasDefuseKit ? '正在使用拆弹器拆除 C4 (5s)...' : '正在徒手拆除 C4 (10s)...');
      this._setStyle('actW', this.el.actionBarFill, 'width', `${Math.min(100, p.defuseProgress * 100).toFixed(1)}%`);
      this._setClass('hintHid', this.el.interactHint, 'hidden', true);
    } else {
      this._setClass('actHid', this.el.actionBarWrap, 'hidden', true);
      // Show helpful interact hint near bomb site or planted C4
      let hint = '';
      if (p.alive && p.team === TEAMS.T && p.inventory.hasC4 && !g.round.bombPlanted) {
        const site = g.currentMap.bombSites.find(s => isPointInZone(p.pos, s));
        if (site) hint = `已进入 ${site.label} — 按住 [E] 或切 [5]+左键 安放 C4`;
      } else if (p.alive && p.team === TEAMS.CT && g.round.bombPlanted && g.world.plantedC4) {
        if (p.pos.distanceTo(g.world.plantedC4.pos) < 2.6) {
          hint = '按住 [E] 拆除 C4 炸弹';
        }
      }
      this._setText('hintTxt', this.el.interactHint, hint);
      this._setClass('hintHid', this.el.interactHint, 'hidden', !hint);
    }

    // Update Radar & Callout at smooth 25 Hz (zero unnecessary Canvas2D redraw overhead!)
    this._radarTimer -= dt;
    if (this._radarTimer <= 0) {
      this._radarTimer = 0.04;
      this._renderRadar(g, viewActor);
    }
  }

  _renderWeaponSlots(p) {
    const slots = [
      { n: 1, name: p.inventory.primary ? WEAPONS[p.inventory.primary.id].name : null },
      { n: 2, name: p.inventory.pistol ? WEAPONS[p.inventory.pistol.id].name : null },
      { n: 3, name: 'Knife' },
      { n: 4, name: p.inventory.grenades.length ? `投掷物 (${p.inventory.grenades.length})` : null },
      { n: 5, name: p.inventory.hasC4 ? 'C4 炸弹' : null }
    ];
    const html = slots
      .filter(s => s.name)
      .map(s => `<div class="w-slot ${p.activeSlot === s.n ? 'active' : ''}"><span>${s.n}</span>${s.name}</div>`)
      .join('');
    if (html !== this._lastSlotHtml) {
      this._lastSlotHtml = html;
      this.el.weaponSlots.innerHTML = html;
    }
  }

  _renderRadar(g, viewActor) {
    const ctx = this.radarCtx;
    const w = this.el.radarCanvas.width;
    const h = this.el.radarCanvas.height;
    const cx = w / 2, cy = h / 2, r = w / 2 - 4;

    ctx.clearRect(0, 0, w, h);
    ctx.save();

    // Circular radar mask
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Classic CS 1.6 dark translucent tactical green radar background
    ctx.fillStyle = 'rgba(18, 36, 20, 0.78)';
    ctx.fillRect(0, 0, w, h);

    // Crosshair lines & range ring
    ctx.strokeStyle = 'rgba(120, 210, 120, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0); ctx.lineTo(cx, h);
    ctx.moveTo(0, cy); ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Scale world -> radar rotated by player yaw
    const scale = g.currentMap.name === 'fy_iceworld' ? 2.5 : 1.75;
    ctx.translate(cx, cy);
    ctx.rotate(viewActor.yaw);

    // Map walls (skip destroyed destructible crates/doors dynamically!)
    for (const wall of g.currentMap.radarWalls) {
      if (wall.disabled) continue;
      const rx = (wall.x - viewActor.pos.x) * scale;
      const rz = (wall.z - viewActor.pos.z) * scale;
      ctx.fillStyle = wall.color;
      ctx.fillRect(rx, rz, wall.w * scale, wall.d * scale);
    }

    // Bombsite A/B markers
    for (const site of g.currentMap.bombSites) {
      const sx = (site.center.x - viewActor.pos.x) * scale;
      const sz = (site.center.z - viewActor.pos.z) * scale;
      ctx.save();
      ctx.translate(sx, sz);
      ctx.rotate(-viewActor.yaw);
      ctx.fillStyle = '#ff4444';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(site.id, 0, 0);
      ctx.restore();
    }

    // Teammates & spotted enemies
    for (const a of g.actors) {
      if (!a.alive || a === viewActor) continue;
      const isMate = a.team === viewActor.team;
      if (!isMate && a.spottedTimer <= 0) continue;
      const dx = (a.pos.x - viewActor.pos.x) * scale;
      const dz = (a.pos.z - viewActor.pos.z) * scale;
      // Clamp to radar edge
      const d = Math.hypot(dx, dz);
      const maxR = r - 6;
      const px = d > maxR ? (dx / d) * maxR : dx;
      const pz = d > maxR ? (dz / d) * maxR : dz;

      ctx.fillStyle = isMate
        ? (a.inventory.hasC4 ? '#ffb400' : (a.team === TEAMS.CT ? '#5bb6ff' : '#ffd266'))
        : '#ff3838';
      ctx.beginPath();
      ctx.arc(px, pz, isMate ? 3.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Planted C4 pulsing red X
    if (g.round.bombPlanted && g.world.plantedC4) {
      const c4 = g.world.plantedC4.pos;
      const dx = (c4.x - viewActor.pos.x) * scale;
      const dz = (c4.z - viewActor.pos.z) * scale;
      const d = Math.hypot(dx, dz);
      const maxR = r - 7;
      const px = d > maxR ? (dx / d) * maxR : dx;
      const pz = d > maxR ? (dz / d) * maxR : dz;
      const pulse = Math.floor(g.elapsedTime * 4) % 2 === 0;
      ctx.fillStyle = pulse ? '#ff1f1f' : '#ffaa00';
      ctx.beginPath();
      ctx.arc(px, pz, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // CS2 Radar Footstep / Gunshot Sound Footprint Rings (clipped cleanly inside circular bezel!)
    if (this.radarNoiseAlpha > 0.02 || this.radarNoisePulses.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
      ctx.clip();

      if (this.radarNoiseAlpha > 0.02 && this.radarNoiseRadius > 1.5) {
        const footPx = Math.min(r - 3, this.radarNoiseRadius * scale);
        ctx.strokeStyle = `rgba(218, 245, 222, ${(this.radarNoiseAlpha * 0.52).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, footPx, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let i = 0; i < this.radarNoisePulses.length; i++) {
        const pulse = this.radarNoisePulses[i];
        const t = Math.max(0, Math.min(1, pulse.age / Math.max(0.01, pulse.ttl)));
        const easeOut = 1 - (1 - t) * (1 - t);
        const maxPx = Math.min(r - 2, pulse.maxRadiusWorld * scale);
        const curPx = 4 + (maxPx - 4) * easeOut;
        const alpha = (1 - t) * (pulse.isGunshot ? 0.68 : 0.44);
        ctx.strokeStyle = pulse.isGunshot
          ? `rgba(255, 214, 128, ${alpha.toFixed(3)})`
          : `rgba(214, 242, 220, ${alpha.toFixed(3)})`;
        ctx.lineWidth = pulse.isGunshot ? 1.6 : 1.15;
        ctx.beginPath();
        ctx.arc(cx, cy, curPx, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Player center indicator & FOV cone
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 24, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Outer radar bezel
    ctx.strokeStyle = 'rgba(165, 198, 152, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Location callout name (dirty-checked!)
    this._setText('callout', this.el.callout, this._getCallout(g.currentMap, viewActor.pos));
  }

  _getCallout(map, pos) {
    if (map.name === 'fy_iceworld') {
      if (pos.z > 12) return 'T 出生点 (T Spawn)';
      if (pos.z < -12) return 'CT 出生点 (CT Spawn)';
      if (Math.abs(pos.x) < 5) return '雪地中路 (Mid)';
      return pos.x < 0 ? '西侧冰道 (West)' : '东侧冰道 (East)';
    }
    if (pos.z > 30 && Math.abs(pos.x) < 18) return '匪徒出生点 (T Spawn)';
    if (pos.z < -26 && pos.x > -12 && pos.x < 14) return '反恐精英出生点 (CT Spawn)';
    if (pos.x >= 19 && pos.z <= -18) return 'A 包点 (Bombsite A)';
    if (pos.x <= -20 && pos.z <= -12) return 'B 包点 (Bombsite B)';
    if (pos.x > 16 && pos.z > 18) return 'A 门外 (Outside Long)';
    if (pos.x < -16 && pos.z > 20) return 'B 洞外 (Outside Tunnels)';
    if (pos.x > 22 && pos.z > -18 && pos.z <= 18) return 'A 大道 (Long A)';
    if (pos.x >= 13 && pos.x <= 22 && pos.z > -20 && pos.z < 9) return 'A 小道 (Short A / Catwalk)';
    if (pos.x <= -22 && pos.z > -12 && pos.z <= 20) return 'B 洞上层 (Upper B Tunnels)';
    if (pos.x > -24 && pos.x < -10 && pos.z >= -4 && pos.z <= 10) return 'B 洞下层 (Lower B Tunnel)';
    if (pos.x >= -20 && pos.x < -9 && pos.z < -12) return 'B 门外 (B Doors / CT Mid)';
    if (Math.abs(pos.x) <= 12 && pos.z <= -14 && pos.z >= -26) return 'CT 中路 (CT Mid)';
    if (Math.abs(pos.x) <= 12 && pos.z > -14 && pos.z <= 30) return '中路 / 中门 (Mid & Doors)';
    return '沙漠灰 (de_dust2)';
  }
}

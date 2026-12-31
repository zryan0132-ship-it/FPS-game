// Procedural CS 1.6 Web Audio Engine + Radio Voice Announcements
// Master Bus DynamicsCompressor (zero clipping!), filtered warm punch, randomized noise offsets,
// cancellable reload/bolt SFX, full combat feedback (land/armor/defuse/pump/distant flash/hit-confirm)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.volume = 0.75; // Matches UI slider 75%
    this.muted = false;
    this.voiceEnabled = true;
    this.wavBuffers = {};
    this.c4DigitIdx = 0;
    this._weaponSfxNodes = [];
    this._voicePriorityEnd = 0;
    this._cueLastTime = Object.create(null);
    this._shatterBurstCount = 0;
    this._shatterBurstReset = 0;
  }

  _canTriggerCue(key, minIntervalSec) {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    const last = this._cueLastTime[key];
    if (typeof last === 'number' && (now - last) < minIntervalSec) return false;
    this._cueLastTime[key] = now;
    return true;
  }

  async loadWavOverride(key, arrayBuffer) {
    this.init();
    if (!this.ctx) return false;
    try {
      this.wavBuffers[key] = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
      return true;
    } catch (_) {
      return false;
    }
  }

  _playWavIfAvailable(key, gainVal = 1.0, pan = 0) {
    const buf = this.wavBuffers[key];
    if (!buf || !this.ctx || this.muted) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const out = this.createOutput(gainVal, pan);
    src.connect(out);
    try {
      src.start(this.ctx.currentTime);
      return true;
    } catch (_) {
      return false;
    }
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try {
          const p = this.ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    // Studio master bus limiter/compressor prevents hard digital clipping during AWP/HE/M3/10-bot firefights!
    if (this.ctx.createDynamicsCompressor) {
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -8;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 8;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.12;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.ctx.destination);
    }

    // Pre-generate 3 seconds of white noise buffer (sampled at random offsets to prevent comb filtering!)
    const sr = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, sr * 3, sr);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  _startNoise(src, when, dur) {
    const safeWhen = Number.isFinite(when) ? Math.max(this.ctx.currentTime, when) : this.ctx.currentTime;
    const safeDur = Math.max(0.005, Math.min(2.95, Number(dur) || 0.05));
    const maxOff = Math.max(0, 2.98 - safeDur);
    const offset = Math.random() * maxOff;
    src.start(safeWhen, offset, safeDur);
  }

  setVolume(v) {
    if (!Number.isFinite(v)) return;
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain) this.masterGain.gain.value = this.muted ? 0 : this.volume;
  }

  // Cancel any pending scheduled reload / AWP bolt / M3 pump mechanical sounds when switching weapons or dying!
  cancelWeaponSfx() {
    for (const node of this._weaponSfxNodes) {
      try { node.stop(); node.disconnect(); } catch (_) {}
    }
    this._weaponSfxNodes = [];
  }

  _trackWeaponSfx(node) {
    this._weaponSfxNodes.push(node);
    if (this._weaponSfxNodes.length > 24) this._weaponSfxNodes.shift();
  }

  attenuate(dist, maxDist = 48) {
    if (!Number.isFinite(dist) || !Number.isFinite(maxDist) || maxDist <= 0) return 0;
    if (dist <= 1.2) return 1;
    if (dist >= maxDist) return 0;
    const t = 1 - dist / maxDist;
    return t * t;
  }

  createOutput(gainVal = 1.0, pan = 0) {
    const g = this.ctx.createGain();
    g.gain.value = Number.isFinite(gainVal) ? Math.max(0, Math.min(1.5, gainVal)) : 0;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;
      g.connect(p);
      p.connect(this.masterGain);
    } else {
      g.connect(this.masterGain);
    }
    return g;
  }

  playShot(soundType, silenced = false, dist = 0, pan = 0, inTunnel = false, lowAmmoFrac = 1) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const att = this.attenuate(dist, soundType === 'awp' ? 92 : (silenced ? 24 : 64));
    if (att <= 0.01) return;

    const triggerLowAmmo = dist === 0 && typeof lowAmmoFrac === 'number' && lowAmmoFrac > 0 && lowAmmoFrac <= 0.28;

    const wavKey = silenced ? `${soundType}_sil` : soundType;
    if (this._playWavIfAvailable(wavKey, att * 0.85, pan)) {
      if (triggerLowAmmo) this._playLowAmmoClick(lowAmmoFrac);
      return;
    }

    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.78, pan);

    if (silenced) {
      // Iconic CS 1.6 suppressed M4A1-S / USP-S crisp pneumatic "thwip-pff"
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(soundType === 'usp' ? 2300 : 1900, now);
      bp.Q.value = 1.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.42, now + 0.002);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
      noise.connect(bp); bp.connect(ng); ng.connect(out);
      this._startNoise(noise, now, 0.08);

      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.05);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.28, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(og); og.connect(out);
      osc.start(now); osc.stop(now + 0.06);
      if (triggerLowAmmo) this._playLowAmmoClick(lowAmmoFrac);
      return;
    }

    const profiles = {
      ak47:    { punchHz: 175, endHz: 42, dur: 0.20, filterHz: 1350, q: 0.85, gain: 0.68, tail: 0.26, crackHz: 2800 },
      m4a1:    { punchHz: 215, endHz: 55, dur: 0.15, filterHz: 2050, q: 1.05, gain: 0.58, tail: 0.20, crackHz: 3300 },
      awp:     { punchHz: 132, endHz: 24, dur: 0.44, filterHz: 920,  q: 0.68, gain: 0.86, tail: 0.72, crackHz: 2100 },
      scout:   { punchHz: 195, endHz: 46, dur: 0.24, filterHz: 1750, q: 0.95, gain: 0.64, tail: 0.34, crackHz: 3000 },
      deagle:  { punchHz: 165, endHz: 36, dur: 0.26, filterHz: 1480, q: 0.82, gain: 0.74, tail: 0.36, crackHz: 2700 },
      shotgun: { punchHz: 115, endHz: 28, dur: 0.30, filterHz: 820,  q: 0.62, gain: 0.78, tail: 0.38, crackHz: 1550 },
      mp5:     { punchHz: 255, endHz: 75, dur: 0.10, filterHz: 2350, q: 1.25, gain: 0.44, tail: 0.13, crackHz: 3500 },
      usp:     { punchHz: 235, endHz: 68, dur: 0.13, filterHz: 2050, q: 1.05, gain: 0.50, tail: 0.15, crackHz: 3100 },
      glock:   { punchHz: 285, endHz: 85, dur: 0.11, filterHz: 2450, q: 1.15, gain: 0.46, tail: 0.14, crackHz: 3600 }
    };
    const p = profiles[soundType] || profiles.ak47;
    // Subtle +/-2.5% organic ballistic timbre jitter so full-auto sprays sound natural instead of robotic
    const shotVar = 0.975 + Math.random() * 0.05;

    // 1. Warm lowpass-filtered ballistic thump (NO raw 8-bit sawtooth buzz!)
    const osc = this.ctx.createOscillator();
    osc.type = soundType === 'awp' || soundType === 'ak47' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(p.punchHz * shotVar, now);
    osc.frequency.exponentialRampToValueAtTime(p.endHz * shotVar, now + p.dur * 0.65);
    const olp = this.ctx.createBiquadFilter();
    olp.type = 'lowpass';
    olp.frequency.value = soundType === 'awp' ? 420 : 560;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(p.gain * 0.68, now + 0.002);
    og.gain.exponentialRampToValueAtTime(0.001, now + p.dur * 0.72);
    osc.connect(olp); olp.connect(og); og.connect(out);
    osc.start(now); osc.stop(now + p.dur);

    // 2. Main ballistic propellant blast noise (randomized start offset)
    const n1 = this.ctx.createBufferSource();
    n1.buffer = this.noiseBuffer;
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(p.filterHz * shotVar, now);
    f1.frequency.exponentialRampToValueAtTime(p.filterHz * 0.34 * shotVar, now + p.dur);
    f1.Q.value = p.q;
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(p.gain * 0.92, now + 0.0015);
    g1.gain.exponentialRampToValueAtTime(0.001, now + p.dur);
    n1.connect(f1); f1.connect(g1); g1.connect(out);
    this._startNoise(n1, now, p.dur + 0.02);

    // 3. Crisp supersonic muzzle crack
    const n2 = this.ctx.createBufferSource();
    n2.buffer = this.noiseBuffer;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'highpass';
    f2.frequency.value = p.crackHz;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.001, now);
    g2.gain.linearRampToValueAtTime(p.gain * 0.38, now + 0.0015);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    n2.connect(f2); f2.connect(g2); g2.connect(out);
    this._startNoise(n2, now, 0.055);

    // 4. Spatial echo tail (tight slapback inside B Tunnels vs wide sunlit desert outdoors)
    const tailDur = Math.max(0.06, p.tail * (inTunnel ? 1.35 : 1.0));
    const tail = this.ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const tf = this.ctx.createBiquadFilter();
    tf.type = inTunnel ? 'bandpass' : 'lowpass';
    tf.frequency.setValueAtTime(inTunnel ? 1350 : 880, now + 0.035);
    tf.frequency.exponentialRampToValueAtTime(inTunnel ? 360 : 210, now + tailDur);
    if (inTunnel) tf.Q.value = 1.5;
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(p.gain * (inTunnel ? 0.38 : 0.22), now + 0.045);
    tg.gain.exponentialRampToValueAtTime(0.001, now + tailDur);
    tail.connect(tf); tf.connect(tg); tg.connect(out);
    this._startNoise(tail, now, tailDur + 0.02);

    // 5. Crisp metallic mechanical bolt clack (bandpass transient, NO harsh square wave!)
    if (dist < 3.5) {
      this._scheduleMechClick(0.012, 2600, 0.14, false, out);
    }

    // 5b. CS2 subtle metallic low-magazine spring click when local player mag <= 28%
    if (triggerLowAmmo) {
      this._playLowAmmoClick(lowAmmoFrac);
    }

    // 5c. Distant rifle/sniper ballistic crack + deep desert/ice spatial tail decay (dist > 14m)
    if (dist > 14) {
      const isRifleOrSniper = (soundType === 'ak47' || soundType === 'm4a1' || soundType === 'awp' || soundType === 'scout');
      const distFrac = Math.min(1, (dist - 14) / 36);
      const crackAt = now + 0.008 + distFrac * 0.014;

      // Crisp distant ballistic crack
      const dc = this.ctx.createBufferSource();
      dc.buffer = this.noiseBuffer;
      const dcf = this.ctx.createBiquadFilter();
      dcf.type = 'bandpass';
      dcf.frequency.setValueAtTime(soundType === 'awp' ? 1650 : (isRifleOrSniper ? 2150 : 2400), crackAt);
      dcf.Q.value = 1.65;
      const dcg = this.ctx.createGain();
      dcg.gain.setValueAtTime(0.001, crackAt);
      dcg.gain.linearRampToValueAtTime(p.gain * (isRifleOrSniper ? (0.24 + distFrac * 0.22) : (0.11 + distFrac * 0.09)), crackAt + 0.003);
      dcg.gain.exponentialRampToValueAtTime(0.001, crackAt + 0.062);
      dc.connect(dcf); dcf.connect(dcg); dcg.connect(out);
      this._startNoise(dc, crackAt, 0.07);

      // Expansive distant environment reflection tail for rifles & snipers
      if (isRifleOrSniper) {
        const tailAt = now + 0.050 + distFrac * 0.024;
        const longDur = (soundType === 'awp' ? 0.92 : (soundType === 'scout' ? 0.68 : 0.56)) * (1 + distFrac * 0.35);
        const dtNode = this.ctx.createBufferSource();
        dtNode.buffer = this.noiseBuffer;
        const dtf = this.ctx.createBiquadFilter();
        dtf.type = inTunnel ? 'bandpass' : 'lowpass';
        dtf.frequency.setValueAtTime(inTunnel ? 1050 : 780, tailAt);
        dtf.frequency.exponentialRampToValueAtTime(165, tailAt + longDur);
        if (inTunnel) dtf.Q.value = 1.3;
        const dtg = this.ctx.createGain();
        dtg.gain.setValueAtTime(0.001, tailAt);
        dtg.gain.linearRampToValueAtTime(p.gain * (0.20 + distFrac * 0.18), tailAt + 0.025);
        dtg.gain.exponentialRampToValueAtTime(0.001, tailAt + longDur);
        dtNode.connect(dtf); dtf.connect(dtg); dtg.connect(out);
        this._startNoise(dtNode, tailAt, longDur + 0.03);
      }
    }

    // 6. Cancellable AWP bolt cycle / M3 shotgun pump rack!
    if (dist < 3.0) {
      if (soundType === 'awp' || soundType === 'scout') {
        this.playClick(0.36, 1300, 0.22, true);
        this.playClick(0.56, 950, 0.20, true);
      } else if (soundType === 'shotgun') {
        this.playPump(0.22);
      }
    }
  }

  _playLowAmmoClick(lowAmmoFrac) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + 0.016;
    const urgency = Math.max(0, Math.min(1, (0.28 - lowAmmoFrac) / 0.25));
    const freq = 3150 + urgency * 950;
    const vol = 0.11 + urgency * 0.085;

    // Tight metallic follower spring snap
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, now);
    bp.Q.value = 5.2;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(vol, now + 0.0015);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);
    n.connect(bp); bp.connect(ng); ng.connect(this.masterGain);
    this._startNoise(n, now, 0.03);

    // Subtle rising high-metallic spring ping
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.12, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.84, now + 0.026);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.68, now);
    og.gain.exponentialRampToValueAtTime(0.0008, now + 0.028);
    osc.connect(og); og.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.032);
  }

  // Crisp, tasteful CS2-style kill-confirm harmonic accent (escalates cleanly across 1-5 kill streaks!)
  playKillConfirm(isHeadshot = false, streak = 1) {
    this.init();
    if (!this.ctx || this.muted) return;
    if (!this._canTriggerCue('killConfirm', 0.045)) return;
    const s = Math.max(1, Math.min(5, Math.floor(Number(streak) || 1)));
    const roots = [523.25, 587.33, 659.25, 783.99, 880.0]; // C5 -> D5 -> E5 -> G5 -> A5
    const root = roots[s - 1];
    const now = this.ctx.currentTime;
    const dur = 0.145 + (s - 1) * 0.016;
    const bus = this.createOutput(0.32 + (s - 1) * 0.02, 0);

    // 1. Subtle low-mid tactile confirm thump
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(210, now);
    thump.frequency.exponentialRampToValueAtTime(92, now + 0.055);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(0.42, now + 0.002);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    thump.connect(tg); tg.connect(bus);
    thump.start(now); thump.stop(now + 0.068);

    // 2. Primary crystalline kill-confirm tone
    const main = this.ctx.createOscillator();
    main.type = 'sine';
    main.frequency.setValueAtTime(root, now);
    const mg = this.ctx.createGain();
    mg.gain.setValueAtTime(0.001, now);
    mg.gain.linearRampToValueAtTime(0.48, now + 0.003);
    mg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    main.connect(mg); mg.connect(bus);
    main.start(now); main.stop(now + dur + 0.01);

    // 3. Warm perfect-fifth harmonic accent (soft lowpass prevents harshness)
    const fifth = this.ctx.createOscillator();
    fifth.type = 'triangle';
    fifth.frequency.setValueAtTime(root * 1.498, now + 0.010);
    const flp = this.ctx.createBiquadFilter();
    flp.type = 'lowpass';
    flp.frequency.value = 3200;
    const fg = this.ctx.createGain();
    fg.gain.setValueAtTime(0.001, now + 0.010);
    fg.gain.linearRampToValueAtTime(0.26, now + 0.014);
    fg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.025);
    fifth.connect(flp); flp.connect(fg); fg.connect(bus);
    fifth.start(now + 0.010); fifth.stop(now + dur + 0.035);

    // 4. Headshot bright octave sparkle
    if (isHeadshot) {
      const hs = this.ctx.createOscillator();
      hs.type = 'sine';
      hs.frequency.setValueAtTime(root * 2.0, now + 0.016);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, now + 0.016);
      hg.gain.linearRampToValueAtTime(0.32, now + 0.020);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
      hs.connect(hg); hg.connect(bus);
      hs.start(now + 0.016); hs.stop(now + 0.155);
    }

    // 5. Subtle 5K ACE harmonic flourish
    if (s >= 5) {
      const ace = this.ctx.createOscillator();
      ace.type = 'sine';
      ace.frequency.setValueAtTime(root * 2.0, now + 0.052);
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.001, now + 0.052);
      ag.gain.linearRampToValueAtTime(0.26, now + 0.058);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      ace.connect(ag); ag.connect(bus);
      ace.start(now + 0.052); ace.stop(now + 0.29);
    }
  }

  _scheduleMechClick(delay, freq, vol, trackWeapon = false, targetOut = null) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const safeDelay = Number.isFinite(delay) ? Math.max(0, delay) : 0;
    const safeFreq = Number.isFinite(freq) ? Math.max(120, Math.min(14000, freq)) : 1400;
    const safeVol = Number.isFinite(vol) ? Math.max(0.005, Math.min(1.0, vol)) : 0.2;
    const now = this.ctx.currentTime + safeDelay;
    const dest = targetOut || this.masterGain;

    // Bandpass noise metallic transient + subtle resonant triangle body (authentic steel click!)
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(safeFreq, now);
    bp.Q.value = 2.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(safeVol * 0.9, now + 0.0015);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    n.connect(bp); bp.connect(ng); ng.connect(dest);
    this._startNoise(n, now, 0.032);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(safeFreq * 0.72, now);
    osc.frequency.exponentialRampToValueAtTime(safeFreq * 0.34, now + 0.024);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(safeVol * 0.55, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    osc.connect(og); og.connect(dest);
    osc.start(now); osc.stop(now + 0.032);

    if (trackWeapon) {
      this._trackWeaponSfx(n);
      this._trackWeaponSfx(osc);
    }
  }

  playDryFire() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.playClick(0, 1950, 0.24, false);
  }

  playClick(delay = 0, freq = 1400, vol = 0.22, trackWeapon = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    this._scheduleMechClick(delay, freq, vol, trackWeapon);
  }

  playPump(delay = 0.2) {
    this.init();
    if (!this.ctx || this.muted) return;
    this._scheduleMechClick(delay, 920, 0.26, true);
    this._scheduleMechClick(delay + 0.14, 1280, 0.28, true);
  }

  playReload(duration = 2.4) {
    this.init();
    if (!this.ctx || this.muted) return;
    const d = (Number.isFinite(duration) && duration > 0.25) ? duration : 2.4;
    this.cancelWeaponSfx();
    this.playClick(0.18, 760, 0.26, true);
    this.playClick(d * 0.54, 1080, 0.32, true);
    this.playClick(d * 0.80, 1650, 0.24, true);
    this.playClick(d * 0.88, 1220, 0.26, true);
  }

  playDraw() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.playClick(0.04, 1180, 0.16, true);
    this.playClick(0.13, 1520, 0.14, true);
  }

  playScope() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.playClick(0, 2250, 0.18, false);
  }

  playBuy() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.playClick(0, 960, 0.22, false);
    this.playClick(0.055, 1440, 0.24, false);
  }

  // CS2 crisp reverse-cash buy-refund chime (descending two-note metallic settle)
  playRefund() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const bus = this.createOutput(0.28, 0);

    for (const [delay, freq, dur, vol] of [[0, 1174.66, 0.085, 0.42], [0.055, 880.0, 0.12, 0.46]]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + delay);
      g.gain.linearRampToValueAtTime(vol, now + delay + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(g); g.connect(bus);
      osc.start(now + delay); osc.stop(now + delay + dur + 0.01);
    }

    // Subtle crisp coin-register metallic tick
    this._scheduleMechClick(0.052, 2200, 0.12, false, bus);
  }

  // CS2 metallic grenade safety-pin ring pull & cotter-pin click
  playPinPull() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const bus = this.createOutput(0.32, 0);

    // 1. Metallic ring slide + pull click
    const n1 = this.ctx.createBufferSource();
    n1.buffer = this.noiseBuffer;
    const bp1 = this.ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.setValueAtTime(3400, now);
    bp1.frequency.exponentialRampToValueAtTime(4600, now + 0.022);
    bp1.Q.value = 4.5;
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.45, now + 0.002);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
    n1.connect(bp1); bp1.connect(g1); g1.connect(bus);
    this._startNoise(n1, now, 0.03);

    const ring = this.ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(2850, now);
    ring.frequency.exponentialRampToValueAtTime(3420, now + 0.024);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, now);
    rg.gain.linearRampToValueAtTime(0.34, now + 0.002);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    ring.connect(rg); rg.connect(bus);
    ring.start(now); ring.stop(now + 0.032);

    // 2. Cotter-pin metallic release snap (+38ms)
    const t2 = now + 0.038;
    const snap = this.ctx.createOscillator();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(4450, t2);
    snap.frequency.exponentialRampToValueAtTime(3650, t2 + 0.028);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, t2);
    sg.gain.linearRampToValueAtTime(0.28, t2 + 0.002);
    sg.gain.exponentialRampToValueAtTime(0.001, t2 + 0.032);
    snap.connect(sg); sg.connect(bus);
    snap.start(t2); snap.stop(t2 + 0.036);
  }

  // CS2 subtle weapon handling & glove grip shift foley on KeyF inspect
  playInspectFoley() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const bus = this.createOutput(0.22, 0);

    // Soft tactical fabric/glove brush
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.linearRampToValueAtTime(1480, now + 0.13);
    bp.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.45, now + 0.035);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.155);
    n.connect(bp); bp.connect(ng); ng.connect(bus);
    this._startNoise(n, now, 0.17);
    this._trackWeaponSfx(n);

    // Subtle receiver tilt / sling shift click
    this._scheduleMechClick(0.085, 1380, 0.10, true);
  }

  // BattleBit subtle tactical ADS raise/lower cloth & cheek-weld sling foley (50ms spam throttle)
  playAdsToggle(entering = true) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    if (!this._canTriggerCue('adsToggle', 0.050)) return;
    const now = this.ctx.currentTime;
    const bus = this.createOutput(entering ? 0.17 : 0.12, 0);

    // Soft tactical fabric/shoulder-weld brush
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(entering ? 760 : 1220, now);
    bp.frequency.linearRampToValueAtTime(entering ? 1320 : 720, now + 0.085);
    bp.Q.value = 1.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.42, now + 0.018);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    n.connect(bp); bp.connect(ng); ng.connect(bus);
    this._startNoise(n, now, 0.105);

    // Subtle crisp polymer/sling settle tick on ADS raise
    if (entering) {
      this._scheduleMechClick(0.042, 1650, 0.09, false, bus);
    }
  }

  // BattleBit destructible wood plank crack (60ms throttle prevents 9-pellet M3 shotgun audio stacking!)
  playWoodCrack(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const att = this.attenuate(dist, 34);
    if (att <= 0.025) return;
    if (!this._canTriggerCue('woodCrack', 0.060)) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.44, pan);

    // Hollow wooden board resonance thock
    const body = this.ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(290 + Math.random() * 55, now);
    body.frequency.exponentialRampToValueAtTime(92, now + 0.075);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, now);
    bg.gain.linearRampToValueAtTime(0.46, now + 0.002);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.082);
    body.connect(bg); bg.connect(out);
    body.start(now); body.stop(now + 0.088);

    // Dry hardwood grain split snap
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650 + Math.random() * 350, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.095);
    bp.Q.value = 1.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.56, now + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    n.connect(bp); bp.connect(ng); ng.connect(out);
    this._startNoise(n, now, 0.11);
  }

  // BattleBit punchy wood crate / double-door shatter (cascade-safe stagger prevents clipping on stacked crates & HE blasts!)
  playWoodShatter(dist = 0, pan = 0, isDoor = false) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const att = this.attenuate(dist, isDoor ? 54 : 44);
    if (att <= 0.02) return;
    const baseNow = this.ctx.currentTime;
    if (baseNow > this._shatterBurstReset) {
      this._shatterBurstCount = 0;
      this._shatterBurstReset = baseNow + 0.18;
    }
    this._shatterBurstCount++;
    if (this._shatterBurstCount > 2) return; // Cap simultaneous blast shatters to 2 cleanly staggered layers
    const stagger = this._shatterBurstCount === 2 ? 0.048 : 0;
    const burstGainScale = this._shatterBurstCount === 2 ? 0.78 : 1.0;
    const now = baseNow + stagger;
    const out = this.createOutput(att * (isDoor ? 0.72 : 0.62) * burstGainScale, pan);

    // 1. Heavy low-mid structural wood cave-in thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(isDoor ? 185 : 220, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(0.62, now + 0.003);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    thump.connect(tg); tg.connect(out);
    thump.start(now); thump.stop(now + 0.22);

    // 2. Main explosive plank-snap crunch burst
    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const cf = this.ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.setValueAtTime(1420, now);
    cf.frequency.exponentialRampToValueAtTime(380, now + 0.24);
    cf.Q.value = 1.05;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.76, now + 0.003);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    crunch.connect(cf); cf.connect(cg); cg.connect(out);
    this._startNoise(crunch, now, 0.28);

    // 3. Staggered dry plank snaps & falling wooden debris clatter
    const clatters = isDoor
      ? [[0.025, 1950, 0.42], [0.068, 1380, 0.36], [0.135, 980, 0.30], [0.22, 1180, 0.22], [0.31, 860, 0.16]]
      : [[0.022, 2050, 0.38], [0.064, 1450, 0.30], [0.13, 1020, 0.24], [0.21, 920, 0.16]];
    for (const [delay, freq, vol] of clatters) {
      const t = now + delay;
      const s = this.ctx.createBufferSource();
      s.buffer = this.noiseBuffer;
      const sf = this.ctx.createBiquadFilter();
      sf.type = 'bandpass';
      sf.frequency.setValueAtTime(freq * (0.9 + Math.random() * 0.2), t);
      sf.Q.value = 2.4;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, t);
      sg.gain.linearRampToValueAtTime(vol, t + 0.002);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      s.connect(sf); sf.connect(sg); sg.connect(out);
      this._startNoise(s, t, 0.065);
    }

    // 4. Forged-iron hinge/strap metallic rattle when shattering a wooden double door!
    if (isDoor) {
      const tHinge = now + 0.045;
      for (const [f0, f1, v] of [[1820, 1490, 0.24], [2960, 2520, 0.15]]) {
        const m = this.ctx.createOscillator();
        m.type = 'sine';
        m.frequency.setValueAtTime(f0, tHinge);
        m.frequency.exponentialRampToValueAtTime(f1, tHinge + 0.16);
        const mg = this.ctx.createGain();
        mg.gain.setValueAtTime(0.001, tHinge);
        mg.gain.linearRampToValueAtTime(v, tHinge + 0.004);
        mg.gain.exponentialRampToValueAtTime(0.001, tHinge + 0.18);
        m.connect(mg); mg.connect(out);
        m.start(tHinge); m.stop(tHinge + 0.19);
      }
    }
  }

  playDefuseStart() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.playClick(0, 1700, 0.22, false);
    this.playClick(0.08, 2400, 0.20, false);
  }

  playKnife(hitType = 'air', dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = dist <= 1 ? 1.0 : this.attenuate(dist, 18);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att, pan);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(hitType === 'flesh' ? 880 : (hitType === 'wall' ? 2750 : 1800), now);
    f.frequency.exponentialRampToValueAtTime(420, now + 0.13);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(hitType === 'air' ? 0.24 : 0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    n.connect(f); f.connect(g); g.connect(out);
    this._startNoise(n, now, 0.15);
  }

  playShellClink(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 10);
    if (att <= 0.05) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att, pan);
    for (const [delay, f] of [[0, 4200 + Math.random() * 900], [0.065, 4800 + Math.random() * 700]]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + delay);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + delay + 0.032);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.072, now + delay);
      g.gain.exponentialRampToValueAtTime(0.0005, now + delay + 0.038);
      osc.connect(g); g.connect(out);
      osc.start(now + delay); osc.stop(now + delay + 0.04);
    }
  }

  // Player-confirmable headshot audio across ANY distance (guaranteed floor audibility when player lands a headshot!)
  playHeadshot(dist = 0, hasHelmet = true, pan = 0, isPlayerHit = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const baseAtt = this.attenuate(dist, 48);
    const att = isPlayerHit ? Math.max(0.45, baseAtt) : baseAtt;
    if (att < 0.04) return;
    if (this._playWavIfAvailable(hasHelmet ? 'bhit_helmet' : 'headshot', att, pan)) return;

    const now = this.ctx.currentTime;
    const out = this.createOutput(att, pan);
    if (hasHelmet) {
      // Iconic CS 1.6 Kevlar helmet metallic "DINK!"
      for (const [freq, endF, vol] of [[2480, 940, 0.52], [3920, 1780, 0.30]]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(endF, now + 0.11);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + 0.15);
      }
    } else {
      // Lowpass-filtered skull crunch (no harsh raw sawtooth!)
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(105, now + 0.085);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 950;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.50, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.10);
    }

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = hasHelmet ? 1750 : 1200;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.50, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    n.connect(bp); bp.connect(ng); ng.connect(out);
    this._startNoise(n, now, 0.095);
  }

  playHitFlesh(dist = 0, pan = 0, isPlayerHit = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const baseAtt = this.attenuate(dist, 34);
    const att = isPlayerHit ? Math.max(0.36, baseAtt) : baseAtt;
    if (att < 0.04) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att, pan);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.068);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g); g.connect(out);
    osc.start(now); osc.stop(now + 0.08);

    // Subtle crisp hit-confirm tick for player long-range feedback
    if (isPlayerHit) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 2.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.24, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      this._startNoise(n, now, 0.04);
    }
  }

  playHitArmor(dist = 0, pan = 0, isPlayerHit = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = isPlayerHit ? Math.max(0.36, this.attenuate(dist, 34)) : this.attenuate(dist, 30);
    if (att < 0.04) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att, pan);
    // Tight muted Kevlar vest thud + synthetic fabric snap
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    osc.connect(g); g.connect(out);
    osc.start(now); osc.stop(now + 0.068);
  }

  playFootstep(surface = 'sand', dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 22);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * (dist < 0.5 ? 0.28 : 0.42), pan);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    const baseFreq = surface === 'snow' ? 1450 : (surface === 'wood' ? 520 : (surface === 'stone' ? 980 : 780));
    f.frequency.setValueAtTime(baseFreq * (0.88 + Math.random() * 0.24), now);
    f.Q.value = surface === 'snow' ? 1.8 : 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.52, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    n.connect(f); f.connect(g); g.connect(out);
    this._startNoise(n, now, 0.085);
  }

  playLand(intensity = 0.6, surface = 'sand') {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const safeInt = Number.isFinite(intensity) ? intensity : 0.6;
    const vol = Math.min(0.65, Math.max(0.18, safeInt * 0.55));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    osc.connect(og); og.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.11);
    this.playFootstep(surface, 0, 0);
  }

  playRicochet(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const att = this.attenuate(dist, 26);
    if (att <= 0.03) return;
    if (!this._canTriggerCue('ricochet', 0.045)) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.22, pan);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2600 + Math.random() * 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.48, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    n.connect(f); f.connect(g); g.connect(out);
    this._startNoise(n, now, 0.05);
  }

  // Distinct surface-aware bullet impact acoustics (35ms throttle prevents shotgun/spray stacking!)
  playImpact(surface = 'stone', dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const att = this.attenuate(dist, 30);
    if (att <= 0.025) return;
    if (!this._canTriggerCue('impact', 0.035)) return;

    const s = String(surface || 'stone').toLowerCase();
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.34, pan);

    if (s === 'wood') {
      // Hollow woody door/crate thock + fibrous splinter snap
      const body = this.ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(340 + Math.random() * 60, now);
      body.frequency.exponentialRampToValueAtTime(110, now + 0.052);
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.42, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      body.connect(bg); bg.connect(out);
      body.start(now); body.stop(now + 0.064);

      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1480 + Math.random() * 280, now);
      bp.frequency.exponentialRampToValueAtTime(580, now + 0.068);
      bp.Q.value = 1.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.50, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      this._startNoise(n, now, 0.08);
      return;
    }

    if (s === 'metal') {
      // Crisp metallic clang + bright spark ping
      const fBase = 2250 + Math.random() * 420;
      for (const [mult, endMult, vol, dur] of [[1.0, 0.84, 0.34, 0.115], [1.62, 1.44, 0.20, 0.09]]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fBase * mult, now);
        osc.frequency.exponentialRampToValueAtTime(fBase * endMult, now + dur);
        const og = this.ctx.createGain();
        og.gain.setValueAtTime(vol, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(og); og.connect(out);
        osc.start(now); osc.stop(now + dur + 0.01);
      }
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      n.connect(hp); hp.connect(ng); ng.connect(out);
      this._startNoise(n, now, 0.042);
      return;
    }

    if (s === 'snow' || s === 'ice') {
      // Muffled cold thud + crystalline ice/powder spray
      const thud = this.ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(155, now);
      thud.frequency.exponentialRampToValueAtTime(56, now + 0.048);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.32, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.054);
      thud.connect(tg); tg.connect(out);
      thud.start(now); thud.stop(now + 0.06);

      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2450 + Math.random() * 450, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.065);
      bp.Q.value = 1.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.36, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      this._startNoise(n, now, 0.075);
      return;
    }

    if (s === 'sand') {
      // Gritty Dust2 sandstone chip + dry dust burst
      const chip = this.ctx.createOscillator();
      chip.type = 'triangle';
      chip.frequency.setValueAtTime(265 + Math.random() * 45, now);
      chip.frequency.exponentialRampToValueAtTime(92, now + 0.04);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.28, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      chip.connect(cg); cg.connect(out);
      chip.start(now); chip.stop(now + 0.05);

      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1950 + Math.random() * 450, now);
      bp.frequency.exponentialRampToValueAtTime(780, now + 0.055);
      bp.Q.value = 1.3;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.42, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      this._startNoise(n, now, 0.065);
      return;
    }

    // Default 'stone' / concrete crack + brief ricochet zip
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2700 + Math.random() * 900, now);
    bp.Q.value = 2.1;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.46, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    n.connect(bp); bp.connect(ng); ng.connect(out);
    this._startNoise(n, now, 0.055);

    const zip = this.ctx.createOscillator();
    zip.type = 'sine';
    zip.frequency.setValueAtTime(1650 + Math.random() * 450, now);
    zip.frequency.exponentialRampToValueAtTime(680, now + 0.042);
    const zg = this.ctx.createGain();
    zg.gain.setValueAtTime(0.22, now);
    zg.gain.exponentialRampToValueAtTime(0.001, now + 0.046);
    zip.connect(zg); zg.connect(out);
    zip.start(now); zip.stop(now + 0.05);
  }

  playGrenadeBounce(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 28);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.34, pan);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920 + Math.random() * 250, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g); g.connect(out);
    osc.start(now); osc.stop(now + 0.07);
  }

  playExplosion(dist = 0, pan = 0, isC4 = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = isC4 ? 1.0 : this.attenuate(dist, 75);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.85, pan);
    const dur = isC4 ? 2.1 : 1.25;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isC4 ? 95 : 118, now);
    osc.frequency.exponentialRampToValueAtTime(18, now + dur * 0.8);
    const olp = this.ctx.createBiquadFilter();
    olp.type = 'lowpass';
    olp.frequency.value = 340;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.75, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(olp); olp.connect(og); og.connect(out);
    osc.start(now); osc.stop(now + dur);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1150, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + dur);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.85, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    n.connect(lp); lp.connect(ng); ng.connect(out);
    this._startNoise(n, now, dur);
  }

  playFlashbangPop(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 46);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.65, pan);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900, now);
    bp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.8, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    n.connect(bp); bp.connect(g); g.connect(out);
    this._startNoise(n, now, 0.30);
  }

  playFlashbang(intensity = 1.0) {
    this.init();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const safeInt = Number.isFinite(intensity) ? Math.max(0.05, Math.min(1.5, intensity)) : 0.8;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75 * Math.max(0.2, safeInt), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    n.connect(g); g.connect(this.masterGain);
    this._startNoise(n, now, 0.34);

    if (safeInt > 0.25) {
      const ring = this.ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.value = 3950;
      const rg = this.ctx.createGain();
      const ringDur = 1.6 + safeInt * 2.2;
      rg.gain.setValueAtTime(0.20 * safeInt, now);
      rg.gain.exponentialRampToValueAtTime(0.0005, now + ringDur);
      ring.connect(rg); rg.connect(this.masterGain);
      ring.start(now); ring.stop(now + ringDur + 0.05);
    }
  }

  playSmokeHiss(dist = 0, pan = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 34);
    if (att <= 0.03) return;
    const now = this.ctx.currentTime;
    const out = this.createOutput(att * 0.42, pan);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3200, now);
    hp.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
    n.connect(hp); hp.connect(g); g.connect(out);
    this._startNoise(n, now, 1.9);
  }

  // Upgraded C4 beep: accepts remaining `timeLeft` seconds (escalates pitch & crispness in final 10s / final 5s!),
  // while remaining 100% backward-compatible with legacy raw frequency Hz (>200, e.g. keypad tones).
  playC4Beep(dist = 0, pan = 0, timeLeft = 40) {
    this.init();
    if (!this.ctx || this.muted) return;
    const att = this.attenuate(dist, 52);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;

    const val = Number(timeLeft);
    const isRawPitch = Number.isFinite(val) && val > 200;
    if (!isRawPitch && !this._canTriggerCue('c4Beep', 0.080)) return;
    let pitch = 3150;
    let holdDur = 0.070;
    let relDur = 0.035;
    let inFinal10 = false;
    let inFinal5 = false;

    if (isRawPitch) {
      pitch = Math.max(220, Math.min(10000, val));
    } else {
      const t = Number.isFinite(val) ? Math.max(0, val) : 40;
      inFinal10 = t < 10;
      inFinal5 = t < 5;
      if (inFinal5) {
        pitch = 3860 + ((5 - t) / 5) * 520; // Urgent final 5s rise: 3860 -> 4380 Hz
        holdDur = 0.042;
        relDur = 0.018;
      } else if (inFinal10) {
        pitch = 3450 + ((10 - t) / 5) * 330; // Tense final 10s rise: 3450 -> 3780 Hz
        holdDur = 0.056;
        relDur = 0.025;
      } else {
        pitch = 3150 + (1 - Math.min(1, t / 45)) * 280; // Standard steady climb: 3150 -> 3370 Hz
      }
    }

    const gainBoost = inFinal5 ? 0.48 : (inFinal10 ? 0.44 : 0.40);
    const out = this.createOutput(att * gainBoost, pan);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.002);
    g.gain.setValueAtTime(0.42, now + holdDur);
    g.gain.exponentialRampToValueAtTime(0.001, now + holdDur + relDur);
    osc.connect(g); g.connect(out);
    osc.start(now); osc.stop(now + holdDur + relDur + 0.008);

    // Final 10s / 5s CS2 crisp piezo harmonic + micro attack click for unmistakable urgency
    if (inFinal10) {
      const harm = this.ctx.createOscillator();
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(Math.min(16000, pitch * 1.5), now);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7600;
      const hg = this.ctx.createGain();
      const hVol = inFinal5 ? 0.22 : 0.12;
      hg.gain.setValueAtTime(0.001, now);
      hg.gain.linearRampToValueAtTime(hVol, now + 0.0015);
      hg.gain.exponentialRampToValueAtTime(0.001, now + holdDur + relDur * 0.8);
      harm.connect(lp); lp.connect(hg); hg.connect(out);
      harm.start(now); harm.stop(now + holdDur + relDur);

      if (this.noiseBuffer) {
        const clk = this.ctx.createBufferSource();
        clk.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = pitch;
        bp.Q.value = 5.5;
        const cg = this.ctx.createGain();
        cg.gain.setValueAtTime(inFinal5 ? 0.24 : 0.14, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.012);
        clk.connect(bp); bp.connect(cg); cg.connect(out);
        this._startNoise(clk, now, 0.016);
      }
    }
  }

  playC4Keypad() {
    const tones = [2650, 2320, 2500, 2500, 2600, 2180, 2780];
    const pitch = tones[this.c4DigitIdx % tones.length];
    this.c4DigitIdx++;
    this.playC4Beep(0, 0, pitch);
  }

  playRadioChirp() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 3.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    n.connect(bp); bp.connect(g); g.connect(this.masterGain);
    this._startNoise(n, now, 0.095);
  }

  announce(text, highPriority = false) {
    const nowMs = performance.now();
    if (!highPriority && nowMs < this._voicePriorityEnd) {
      // Never interrupt critical Bomb Planted / Round Win announcements with grenade radio chatter!
      this.playRadioChirp();
      return;
    }
    this.playRadioChirp();
    if (!this.voiceEnabled || this.muted || typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      if (highPriority) {
        window.speechSynthesis.cancel();
        this._voicePriorityEnd = nowMs + 2200;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 1.06;
      u.pitch = 0.82;
      u.volume = Math.min(1, this.volume * 0.88);
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }
}

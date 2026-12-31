// BattleBit Remastered × CS2 Stylized Matte Procedural Material Library & Skybox PMREM
// Zero external asset downloads, zero slow CPU Sobel loops (<15ms total startup!), crisp competitive silhouette clarity!
import * as THREE from '../vendor/three.module.min.js';

function makeCanvas(w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Fast deterministic PRNG for clean repeatable BattleBit stylized geometry patterns
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TextureLibrary {
  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, Math.min(4, maxAnisotropy || 4));
    this.baseSets = {};      // type -> { albedo, albedoTex, props }
    this.matCache = {};      // key -> Material (reused across merged static batches & destructibles)
    this.skyCache = {};      // mapName -> { skyTex, envMap, envRT, isRealHdri }
    this.wadOverrides = new Set();
    this._sunbeamTex = null;
  }

  // Instant no-op (zero 1K JPG network I/O in pure-procedural BattleBit pipeline!)
  async preloadPbrTextures(onProgress = null) {
    if (typeof onProgress === 'function') {
      try { onProgress(1, 'battlebit'); } catch (_) {}
    }
  }

  setMaxAnisotropy(val) {
    this.maxAnisotropy = Math.max(1, Math.min(4, val || 4));
  }

  _configureTex(canvas, repX = 1, repY = 1, isColor = true) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = this.maxAnisotropy;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  }

  _cloneSharedTex(baseTex, repX, repY) {
    if (repX === 1 && repY === 1) return baseTex;
    const tex = baseTex.clone();
    tex.repeat.set(repX, repY);
    tex.anisotropy = this.maxAnisotropy;
    tex.version = Math.max(1, baseTex.version);
    return tex;
  }

  _disposeMat(mat) {
    if (!mat) return;
    if (mat.map && mat.map !== this._sunbeamTex && !mat.userData?._sharedBaseMap) {
      mat.map.dispose();
    }
    mat.dispose();
  }

  // Primary material lookup: for (1,1) returns ONE single shared Material per type for maximum draw-call batching!
  getMaterial(type, repeatX = 1, repeatY = 1) {
    if (type === 'site_a') return this.getSiteDecalMaterial('A');
    if (type === 'site_b') return this.getSiteDecalMaterial('B');

    const rx = Math.max(0.25, Math.round(repeatX * 4) / 4);
    const ry = Math.max(0.25, Math.round(repeatY * 4) / 4);
    const key = `${type}_${rx}_${ry}`;
    if (this.matCache[key]) return this.matCache[key];

    const set = this._getBaseSet(type);
    const map = this._cloneSharedTex(set.albedoTex, rx, ry);
    const matParams = {
      map,
      roughness: set.props.roughness,
      metalness: set.props.metalness,
      envMapIntensity: set.props.envMapIntensity
    };
    if (set.props.tint !== undefined) matParams.color = set.props.tint;
    if (set.props.emissive !== undefined) {
      matParams.emissive = set.props.emissive;
      matParams.emissiveIntensity = set.props.emissiveIntensity ?? 0.1;
    }

    const mat = new THREE.MeshStandardMaterial(matParams);
    if (map === set.albedoTex) {
      mat.userData._sharedBaseMap = true;
    }
    this.matCache[key] = mat;
    return mat;
  }

  // Backward-compatible box materials helper (always returns a single shared Material when singleFaceFit is true!)
  getBoxMaterials(type, w, h, d, tileScale = 3.2, singleFaceFit = false) {
    if (singleFaceFit) {
      return this.getMaterial(type, 1, 1);
    }
    const rW = Math.max(0.25, w / tileScale);
    const rH = Math.max(0.25, h / tileScale);
    const rD = Math.max(0.25, d / tileScale);
    const mX = this.getMaterial(type, rD, rH);
    const mY = this.getMaterial(type, rW, rD);
    const mZ = this.getMaterial(type, rW, rH);
    return [mX, mX, mY, mY, mZ, mZ];
  }

  // Crisp flat-tinted BattleBit matte detail material (roof beams, iron straps, barrels, barriers, cables — zero texture bloat!)
  getTintedDetailMaterial(_baseType, colorHex, roughness = 0.86, metalness = 0.06, envMapIntensity = 0.45) {
    const key = `_detail_${colorHex}_${roughness.toFixed(2)}_${metalness.toFixed(2)}_${envMapIntensity.toFixed(2)}`;
    if (this.matCache[key]) return this.matCache[key];
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness,
      metalness,
      envMapIntensity
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Transparent spray-painted bombsite A/B graffiti decal
  getSiteDecalMaterial(letter = 'A') {
    const ch = letter === 'B' ? 'B' : 'A';
    const key = `_site_decal_${ch}`;
    if (this.matCache[key]) return this.matCache[key];
    const decalCanvas = this._makeTransparentSiteDecal(ch);
    const map = this._configureTex(decalCanvas, 1, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Cached red chalk bombsite floor outline material
  getSiteFloorBorderMaterial() {
    const key = '_site_border';
    if (this.matCache[key]) return this.matCache[key];
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd9342b,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Soft Contact AO edge strip material (grounds walls, crates, and pillars cleanly onto floors!)
  getContactAoMaterial(darkness = 0.34) {
    const key = `_ao_${darkness.toFixed(2)}`;
    if (this.matCache[key]) return this.matCache[key];
    const c = makeCanvas(64, 64);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0.0, `rgba(22, 16, 10, ${darkness})`);
    g.addColorStop(0.38, `rgba(22, 16, 10, ${darkness * 0.42})`);
    g.addColorStop(1.0, 'rgba(22, 16, 10, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    this.matCache[key] = mat;
    return mat;
  }

  // 2 Cached Transparent BattleBit Wood Damage Crack Overlays (stage=1 light cracks <66% HP, stage=2 heavy splinter cracks <33% HP)
  getDamageOverlayMaterial(stage = 1) {
    const s = stage >= 2 ? 2 : 1;
    const key = `_dmg_crack_${s}`;
    if (this.matCache[key]) return this.matCache[key];

    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d');
    const rand = mulberry32(s === 1 ? 701 : 709);
    ctx.clearRect(0, 0, S, S);

    // Subtle darkened impact bruise around fracture centers
    const centers = s === 1
      ? [[S * 0.36, S * 0.42], [S * 0.68, S * 0.60]]
      : [[S * 0.30, S * 0.35], [S * 0.65, S * 0.48], [S * 0.45, S * 0.72]];

    for (const [cx, cy] of centers) {
      const bruise = ctx.createRadialGradient(cx, cy, 4, cx, cy, s === 1 ? 54 : 78);
      bruise.addColorStop(0, s === 1 ? 'rgba(26, 14, 6, 0.36)' : 'rgba(18, 9, 4, 0.56)');
      bruise.addColorStop(1, 'rgba(26, 14, 6, 0.0)');
      ctx.fillStyle = bruise;
      ctx.beginPath();
      ctx.arc(cx, cy, s === 1 ? 54 : 78, 0, Math.PI * 2);
      ctx.fill();

      // Radiating angular BattleBit wood fracture lines + bright splintered lip highlight
      const rays = s === 1 ? 5 : 8;
      for (let r = 0; r < rays; r++) {
        const baseAngle = (r / rays) * Math.PI * 2 + (rand() - 0.5) * 0.45;
        let x = cx, y = cy;
        const segs = s === 1 ? 3 : 5;
        const pts = [[x, y]];
        for (let k = 0; k < segs; k++) {
          const step = (s === 1 ? 16 : 20) + rand() * (s === 1 ? 18 : 26);
          const ang = baseAngle + (rand() - 0.5) * 0.55;
          x += Math.cos(ang) * step;
          y += Math.sin(ang) * step;
          pts.push([x, y]);
        }

        // Light exposed raw-wood splinter highlight alongside crack
        ctx.strokeStyle = s === 1 ? 'rgba(246, 212, 152, 0.46)' : 'rgba(250, 218, 160, 0.58)';
        ctx.lineWidth = s === 1 ? 3.5 : 5.0;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        ctx.moveTo(pts[0][0] + 1.5, pts[0][1] + 1.5);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] + 1.5, pts[k][1] + 1.5);
        ctx.stroke();

        // Deep dark split fracture core
        ctx.strokeStyle = s === 1 ? 'rgba(18, 10, 4, 0.88)' : 'rgba(12, 6, 2, 0.96)';
        ctx.lineWidth = s === 1 ? 2.6 : 4.4;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.stroke();

        // Stage 2: jagged cross-splinter branches & chipped dark hole wedge near impact center
        if (s === 2 && pts.length > 2) {
          const bp = pts[1];
          const bAng = baseAngle + (rand() < 0.5 ? 0.9 : -0.9);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(bp[0], bp[1]);
          ctx.lineTo(bp[0] + Math.cos(bAng) * 24, bp[1] + Math.sin(bAng) * 24);
          ctx.stroke();
        }
      }

      // Stage 2: punched splinter hole right at center
      if (s === 2) {
        ctx.fillStyle = 'rgba(10, 5, 2, 0.88)';
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy - 6);
        ctx.lineTo(cx + 8, cy - 11);
        ctx.lineTo(cx + 14, cy + 5);
        ctx.lineTo(cx - 4, cy + 12);
        ctx.closePath();
        ctx.fill();
      }
    }

    const tex = this._configureTex(c, 1, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Lightweight volumetric-feel sunlit dust shaft material (ONE shared 64x128 alpha texture!)
  getSunbeamMaterial(opacity = 0.13, colorHex = 0xffe6b0) {
    const key = `_sunbeam_${opacity.toFixed(2)}_${colorHex}`;
    if (this.matCache[key]) return this.matCache[key];
    if (!this._sunbeamTex) {
      const w = 64, h = 128;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1);
        const vFade = Math.sin(Math.min(1, v * 5.0) * Math.PI * 0.5) * Math.pow(1 - v, 1.45);
        for (let x = 0; x < w; x++) {
          const u = (x / (w - 1)) * 2 - 1;
          const hFade = Math.pow(Math.max(0, 1 - u * u), 1.75);
          const streak = 0.88 + 0.12 * Math.sin(x * 0.48) * Math.cos(x * 0.22 + 1.2);
          const alpha = Math.max(0, Math.min(255, Math.round(vFade * hFade * streak * 255)));
          const idx = (y * w + x) << 2;
          d[idx] = 255; d[idx + 1] = 255; d[idx + 2] = 255; d[idx + 3] = alpha;
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      this._sunbeamTex = tex;
    }
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      map: this._sunbeamTex,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Subtle cool cyan glacial sub-surface bounce glow beneath fy_iceworld pillars
  getIceGlowMaterial(opacity = 0.22, colorHex = 0x5ed8ff) {
    const key = `_iceglow_${opacity.toFixed(2)}_${colorHex}`;
    if (this.matCache[key]) return this.matCache[key];
    const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
    const r = (colorHex >> 16) & 255, g = (colorHex >> 8) & 255, b = colorHex & 255;
    const grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.12, S * 0.5, S * 0.5, S * 0.5);
    grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0.82)`);
    grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.38)`);
    grad.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, 0.10)`);
    grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0.0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Soft feathered snow-drift floor edge blend decal
  getSnowEdgeMaterial(opacity = 0.58) {
    const key = `_snowedge_${opacity.toFixed(2)}`;
    if (this.matCache[key]) return this.matCache[key];
    const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.08, S * 0.5, S * 0.5, S * 0.5);
    grad.addColorStop(0.0, 'rgba(244, 251, 255, 0.90)');
    grad.addColorStop(0.45, 'rgba(232, 246, 255, 0.50)');
    grad.addColorStop(0.78, 'rgba(218, 238, 252, 0.15)');
    grad.addColorStop(1.0, 'rgba(218, 238, 252, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    this.matCache[key] = mat;
    return mat;
  }

  // Sculpted crystalline glacier edge highlight material
  getGlacierRimMaterial() {
    const key = '_glacier_rim';
    if (this.matCache[key]) return this.matCache[key];
    const mat = new THREE.MeshStandardMaterial({
      color: 0xbceaff,
      emissive: 0x165e8c,
      emissiveIntensity: 0.12,
      roughness: 0.30,
      metalness: 0.14,
      envMapIntensity: 1.15
    });
    this.matCache[key] = mat;
    return mat;
  }

  // GoldSrc WAD3 custom texture override support (cleanly replaces base texture & disposes old cached materials!)
  overrideTextureFromCanvas(type, canvas) {
    this.wadOverrides.add(type);
    const existing = this.baseSets[type];
    if (existing && existing.albedoTex) existing.albedoTex.dispose();
    const props = existing ? existing.props : { roughness: 0.90, metalness: 0.04, envMapIntensity: 0.42 };
    const albedoTex = this._configureTex(canvas, 1, 1, true);
    this.baseSets[type] = { albedo: canvas, albedoTex, props };
    for (const k of Object.keys(this.matCache)) {
      if (k.startsWith(type + '_') && /^\d/.test(k.slice(type.length + 1))) {
        this._disposeMat(this.matCache[k]);
        delete this.matCache[k];
      }
    }
  }

  // Weapon wood & brushed steel textures (used by procedural BattleBit weapons)
  getWeaponWoodTexture() {
    if (this.baseSets._weaponWoodTex) return this.baseSets._weaponWoodTex;
    const c = makeCanvas(128, 128), ctx = c.getContext('2d'), rand = mulberry32(881);
    ctx.fillStyle = '#8b5126';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 3) {
      const wave = Math.sin(y * 0.16) * 8 + (rand() - 0.5) * 10;
      ctx.fillStyle = `rgba(${102 + wave}, ${54 + wave * 0.5}, ${22 + wave * 0.2}, 0.42)`;
      ctx.fillRect(0, y, 128, 3);
    }
    for (let i = 0; i < 32; i++) {
      ctx.fillStyle = 'rgba(42, 20, 8, 0.22)';
      ctx.fillRect(rand() * 128, rand() * 128, 24 + rand() * 54, 1.5);
    }
    const tex = this._configureTex(c, 1, 1, true);
    this.baseSets._weaponWoodTex = tex;
    return tex;
  }

  getWeaponMetalTexture() {
    if (this.baseSets._weaponMetalTex) return this.baseSets._weaponMetalTex;
    const c = makeCanvas(128, 128), ctx = c.getContext('2d'), rand = mulberry32(991);
    ctx.fillStyle = '#737c86';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) {
      const v = 112 + Math.floor((rand() - 0.5) * 18);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.strokeStyle = 'rgba(225,235,245,0.14)';
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      const x = rand() * 128, y = rand() * 128;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10 + rand() * 24, y + (rand() - 0.5) * 2);
      ctx.stroke();
    }
    const tex = this._configureTex(c, 1, 1, true);
    this.baseSets._weaponMetalTex = tex;
    return tex;
  }

  // =========================================================================
  // Fast (<12ms) Crisp BattleBit Sky Dome & PMREM Environment Map Generator
  // =========================================================================
  getSkyAndEnvironment(mapName, renderer, _assetManager = null) {
    if (this.skyCache[mapName]) return this.skyCache[mapName];

    const skyCanvas = mapName === 'fy_iceworld'
      ? this._makeIceworldSkybox()
      : this._makeDust2Skybox();
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.mapping = THREE.EquirectangularReflectionMapping;
    skyTex.colorSpace = THREE.SRGBColorSpace;
    skyTex.minFilter = THREE.LinearFilter;
    skyTex.magFilter = THREE.LinearFilter;
    skyTex.generateMipmaps = false;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(skyTex);
    pmrem.dispose();

    const bundle = { skyTex, envMap: envRT.texture, envRT, isRealHdri: false };
    this.skyCache[mapName] = bundle;
    return bundle;
  }

  _makeDust2Skybox() {
    const w = 512, h = 256;
    const c = makeCanvas(w, h), ctx = c.getContext('2d'), rand = mulberry32(2003);

    // Clean sunlit BattleBit desert sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#3a7ec4');
    grad.addColorStop(0.24, '#79b2e0');
    grad.addColorStop(0.43, '#e8d7b4');
    grad.addColorStop(0.50, '#faeac6');
    grad.addColorStop(0.55, '#dcbc8b');
    grad.addColorStop(1.00, '#aa8a5d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Bright crisp desert sun disc & warm corona
    const sunX = w * 0.22, sunY = h * 0.27;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 82);
    sunGlow.addColorStop(0.00, 'rgba(255, 254, 240, 1.0)');
    sunGlow.addColorStop(0.16, 'rgba(255, 238, 184, 0.84)');
    sunGlow.addColorStop(0.45, 'rgba(255, 210, 138, 0.26)');
    sunGlow.addColorStop(1.00, 'rgba(255, 198, 118, 0.0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // Crisp low-poly stylized high-altitude clouds
    ctx.fillStyle = 'rgba(255, 248, 232, 0.30)';
    for (let i = 0; i < 18; i++) {
      const cx = rand() * w, cy = h * (0.14 + rand() * 0.24);
      const cw = 36 + rand() * 82, ch = 6 + rand() * 12;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw * 0.5, ch * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stylized low-poly desert ridges & adobe silhouette horizon
    ctx.fillStyle = '#c8a97d';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.53);
    for (let x = 0; x <= w; x += 16) {
      const ridge = Math.sin(x * 0.024) * 8 + Math.sin(x * 0.074) * 4 + Math.cos(x * 0.012) * 6;
      ctx.lineTo(x, h * 0.495 - Math.abs(ridge) * 0.65);
    }
    ctx.lineTo(w, h * 0.56); ctx.lineTo(0, h * 0.56); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(176, 144, 102, 0.52)';
    for (let i = 0; i < 20; i++) {
      const bx = rand() * w, bw = 8 + rand() * 16, bh = 6 + rand() * 14;
      ctx.fillRect(bx, h * 0.505 - bh, bw, bh + 6);
    }
    return c;
  }

  _makeIceworldSkybox() {
    const w = 512, h = 256;
    const c = makeCanvas(w, h), ctx = c.getContext('2d'), rand = mulberry32(1602);

    // Crisp BattleBit alpine winter sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#1e5082');
    grad.addColorStop(0.25, '#548ec4');
    grad.addColorStop(0.44, '#c2e3f7');
    grad.addColorStop(0.50, '#ebf7ff');
    grad.addColorStop(0.56, '#b4d0e4');
    grad.addColorStop(1.00, '#7a9bb4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Crisp winter sun halo
    const sunX = w * 0.72, sunY = h * 0.25;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 72);
    sunGlow.addColorStop(0.00, 'rgba(255, 255, 255, 1.0)');
    sunGlow.addColorStop(0.20, 'rgba(232, 248, 255, 0.78)');
    sunGlow.addColorStop(0.55, 'rgba(182, 224, 250, 0.24)');
    sunGlow.addColorStop(1.00, 'rgba(182, 224, 250, 0.0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // Crisp stylized alpine snow-capped faceted mountain ring
    ctx.fillStyle = '#92b6d2';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.53);
    for (let x = 0; x <= w; x += 16) {
      const peak = Math.abs(Math.sin(x * 0.03 + 1.1)) * 18 + Math.abs(Math.sin(x * 0.082)) * 9;
      ctx.lineTo(x, h * 0.505 - peak);
    }
    ctx.lineTo(w, h * 0.56); ctx.lineTo(0, h * 0.56); ctx.closePath();
    ctx.fill();

    // Sunlit white snow ridges
    ctx.strokeStyle = 'rgba(246, 252, 255, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const peak = Math.abs(Math.sin(x * 0.03 + 1.1)) * 18 + Math.abs(Math.sin(x * 0.082)) * 9;
      if (x === 0) ctx.moveTo(x, h * 0.505 - peak);
      else ctx.lineTo(x, h * 0.505 - peak);
    }
    ctx.stroke();

    // Subtle soft winter clouds
    ctx.fillStyle = 'rgba(246, 252, 255, 0.34)';
    for (let i = 0; i < 16; i++) {
      const cx = rand() * w, cy = h * (0.12 + rand() * 0.25);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + rand() * 44, 5 + rand() * 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  // =========================================================================
  // BattleBit Crisp Matte Procedural Surface Builders (Zero CPU Sobel Loops!)
  // =========================================================================
  _getBaseSet(type) {
    if (this.baseSets[type]) return this.baseSets[type];
    let albedo, props;

    switch (type) {
      case 'dust_sand':
        albedo = this._makeDustSand();
        props = { roughness: 0.94, metalness: 0.02, envMapIntensity: 0.38 };
        break;
      case 'dust_wall':
        albedo = this._makeDustWall();
        props = { roughness: 0.92, metalness: 0.02, envMapIntensity: 0.38 };
        break;
      case 'dust_wall_b':
        albedo = this._makeDustWallBrick();
        props = { roughness: 0.90, metalness: 0.02, envMapIntensity: 0.38 };
        break;
      case 'dust_tunnel':
        albedo = this._makeDustTunnel();
        props = { roughness: 0.92, metalness: 0.04, envMapIntensity: 0.42 };
        break;
      case 'dust_tile':
        albedo = this._makeDustTile();
        props = { roughness: 0.88, metalness: 0.02, envMapIntensity: 0.44 };
        break;
      case 'wood_crate':
        albedo = this._makeWoodCrate();
        props = { roughness: 0.84, metalness: 0.06, envMapIntensity: 0.48 };
        break;
      case 'metal_crate':
        albedo = this._makeMetalCrate();
        props = { roughness: 0.52, metalness: 0.48, envMapIntensity: 0.95 };
        break;
      case 'wood_door':
        albedo = this._makeWoodDoor();
        props = { roughness: 0.82, metalness: 0.10, envMapIntensity: 0.52 };
        break;
      case 'ice_floor':
        albedo = this._makeIceFloor();
        props = { roughness: 0.82, metalness: 0.04, envMapIntensity: 0.72 };
        break;
      case 'ice_block':
        albedo = this._makeIceBlock();
        props = { roughness: 0.36, metalness: 0.12, envMapIntensity: 1.05, emissive: 0x0a3a5c, emissiveIntensity: 0.10 };
        break;
      case 'ice_wall':
        albedo = this._makeIceWall();
        props = { roughness: 0.84, metalness: 0.05, envMapIntensity: 0.78 };
        break;
      case 'ice_trim':
        albedo = this._makeIceTrim();
        props = { roughness: 0.48, metalness: 0.46, envMapIntensity: 0.95 };
        break;
      default:
        albedo = this._makeDustWall();
        props = { roughness: 0.92, metalness: 0.02, envMapIntensity: 0.38 };
    }

    const albedoTex = this._configureTex(albedo, 1, 1, true);
    const set = { albedo, albedoTex, props };
    this.baseSets[type] = set;
    return set;
  }

  _makeTransparentSiteDecal(letter) {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S * 0.5, S * 0.5);
    ctx.rotate(-0.04);
    ctx.strokeStyle = 'rgba(135, 16, 14, 0.36)';
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(0, 0, 88, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(205, 30, 24, 0.88)';
    ctx.lineWidth = 7.5;
    ctx.beginPath(); ctx.arc(0, 0, 88, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(208, 30, 24, 0.92)';
    ctx.font = 'bold 132px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 0, 8);
    ctx.restore();
    return c;
  }

  _makeDustSand() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(11);
    // Clean sunlit BattleBit golden desert sand (high CT/T silhouette clarity!)
    ctx.fillStyle = '#e5cca0';
    ctx.fillRect(0, 0, S, S);

    // Stylized soft wind-sculpted desert sand ripples
    const stripes = 8, sh = S / stripes;
    for (let i = 0; i < stripes; i++) {
      const y0 = i * sh;
      const g = ctx.createLinearGradient(0, y0, 0, y0 + sh);
      g.addColorStop(0.00, 'rgba(255, 242, 212, 0.22)');
      g.addColorStop(0.45, 'rgba(229, 204, 160, 0.00)');
      g.addColorStop(0.78, 'rgba(176, 144, 96, 0.16)');
      g.addColorStop(1.00, 'rgba(255, 242, 212, 0.22)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, S, sh);
    }

    // Sparse low-frequency half-buried pale desert pavers & clean sand pebbles
    const step = S / 4;
    for (let r = 0; r < 4; r++) {
      const off = (r % 2) * (step * 0.5);
      for (let col = -1; col <= 4; col++) {
        if (rand() < 0.52) continue;
        const x = col * step + off, y = r * step;
        ctx.fillStyle = 'rgba(214, 186, 140, 0.38)';
        ctx.fillRect(x + 4, y + 4, step - 8, step - 8);
        ctx.strokeStyle = 'rgba(156, 126, 82, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 4, y + 4, step - 8, step - 8);
      }
    }
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(152, 122, 78, 0.22)' : 'rgba(255, 246, 224, 0.28)';
      ctx.fillRect(rand() * S, rand() * S, 2 + rand() * 3, 2 + rand() * 2);
    }
    return c;
  }

  _makeDustWall() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(21);
    // Crisp bright BattleBit sunlit desert sandstone stucco (zero muddy blotches!)
    ctx.fillStyle = '#ebd5ad';
    ctx.fillRect(0, 0, S, S);

    // Clean large ashlar masonry blocks with subtle value shifts
    const rows = 4, rh = S / rows, bw = 128;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * 64;
      for (let x = -bw; x < S + bw; x += bw) {
        const bx = x + off, by = r * rh;
        const s = (rand() - 0.5) * 10;
        ctx.fillStyle = `rgb(${Math.round(235 + s)}, ${Math.round(213 + s * 0.9)}, ${Math.round(173 + s * 0.75)})`;
        ctx.fillRect(bx + 1.5, by + 1.5, bw - 3, rh - 3);
        // Subtle sunlit top bevel + mortar line
        ctx.fillStyle = 'rgba(255, 246, 224, 0.34)';
        ctx.fillRect(bx + 1.5, by + 1.5, bw - 3, 2);
        ctx.fillStyle = 'rgba(158, 130, 88, 0.24)';
        ctx.fillRect(bx, by + rh - 1.5, bw, 1.5);
        ctx.fillRect(bx, by, 1.5, rh);
      }
    }

    // Subtle matte dust speckles (clean, zero clutter)
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(170, 140, 96, 0.10)' : 'rgba(255, 248, 228, 0.12)';
      ctx.fillRect(rand() * S, rand() * S, 6 + rand() * 14, 4 + rand() * 8);
    }
    return c;
  }

  _makeDustWallBrick() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(31);
    // Crisp golden-ochre dressed sandstone trim blocks (cornices, archways, baseboards, parapets)
    ctx.fillStyle = '#a48458';
    ctx.fillRect(0, 0, S, S);

    const rows = 6, rh = S / rows, bw = 64;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let x = -bw; x < S + bw; x += bw) {
        const bx = x + off, by = r * rh;
        const s = (rand() - 0.5) * 14;
        ctx.fillStyle = `rgb(${Math.round(216 + s)}, ${Math.round(184 + s * 0.88)}, ${Math.round(134 + s * 0.72)})`;
        ctx.fillRect(bx + 2, by + 2, bw - 4, rh - 4);
        ctx.fillStyle = 'rgba(255, 244, 218, 0.32)';
        ctx.fillRect(bx + 2, by + 2, bw - 4, 2.5);
        ctx.fillStyle = 'rgba(112, 86, 52, 0.26)';
        ctx.fillRect(bx + 2, by + rh - 4, bw - 4, 2);
      }
    }
    return c;
  }

  _makeDustTunnel() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(41);
    // Clean warm-slate interior sandstone ashlar (authentic tunnel depth + readable silhouettes!)
    ctx.fillStyle = '#7c7060';
    ctx.fillRect(0, 0, S, S);

    const rows = 5, rh = S / rows, bw = 85.33;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let x = -bw; x < S + bw; x += bw) {
        const bx = x + off, by = r * rh;
        const s = (rand() - 0.5) * 14;
        ctx.fillStyle = `rgb(${Math.round(170 + s)}, ${Math.round(154 + s * 0.92)}, ${Math.round(132 + s * 0.82)})`;
        ctx.fillRect(bx + 2, by + 2, bw - 4, rh - 4);
        ctx.fillStyle = 'rgba(240, 228, 206, 0.20)';
        ctx.fillRect(bx + 2, by + 2, bw - 4, 2.5);
        ctx.fillStyle = 'rgba(62, 52, 40, 0.28)';
        ctx.fillRect(bx + 2, by + rh - 4, bw - 4, 2);
      }
    }
    return c;
  }

  _makeDustTile() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(51);
    // Clean bright BattleBit sandstone plaza flagstones (A Site, T Spawn, Catwalk, B Platform)
    ctx.fillStyle = '#b4986d';
    ctx.fillRect(0, 0, S, S);

    const n = 4, step = S / n;
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        const x = col * step, y = r * step;
        const even = (r + col) % 2 === 0;
        const s = (rand() - 0.5) * 8;
        ctx.fillStyle = even
          ? `rgb(${Math.round(238 + s)},${Math.round(218 + s * 0.9)},${Math.round(182 + s * 0.75)})`
          : `rgb(${Math.round(226 + s)},${Math.round(206 + s * 0.9)},${Math.round(170 + s * 0.75)})`;
        ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
        ctx.fillStyle = 'rgba(255, 248, 230, 0.30)';
        ctx.fillRect(x + 2, y + 2, step - 4, 2);
        ctx.fillRect(x + 2, y + 2, 2, step - 4);
        ctx.strokeStyle = 'rgba(148, 122, 82, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 7, y + 7, step - 14, step - 14);
      }
    }
    return c;
  }

  _makeWoodCrate() {
    const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(61);
    // Bold crisp BattleBit sunlit pine military ordnance crate (instantly recognizable destructible cover!)
    ctx.fillStyle = '#c89658';
    ctx.fillRect(0, 0, S, S);

    const planks = 8, ph = S / planks;
    for (let i = 0; i < planks; i++) {
      const py = i * ph;
      const tone = (rand() - 0.5) * 16;
      ctx.fillStyle = `rgb(${Math.round(202 + tone)}, ${Math.round(152 + tone * 0.78)}, ${Math.round(92 + tone * 0.55)})`;
      ctx.fillRect(0, py, S, ph - 3);
      ctx.fillStyle = 'rgba(255, 238, 198, 0.32)';
      ctx.fillRect(0, py + 1, S, 3);
      for (let g = 0; g < 10; g++) {
        ctx.fillStyle = g % 2 === 0 ? 'rgba(104,66,30,0.14)' : 'rgba(244,210,156,0.16)';
        ctx.fillRect(0, py + 5 + rand() * (ph - 10), S, 2);
      }
      ctx.fillStyle = '#523518';
      ctx.fillRect(0, py + ph - 3, S, 3);
    }

    // Crisp diagonal timber cross-brace
    ctx.save();
    ctx.strokeStyle = '#9c6e3b';
    ctx.lineWidth = 48;
    ctx.beginPath(); ctx.moveTo(44, 44); ctx.lineTo(S - 44, S - 44); ctx.stroke();
    ctx.strokeStyle = '#d0a064';
    ctx.lineWidth = 34;
    ctx.beginPath(); ctx.moveTo(44, 44); ctx.lineTo(S - 44, S - 44); ctx.stroke();
    ctx.strokeStyle = '#4a2f14';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(64, 24); ctx.lineTo(S - 24, S - 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(24, 64); ctx.lineTo(S - 64, S - 24); ctx.stroke();
    ctx.restore();

    // Outer heavy timber border frame
    const fw = 52;
    ctx.fillStyle = '#ab7b45';
    ctx.fillRect(0, 0, S, fw);
    ctx.fillRect(0, S - fw, S, fw);
    ctx.fillRect(0, 0, fw, S);
    ctx.fillRect(S - fw, 0, fw, S);

    ctx.strokeStyle = '#472d14';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, S - 4, S - 4);
    ctx.strokeRect(fw, fw, S - fw * 2, S - fw * 2);
    ctx.strokeStyle = 'rgba(255, 232, 182, 0.44)';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, S - 12, S - 12);

    // High-contrast forged gunmetal-iron corner brackets with crisp rivets
    const drawCorner = (x, y) => {
      ctx.fillStyle = 'rgba(20, 12, 4, 0.65)';
      ctx.fillRect(x + 2, y + 2, 40, 40);
      ctx.fillStyle = '#293038';
      ctx.fillRect(x, y, 38, 38);
      ctx.fillStyle = '#c4d2de';
      ctx.fillRect(x + 1, y + 1, 36, 2.5);
      ctx.fillRect(x + 1, y + 1, 2.5, 36);
      ctx.strokeStyle = '#101418';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 38, 38);
      for (const [rx, ry] of [[x + 10, y + 10], [x + 28, y + 10], [x + 10, y + 28], [x + 28, y + 28]]) {
        ctx.fillStyle = '#0e1114';
        ctx.beginPath(); ctx.arc(rx + 1, ry + 1, 3.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#a4b2be';
        ctx.beginPath(); ctx.arc(rx, ry, 3.0, 0, Math.PI * 2); ctx.fill();
      }
    };
    drawCorner(7, 7); drawCorner(S - 45, 7);
    drawCorner(7, S - 45); drawCorner(S - 45, S - 45);

    // Bold dark military stencil
    ctx.fillStyle = 'rgba(24, 14, 6, 0.86)';
    ctx.font = 'bold 34px Consolas, monospace';
    ctx.fillText('CS-1.6', 74, S - 76);
    ctx.font = 'bold 20px Consolas, monospace';
    ctx.fillText('ORDNANCE // 7.62MM', 74, 100);
    ctx.fillRect(S - 115, 76, 38, 5);
    ctx.fillText('▲ ▲', S - 116, 108);
    return c;
  }

  _makeMetalCrate() {
    const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
    // Iconic BattleBit matte blue-slate tactical shipping container (visually distinct indestructible metal!)
    ctx.fillStyle = '#566f7d';
    ctx.fillRect(0, 0, S, S);

    for (let x = 44; x < S - 44; x += 36) {
      const rg = ctx.createLinearGradient(x, 0, x + 36, 0);
      rg.addColorStop(0.00, '#3a4e59');
      rg.addColorStop(0.28, '#6a8797');
      rg.addColorStop(0.50, '#7f9fae');
      rg.addColorStop(0.75, '#4f6875');
      rg.addColorStop(1.00, '#33454f');
      ctx.fillStyle = rg;
      ctx.fillRect(x, 42, 36, S - 84);
    }

    ctx.strokeStyle = '#3f535e';
    ctx.lineWidth = 42;
    ctx.strokeRect(21, 21, S - 42, S - 42);
    ctx.strokeStyle = '#222f36';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, S - 4, S - 4);
    ctx.strokeRect(42, 42, S - 84, S - 84);
    ctx.strokeStyle = 'rgba(210, 232, 244, 0.34)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(6, 6, S - 12, S - 12);

    for (let p = 56; p < S - 48; p += 44) {
      const drawRivet = (rx, ry) => {
        ctx.fillStyle = '#1f2b32';
        ctx.beginPath(); ctx.arc(rx + 1, ry + 1, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9db7c4';
        ctx.beginPath(); ctx.arc(rx, ry, 4.4, 0, Math.PI * 2); ctx.fill();
      };
      drawRivet(p, 21); drawRivet(p, S - 21);
      drawRivet(21, p); drawRivet(S - 21, p);
    }

    ctx.fillStyle = '#ecc648';
    ctx.fillRect(62, S - 96, 142, 24);
    ctx.fillStyle = '#1c2428';
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.fillText('US-MIL 16A', 74, S - 79);
    return c;
  }

  _makeWoodDoor() {
    const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(81);
    // Warm sunlit weathered oak double door planks (crisp CT/T silhouette contrast!)
    ctx.fillStyle = '#9a683a';
    ctx.fillRect(0, 0, S, S);

    const cols = 8, cw = S / cols;
    for (let i = 0; i < cols; i++) {
      const px = i * cw;
      const t = (rand() - 0.5) * 16;
      ctx.fillStyle = `rgb(${Math.round(156 + t)}, ${Math.round(108 + t * 0.75)}, ${Math.round(62 + t * 0.55)})`;
      ctx.fillRect(px, 0, cw - 3, S);
      ctx.fillStyle = 'rgba(235, 194, 140, 0.20)';
      ctx.fillRect(px + 1, 0, 3, S);
      for (let g = 0; g < 12; g++) {
        ctx.fillStyle = g % 2 === 0 ? 'rgba(66,38,16,0.16)' : 'rgba(214,164,106,0.14)';
        ctx.fillRect(px + 4 + rand() * (cw - 9), 0, 2, S);
      }
      ctx.fillStyle = '#3c2410';
      ctx.fillRect(px + cw - 3, 0, 3, S);
    }

    // Forged iron hinge straps & door ring handle
    const drawStrap = (y) => {
      ctx.fillStyle = '#2d3339';
      ctx.fillRect(0, y, S, 34);
      ctx.fillStyle = 'rgba(196, 210, 222, 0.25)';
      ctx.fillRect(0, y, S, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y + 34, S, 5);
      for (let x = 28; x < S; x += 64) {
        ctx.fillStyle = '#15181c';
        ctx.fillRect(x - 1, y + 10, 14, 14);
        ctx.fillStyle = '#7e8892';
        ctx.fillRect(x, y + 9, 12, 12);
      }
    };
    drawStrap(74);
    drawStrap(S - 110);

    ctx.strokeStyle = '#23282e';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(S * 0.82, S * 0.52, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#8b96a0';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(S * 0.82, S * 0.52, 24, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();

    ctx.strokeStyle = '#472c15';
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, S - 16, S - 16);
    return c;
  }

  _makeIceFloor() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(101);
    // Crisp bright BattleBit packed snow floor with clean ice tile borders
    ctx.fillStyle = '#e4f3fc';
    ctx.fillRect(0, 0, S, S);

    const n = 4, step = S / n;
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        const x = col * step, y = r * step;
        const even = (r + col) % 2 === 0;
        ctx.fillStyle = even ? '#edf7fe' : '#dfeffa';
        ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 3.5, y + 3.5, step - 7, step - 7);
        ctx.strokeStyle = 'rgba(128, 174, 206, 0.34)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, step - 2, step - 2);
      }
    }

    // Subtle crisp diagonal ice glints
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.50)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 20; i++) {
      const sx = rand() * S, sy = rand() * S;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 18 + rand() * 28, sy + 10 + rand() * 18);
      ctx.stroke();
    }
    return c;
  }

  _makeIceBlock() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), rand = mulberry32(111);
    // Vibrant sculpted BattleBit crystalline alpine glacier facets & internal ice veins
    const bg = ctx.createLinearGradient(0, 0, S, S);
    bg.addColorStop(0.0, '#88d6f6');
    bg.addColorStop(0.5, '#5cbbe6');
    bg.addColorStop(1.0, '#419ed0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, S, S);

    const rows = 4, cols = 4, cw = S / cols, ch = S / rows;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x0 = col * cw, y0 = r * ch;
        const sx = x0 + cw * (0.28 + rand() * 0.44);
        const sy = y0 + ch * (0.28 + rand() * 0.44);
        const bright = rand() > 0.45;

        // Cleaved low-poly crystal facets
        ctx.fillStyle = bright ? 'rgba(224, 249, 255, 0.30)' : 'rgba(24, 102, 152, 0.22)';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + cw, y0); ctx.lineTo(sx, sy); ctx.closePath(); ctx.fill();

        ctx.fillStyle = bright ? 'rgba(32, 118, 170, 0.20)' : 'rgba(210, 246, 255, 0.26)';
        ctx.beginPath(); ctx.moveTo(x0 + cw, y0 + ch); ctx.lineTo(x0, y0 + ch); ctx.lineTo(sx, sy); ctx.closePath(); ctx.fill();

        // Crisp glowing crystal fracture veins
        ctx.strokeStyle = 'rgba(244, 253, 255, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(sx, sy); ctx.lineTo(x0 + cw, y0 + ch); ctx.stroke();

        // Block seam bevel
        ctx.strokeStyle = 'rgba(34, 108, 154, 0.34)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
      }
    }
    return c;
  }

  _makeIceWall() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d');
    // Pale arctic frosted perimeter bunker panels (clearly distinct from deep cyan central pillars + crisp silhouette contrast!)
    const wg = ctx.createLinearGradient(0, 0, 0, S);
    wg.addColorStop(0.0, '#e8f5fc');
    wg.addColorStop(0.6, '#cde6f6');
    wg.addColorStop(1.0, '#b2d5eb');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, S, S);

    // Clean horizontal frost strata & panel joints
    for (let y = 32; y < S; y += 64) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(0, y, S, 6);
      ctx.fillStyle = 'rgba(98, 144, 178, 0.32)';
      ctx.fillRect(0, y + 6, S, 2);
      for (let x = 0; x < S; x += 64) {
        ctx.fillStyle = 'rgba(98, 144, 178, 0.24)';
        ctx.fillRect(x, y, 2, 64);
      }
    }

    // Crisp packed snow top band
    ctx.fillStyle = '#f5fbff';
    ctx.fillRect(0, 0, S, 22);
    return c;
  }

  _makeIceTrim() {
    const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d');
    const mg = ctx.createLinearGradient(0, 0, S, S);
    mg.addColorStop(0.0, '#7c9eb8');
    mg.addColorStop(0.5, '#6285a0');
    mg.addColorStop(1.0, '#4c6d86');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, S, S);

    ctx.strokeStyle = '#334d61';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, S - 10, S - 10);
    ctx.strokeStyle = 'rgba(230, 246, 255, 0.36)';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, S - 24, S - 24);
    return c;
  }

  // Complete GPU memory cleanup for all cached materials, textures, and PMREM skyboxes
  dispose() {
    for (const k of Object.keys(this.matCache)) {
      this._disposeMat(this.matCache[k]);
      delete this.matCache[k];
    }
    if (this._sunbeamTex) {
      this._sunbeamTex.dispose();
      this._sunbeamTex = null;
    }
    for (const k of Object.keys(this.baseSets)) {
      const s = this.baseSets[k];
      if (s && s.isTexture) {
        s.dispose();
      } else if (s && s.albedoTex) {
        s.albedoTex.dispose();
      }
      delete this.baseSets[k];
    }
    for (const k of Object.keys(this.skyCache)) {
      const b = this.skyCache[k];
      if (b.skyTex) b.skyTex.dispose();
      if (b.envRT) b.envRT.dispose();
      delete this.skyCache[k];
    }
  }
}

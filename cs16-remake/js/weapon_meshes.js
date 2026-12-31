// BattleBit Remastered x CS2 Hard-Surface Low-Poly 3D Weapon Mesh Factory
// Crisp matte-satin hard-surface geometry, TRUE front-to-back open iron/holo/scope sights (zero -Z blocking!),
// deterministic pixel-exact userData.sightPos & userData.eyeRelief, and axial silencerCyl spin on M4A1/USP!
import * as THREE from '../vendor/three.module.min.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeReceiverTexture(style = 'ak') {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  if (style === 'ak') {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#30353c'); g.addColorStop(0.5, '#23272d'); g.addColorStop(1, '#191c21');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#3b4149';
    for (let x = 44; x < 156; x += 20) ctx.fillRect(x, 12, 8, 26);
    ctx.fillStyle = '#14171a';
    ctx.beginPath(); ctx.ellipse(138, 84, 18, 8, 0, 0, Math.PI * 2); ctx.fill();
    for (const [rx, ry] of [[24, 60], [24, 96], [70, 64], [104, 98], [186, 64], [202, 94]]) {
      ctx.fillStyle = '#535b64'; ctx.beginPath(); ctx.arc(rx, ry, 3.2, 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'm4') {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#2e333a'); g.addColorStop(0.5, '#22262c'); g.addColorStop(1, '#181b20');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#121518'; ctx.fillRect(0, 58, 256, 3);
    ctx.fillStyle = '#111316'; ctx.fillRect(92, 22, 62, 22);
    ctx.fillStyle = '#626a73'; ctx.fillRect(102, 25, 36, 16);
    for (const [px, py] of [[40, 74], [188, 74], [76, 92]]) {
      ctx.fillStyle = '#4c545e'; ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'deagle') {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#eef3f8'); g.addColorStop(0.4, '#cfd8e2'); g.addColorStop(0.75, '#a2adb9'); g.addColorStop(1, '#c0cad5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    for (let x = 22; x < 74; x += 8) {
      ctx.fillStyle = '#5a6470';
      ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x + 4, 22); ctx.lineTo(x - 4, 98); ctx.lineTo(x - 8, 98); ctx.closePath(); ctx.fill();
    }
  } else {
    // Crisp warm laminated AK walnut wood (clean low-frequency BattleBit readability)
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#9e5c2b'); g.addColorStop(0.5, '#83481e'); g.addColorStop(1, '#663413');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(52,22,8,0.22)' : 'rgba(205,134,74,0.16)';
      ctx.fillRect(0, y, 256, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeC4LcdTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2d4428';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#182415';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 120);
  ctx.fillStyle = '#a8f88b';
  ctx.font = 'bold 48px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('7355608', 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGripTexture(baseHex = '#2a2e34') {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1.5;
  for (let i = -64; i < 128; i += 8) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 64, 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + 64, 0); ctx.lineTo(i, 64); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Extrude a crisp beveled 2D side profile (shape X = -Z forward, shape Y = +Y up), centered on X=0
function extrudeSideProfile(points, thickness, mat, bevel = 0.003, holes = []) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();

  for (const hPts of holes) {
    const hole = new THREE.Path();
    hole.moveTo(hPts[0][0], hPts[0][1]);
    for (let i = 1; i < hPts.length; i++) hole.lineTo(hPts[i][0], hPts[i][1]);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 8
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const szZ = Math.max(0.01, bb.max.z - bb.min.z);
  const szY = Math.max(0.01, bb.max.y - bb.min.y);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (bb.max.z - pos.getZ(i)) / szZ, (pos.getY(i) - bb.min.y) / szY);
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function latheBarrel(profileRZ, mat, segs = 12) {
  const pts = profileRZ.map(([r, z]) => new THREE.Vector2(Math.max(0.0005, r), z));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function curvedTube(pts3, radius, mat, tubularSegs = 10, radialSegs = 6) {
  const curve = new THREE.CatmullRomCurve3(pts3.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function addBox(parent, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// =========================================================================
// TRUE FRONT-TO-BACK OPEN SIGHT CONSTRUCTORS (100% clear along -Z on X=0!)
// =========================================================================

// Open U-notch rear iron sight (slim dark posts + bright rear dots, ZERO center occlusion!)
// + unmistakable razor-sharp glowing green tritium front post dead-centered on (0, sightY, frontZ)
function addOpenIronSights(g, M, opts) {
  const {
    sightY,
    rearZ,
    frontZ,
    baseRearY,
    baseFrontY,
    notchHalfW = 0.0088,
    rearPostW = 0.0038,
    rearDepth = 0.011,
    rearParent = null,
    wingedFront = true
  } = opts;

  const rp = rearParent || g;
  const notchFloorY = sightY - 0.0062;
  const baseH = Math.max(0.0025, notchFloorY - baseRearY);
  const baseW = (notchHalfW + rearPostW) * 2;
  // Low slim saddle strictly below U-notch floor
  addBox(rp, baseW, baseH, rearDepth, 0, baseRearY + baseH * 0.5, rearZ, M.sightHood);

  // Slim left & right U-notch rear posts flanking X=0 with crisp 3-dot alignment markers
  const postH = (sightY + 0.0020) - notchFloorY;
  const postX = notchHalfW + rearPostW * 0.5;
  for (const sx of [-1, 1]) {
    addBox(rp, rearPostW, postH, rearDepth, sx * postX, notchFloorY + postH * 0.5, rearZ, M.sightHood);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.0020, 0.0020, 0.0012), M.tritiumRear);
    dot.position.set(sx * postX, sightY - 0.0006, rearZ + rearDepth * 0.5 + 0.0005);
    rp.add(dot);
  }

  // Auto-proportion front glowing green tritium bead to sight radius so BOTH rifles & pistols render a crisp ~5px green bead!
  const sightSpan = Math.max(0.15, Math.abs(rearZ - frontZ));
  const tipW = Math.min(0.0062, Math.max(0.0032, sightSpan * 0.0102));
  const tipH = tipW * 1.15;
  const stemW = tipW * 0.72;

  // Front sight base & clean narrow matte-black center post stem
  const fBaseH = Math.max(0.003, (sightY - 0.011) - baseFrontY);
  addBox(g, wingedFront ? 0.028 : 0.009, fBaseH, 0.013, 0, baseFrontY + fBaseH * 0.5, frontZ, M.sightHood);

  const bladeBottom = baseFrontY + fBaseH;
  const bladeH = Math.max(0.003, (sightY - tipH * 0.45) - bladeBottom);
  addBox(g, stemW, bladeH, 0.0065, 0, bladeBottom + bladeH * 0.5, frontZ, M.sightHood);

  // Unmistakable glowing bright emerald-green tritium front sight bead dead-centered at (0, sightY, frontZ)
  const tip = new THREE.Mesh(new THREE.BoxGeometry(tipW, tipH, 0.0080), M.tritiumGreen);
  tip.position.set(0, sightY, frontZ);
  g.add(tip);

  if (wingedFront) {
    // Generously spaced slim protective ears framing the glowing green bead cleanly without crowding it
    const wingH = (sightY + 0.0055) - bladeBottom;
    for (const sx of [-1, 1]) {
      addBox(g, 0.0022, wingH, 0.010, sx * 0.0148, bladeBottom + wingH * 0.5, frontZ, M.sightHood);
    }
  }
}

// Slim-Rim Open BattleBit Rectangular Holographic Reflex Sight (~38% slimmer walls, spacious panoramic window, crisp red dot on X=0!)
function addBattleBitHoloSight(g, M, opts) {
  const {
    railY,
    sightY,
    centerZ,
    winW = 0.036,
    winH = 0.028,
    frameT = 0.0022,
    depth = 0.036,
    railZ0 = -0.10,
    railZ1 = 0.06
  } = opts;

  // Slim low-profile Picatinny rail spine strictly below optic deck
  const railLen = Math.max(0.04, Math.abs(railZ1 - railZ0));
  const railMidZ = (railZ0 + railZ1) * 0.5;
  addBox(g, 0.019, 0.004, railLen, 0, railY + 0.002, railMidZ, M.sightHood);

  // Compact low-profile optic riser strictly below window bottom (slim width & tapered shoulders)
  const winBot = sightY - winH * 0.5;
  const winTop = sightY + winH * 0.5;
  const riserH = Math.max(0.004, winBot - (railY + 0.0035));
  addBox(g, winW + frameT * 1.4, riserH, depth + 0.008, 0, railY + 0.0035 + riserH * 0.5, centerZ, M.sightHood);

  // Slim 4-bar open BattleBit holographic hood (Left, Right, Top, Bottom -> crisp peripheral awareness!)
  const pillarX = winW * 0.5 + frameT * 0.5;
  addBox(g, frameT, winH + frameT * 1.6, depth, -pillarX, sightY, centerZ, M.sightHood);
  addBox(g, frameT, winH + frameT * 1.6, depth,  pillarX, sightY, centerZ, M.sightHood);
  addBox(g, winW + frameT * 1.8, frameT, depth, 0, winTop + frameT * 0.5, centerZ, M.sightHood);
  addBox(g, winW + frameT * 1.8, frameT * 0.80, depth, 0, winBot - frameT * 0.35, centerZ, M.sightHood);

  // Sleek chamfered BattleBit corner accent brackets (compact low-bulk silhouette)
  for (const sx of [-1, 1]) {
    addBox(g, 0.0020, winH * 0.34, depth * 0.65, sx * (pillarX + frameT * 0.50), winBot + winH * 0.18, centerZ + 0.002, M.gunmetal);
  }

  // Ultra-clear subtle anti-reflective glass window
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(winW - 0.001, winH - 0.001), M.holoGlass);
  glass.position.set(0, sightY, centerZ - depth * 0.15);
  g.add(glass);

  // Razor-sharp glowing red center holographic dot + delicate outer reticle ticks at exact (0, sightY, centerZ)
  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.0020, 0.0020, 0.0012), M.holoRed);
  dot.position.set(0, sightY, centerZ - depth * 0.14);
  g.add(dot);
  const tickOffset = 0.0076;
  const tH = new THREE.BoxGeometry(0.0028, 0.00075, 0.0010);
  const tV = new THREE.BoxGeometry(0.00075, 0.0028, 0.0010);
  const tL = new THREE.Mesh(tH, M.holoRed); tL.position.set(-tickOffset, sightY, centerZ - depth * 0.14);
  const tR = new THREE.Mesh(tH, M.holoRed); tR.position.set( tickOffset, sightY, centerZ - depth * 0.14);
  const tU = new THREE.Mesh(tV, M.holoRed); tU.position.set(0, sightY + tickOffset, centerZ - depth * 0.14);
  const tD = new THREE.Mesh(tV, M.holoRed); tD.position.set(0, sightY - tickOffset, centerZ - depth * 0.14);
  g.add(tL, tR, tU, tD);
}

// Build axial suppressor pivot so silencerCyl.rotation.y spins AXIALLY around the barrel!
function buildAxialSilencer(M, radius, length, muzzleY, startZ) {
  const pivot = new THREE.Group();
  pivot.position.set(0, muzzleY, startZ);
  // Local +Y of pivot points along -Z (barrel forward!)
  pivot.rotation.x = -Math.PI / 2;

  const pts = [
    new THREE.Vector2(radius * 0.80, 0),
    new THREE.Vector2(radius * 1.05, 0.012),
    new THREE.Vector2(radius, 0.025),
    new THREE.Vector2(radius, length - 0.010),
    new THREE.Vector2(radius * 0.88, length),
    new THREE.Vector2(radius * 0.36, length + 0.001)
  ];
  const cyl = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), M.bluedSteel);
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.36, radius * 0.36, 0.006, 10), M.bore);
  bore.position.set(0, length, 0);
  cyl.add(bore);

  pivot.add(cyl);
  pivot.visible = false;
  return { pivot, cyl };
}

let _sharedMats = null;
export function getWeaponMaterials() {
  if (_sharedMats) return _sharedMats;
  const akTex = makeReceiverTexture('ak');
  const m4Tex = makeReceiverTexture('m4');
  const deagleTex = makeReceiverTexture('deagle');
  const woodTex = makeReceiverTexture('wood');
  const gripTex = makeGripTexture('#262b31');
  const awpTex = makeGripTexture('#4b623c');

  _sharedMats = {
    akSteel:      new THREE.MeshStandardMaterial({ color: 0xffffff, map: akTex, metalness: 0.45, roughness: 0.56, envMapIntensity: 0.48 }),
    m4Steel:      new THREE.MeshStandardMaterial({ color: 0xffffff, map: m4Tex, metalness: 0.46, roughness: 0.54, envMapIntensity: 0.50 }),
    deagleChr:    new THREE.MeshStandardMaterial({ color: 0xffffff, map: deagleTex, metalness: 0.88, roughness: 0.24, envMapIntensity: 1.45 }),
    bluedSteel:   new THREE.MeshStandardMaterial({ color: 0x252a30, metalness: 0.55, roughness: 0.48, envMapIntensity: 0.62 }),
    gunmetal:     new THREE.MeshStandardMaterial({ color: 0x454d56, metalness: 0.58, roughness: 0.44, envMapIntensity: 0.72 }),
    sightHood:    new THREE.MeshStandardMaterial({ color: 0x181c21, metalness: 0.48, roughness: 0.52, envMapIntensity: 0.55 }),
    chrome:       new THREE.MeshStandardMaterial({ color: 0xdce4ed, metalness: 0.90, roughness: 0.18, envMapIntensity: 1.50 }),
    bore:         new THREE.MeshStandardMaterial({ color: 0x070809, metalness: 0.10, roughness: 0.98 }),
    brass:        new THREE.MeshStandardMaterial({ color: 0xd9b04e, metalness: 0.85, roughness: 0.26, envMapIntensity: 1.25 }),
    wood:         new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTex, metalness: 0.04, roughness: 0.54, envMapIntensity: 0.55 }),
    bakelite:     new THREE.MeshStandardMaterial({ color: 0x7c3a1d, map: woodTex, metalness: 0.06, roughness: 0.52, envMapIntensity: 0.55 }),
    polymer:      new THREE.MeshStandardMaterial({ color: 0xffffff, map: gripTex, metalness: 0.08, roughness: 0.74, envMapIntensity: 0.48 }),
    tanPolymer:   new THREE.MeshStandardMaterial({ color: 0x9c8b6e, metalness: 0.06, roughness: 0.72, envMapIntensity: 0.50 }),
    awpBody:      new THREE.MeshStandardMaterial({ color: 0xffffff, map: awpTex, metalness: 0.08, roughness: 0.64, envMapIntensity: 0.55 }),
    olive:        new THREE.MeshStandardMaterial({ color: 0x51643e, metalness: 0.16, roughness: 0.60, envMapIntensity: 0.60 }),
    scopeGlass:   new THREE.MeshStandardMaterial({ color: 0x0b1218, emissive: 0x010305, metalness: 0.32, roughness: 0.14, envMapIntensity: 0.42, transparent: true, opacity: 0.22, depthWrite: false }),
    tritiumGreen: new THREE.MeshBasicMaterial({ color: 0x39ff74, depthTest: true }),
    tritiumRear:  new THREE.MeshBasicMaterial({ color: 0xe6fff0, depthTest: true }),
    holoRed:      new THREE.MeshBasicMaterial({ color: 0xff2b38, depthTest: true }),
    holoGlass:    new THREE.MeshBasicMaterial({ color: 0x62b8e8, transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide }),
    c4Clay:       new THREE.MeshStandardMaterial({ color: 0xb2a37d, roughness: 0.86, metalness: 0.02 }),
    c4Lcd:        new THREE.MeshBasicMaterial({ map: makeC4LcdTexture() }),
    c4Led:        new THREE.MeshBasicMaterial({ color: 0xff2222 }),
    wireRed:      new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.46 }),
    wireBlue:     new THREE.MeshStandardMaterial({ color: 0x2a69b0, roughness: 0.46 }),
    bandRed:      new THREE.MeshStandardMaterial({ color: 0xd4352a, roughness: 0.48 }),
    bandBlue:     new THREE.MeshStandardMaterial({ color: 0x3482e0, roughness: 0.48 }),
    bandWhite:    new THREE.MeshStandardMaterial({ color: 0xeaf2ee, roughness: 0.52 })
  };
  return _sharedMats;
}

const _WEAPON_TEMPLATE_CACHE = new Map();

function _buildRawWeapon(weaponId) {
  const M = getWeaponMaterials();
  switch (weaponId) {
    case 'ak47':         return buildAK47(M, false);
    case 'm4a1':         return buildM4A1(M);
    case 'awp':          return buildAWP(M, false);
    case 'scout':        return buildAWP(M, true);
    case 'galil':        return buildAK47(M, true);
    case 'famas':        return buildFamas(M);
    case 'mp5':          return buildMP5(M);
    case 'p90':          return buildP90(M);
    case 'm3':           return buildM3(M);
    case 'deagle':       return buildDeagle(M);
    case 'usp':          return buildUSP(M);
    case 'glock18':      return buildGlock(M);
    case 'knife':        return buildKnife(M);
    case 'hegrenade':    return buildGrenade(M, 'he');
    case 'flashbang':    return buildGrenade(M, 'flash');
    case 'smokegrenade': return buildGrenade(M, 'smoke');
    case 'c4':           return buildC4(M);
    default:             return buildAK47(M, false);
  }
}

function _cloneWeaponTemplate(tpl) {
  const clone = tpl.clone(true);
  const origNodes = [];
  const cloneNodes = [];
  tpl.traverse((o) => origNodes.push(o));
  clone.traverse((o) => cloneNodes.push(o));
  const nodeMap = new Map();
  for (let i = 0; i < origNodes.length; i++) {
    nodeMap.set(origNodes[i], cloneNodes[i]);
  }
  const srcUd = tpl.userData;
  const dstUd = {};
  for (const k in srcUd) {
    const v = srcUd[k];
    if (v && nodeMap.has(v)) dstUd[k] = nodeMap.get(v);
    else if (v && typeof v.clone === 'function') dstUd[k] = v.clone();
    else dstUd[k] = v;
  }
  clone.userData = dstUd;
  return clone;
}

export function disposeWeaponGeometries(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.isMesh && o.geometry && !o.geometry.userData?.sharedWeaponGeo) {
      o.geometry.dispose();
    }
  });
}

export function createSculptedWeapon(weaponId) {
  const key = weaponId || 'ak47';
  let tpl = _WEAPON_TEMPLATE_CACHE.get(key);
  if (!tpl) {
    tpl = _buildRawWeapon(key);
    tpl.traverse((o) => {
      if (o.isMesh && o.geometry) {
        o.geometry.userData.sharedWeaponGeo = true;
      }
    });
    _WEAPON_TEMPLATE_CACHE.set(key, tpl);
  }
  return _cloneWeaponTemplate(tpl);
}

// =========================================================================
// 1. AK-47 (CV-47) & GALIL — BattleBit Hard-Surface + Open U-Notch Iron Sights
// =========================================================================
function buildAK47(M, isGalil = false) {
  const g = new THREE.Group();
  const bodyMat = isGalil ? M.gunmetal : M.akSteel;
  const stockMat = isGalil ? M.gunmetal : M.wood;
  const hgMat = isGalil ? M.polymer : M.wood;
  const gripMat = isGalil ? M.polymer : M.bakelite;

  // Slimmed lower stamped steel receiver + narrower tapered dust-cover spine (sleek ADS profile, ZERO wide gray ramp!)
  g.add(extrudeSideProfile([
    [-0.088, -0.024], [0.18, -0.024], [0.182, 0.022], [-0.088, 0.022]
  ], 0.032, bodyMat, 0.002));
  g.add(extrudeSideProfile([
    [-0.082, 0.020], [0.168, 0.020], [0.152, 0.039], [-0.062, 0.039]
  ], 0.024, M.bluedSteel, 0.002));
  // Ribbed top dust-cover ridge for crisp tactical visual depth in ADS
  addBox(g, 0.014, 0.003, 0.19, 0, 0.041, -0.045, M.sightHood);

  // Buttstock (Walnut AK vs Tubular Folding Steel Galil)
  if (isGalil) {
    addBox(g, 0.012, 0.014, 0.22, -0.012, 0.014, 0.20, M.gunmetal);
    addBox(g, 0.012, 0.014, 0.22,  0.012, -0.028, 0.20, M.gunmetal);
    addBox(g, 0.034, 0.082, 0.018, 0, -0.012, 0.31, M.polymer);
  } else {
    g.add(extrudeSideProfile([
      [-0.32, -0.090], [-0.32, -0.008], [-0.088, 0.026], [-0.088, -0.022], [-0.15, -0.034]
    ], 0.034, stockMat, 0.004));
    g.add(extrudeSideProfile([
      [-0.332, -0.092], [-0.318, -0.092], [-0.318, -0.006], [-0.332, -0.006]
    ], 0.036, M.bluedSteel, 0.002));
  }

  // Pistol grip & trigger guard
  g.add(extrudeSideProfile([
    [-0.085, -0.020], [-0.042, -0.020], [-0.072, -0.118], [-0.112, -0.110]
  ], 0.026, gripMat, 0.003));
  g.add(curvedTube([
    [0, -0.022, 0.042], [0, -0.052, 0.022], [0, -0.052, -0.018], [0, -0.022, -0.030]
  ], 0.0038, M.bluedSteel, 8, 6));

  // Animated steel bolt carrier & charging handle
  const boltGrp = new THREE.Group();
  addBox(boltGrp, 0.012, 0.016, 0.088, 0.018, 0.022, -0.055, M.chrome);
  boltGrp.add(curvedTube([[0.018, 0.022, -0.09], [0.038, 0.022, -0.088], [0.044, 0.025, -0.082]], 0.0052, M.chrome, 6, 6));
  g.userData.bolt = boltGrp;
  g.add(boltGrp);

  // Handguard (Wood AK vs Polymer Galil)
  g.add(extrudeSideProfile([
    [0.185, -0.020], [0.385, -0.010], [0.385, 0.018], [0.185, 0.024]
  ], 0.040, hgMat, 0.004));
  const upperHg = latheBarrel([
    [0.015, 0.195], [0.019, 0.22], [0.019, 0.35], [0.015, 0.375]
  ], hgMat, 10);
  upperHg.position.y = 0.031;
  g.add(upperHg);
  for (const vz of [-0.25, -0.31]) {
    addBox(g, 0.044, 0.006, 0.028, 0, 0.021, vz, M.bore);
  }
  addBox(g, 0.042, 0.038, 0.016, 0, 0.006, -0.390, M.bluedSteel);

  // Barrel + slant muzzle brake + cleaning rod + gas block
  const barrel = latheBarrel([
    [0.012, 0.38], [0.011, 0.50], [0.010, 0.64], [0.013, 0.65], [0.013, 0.695], [0.007, 0.696]
  ], M.bluedSteel, 12);
  barrel.position.y = 0.012;
  g.add(barrel);
  const rod = latheBarrel([[0.0035, 0.38], [0.0035, 0.61]], M.gunmetal, 6);
  rod.position.y = -0.004;
  g.add(rod);
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 8), M.bore);
  bore.rotation.x = Math.PI / 2; bore.position.set(0, 0.012, -0.696);
  g.add(bore);

  const gasTube = latheBarrel([[0.0085, 0.37], [0.0085, 0.475]], M.gunmetal, 10);
  gasTube.position.y = 0.033;
  g.add(gasTube);
  g.add(extrudeSideProfile([
    [0.455, 0.008], [0.495, 0.008], [0.478, 0.042], [0.458, 0.042]
  ], 0.018, M.bluedSteel, 0.002));

  // TRUE Z-OPEN IRON SIGHTS: Slim rear U-notch + glowing green tritium front bead dead-centered on (0, 0.064)!
  // Rear mounted at z=-0.048 with eyeRelief=0.275 -> adsPos.z=-0.227 (clean camera clearance, sleek compact ADS framing!)
  const rearZ = isGalil ? -0.045 : -0.048;
  addOpenIronSights(g, M, {
    sightY: 0.064,
    rearZ,
    frontZ: -0.608,
    baseRearY: 0.040,
    baseFrontY: 0.020,
    notchHalfW: 0.0092,
    rearPostW: 0.0038,
    rearDepth: 0.011,
    wingedFront: true
  });

  // Curved Banana Magazine
  const mag = extrudeSideProfile([
    [0.055, -0.022], [0.125, -0.022], [0.155, -0.095], [0.205, -0.175],
    [0.145, -0.198], [0.095, -0.118], [0.060, -0.052]
  ], 0.026, isGalil ? M.gunmetal : M.bluedSteel, 0.0025);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.012, -0.72);
  g.userData.sightPos  = new THREE.Vector3(0, 0.064, rearZ);
  g.userData.eyeRelief = 0.275;
  return g;
}

// =========================================================================
// 2. M4A1 CARBINE — Flat-Top Picatinny + Open BattleBit Holo Sight + Axial Suppressor
// =========================================================================
function buildM4A1(M) {
  const g = new THREE.Group();

  // Slimmed AR-15 Upper + Lower Receiver (clean dark flat-top y=0.036, zero bottom-HUD crowding!)
  g.add(extrudeSideProfile([
    [-0.095, -0.022], [0.04, -0.022], [0.052, -0.055], [0.122, -0.052], [0.135, -0.014],
    [0.148, 0.036], [-0.095, 0.036]
  ], 0.031, M.m4Steel, 0.002));

  // Charging handle + animated bolt carrier
  addBox(g, 0.030, 0.010, 0.018, 0, 0.032, 0.096, M.gunmetal);
  const m4Bolt = addBox(g, 0.010, 0.018, 0.068, 0.016, 0.018, -0.032, M.chrome);
  g.userData.bolt = m4Bolt;

  // SLIM-RIM OPEN BATTLEBIT HOLOGRAPHIC SIGHT centered at (0, 0.072, -0.018) with generous eyeRelief=0.275!
  addBattleBitHoloSight(g, M, {
    railY: 0.036,
    sightY: 0.072,
    centerZ: -0.018,
    winW: 0.036,
    winH: 0.028,
    frameT: 0.0022,
    depth: 0.036,
    railZ0: -0.135,
    railZ1: 0.075
  });

  // Ergonomic Pistol Grip + Trigger Guard
  g.add(extrudeSideProfile([
    [-0.086, -0.020], [-0.044, -0.020], [-0.072, -0.114], [-0.110, -0.106]
  ], 0.026, M.polymer, 0.003));
  g.add(curvedTube([
    [0, -0.022, 0.044], [0, -0.050, 0.022], [0, -0.050, -0.026], [0, -0.024, -0.042]
  ], 0.0035, M.bluedSteel, 8, 6));

  // Buffer Tube + Tactical Stock
  const bufTube = latheBarrel([[0.016, -0.30], [0.016, -0.095]], M.gunmetal, 10);
  bufTube.position.y = 0.014;
  g.add(bufTube);
  g.add(extrudeSideProfile([
    [-0.31, -0.088], [-0.265, -0.088], [-0.175, -0.012], [-0.175, 0.030], [-0.31, 0.030]
  ], 0.034, M.polymer, 0.003, [
    [[-0.275, -0.052], [-0.205, -0.008], [-0.275, -0.008]]
  ]));

  // BattleBit Quad-Rail Tactical Handguard + Tan Rail Covers
  addBox(g, 0.044, 0.046, 0.245, 0, 0.014, -0.272, M.polymer);
  for (const sx of [-0.023, 0.023]) {
    addBox(g, 0.006, 0.018, 0.19, sx, 0.014, -0.275, M.tanPolymer);
  }
  addBox(g, 0.020, 0.005, 0.235, 0, 0.039, -0.272, M.sightHood);

  // Barrel + Low-Profile Gas Block (strictly y <= 0.044 so Holo window at y=0.072 is 100% clear!)
  const barrel = latheBarrel([
    [0.011, 0.39], [0.011, 0.48], [0.009, 0.485], [0.009, 0.525], [0.011, 0.53],
    [0.011, 0.58], [0.0135, 0.585], [0.0135, 0.635], [0.007, 0.636]
  ], M.bluedSteel, 12);
  barrel.position.y = 0.012;
  g.add(barrel);
  addBox(g, 0.020, 0.028, 0.036, 0, 0.024, -0.435, M.bluedSteel);

  // Detachable Axial Suppressor (M4A1-S) — spins cleanly around local barrel axis!
  const sup = buildAxialSilencer(M, 0.018, 0.235, 0.012, -0.605);
  g.userData.silencer = sup.pivot;
  g.userData.silencerCyl = sup.cyl;
  g.add(sup.pivot);

  // STANAG 5.56 Magazine
  const mag = extrudeSideProfile([
    [0.056, -0.048], [0.118, -0.048], [0.136, -0.168], [0.074, -0.178]
  ], 0.024, M.gunmetal, 0.0025);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.012, -0.65);
  g.userData.sightPos  = new THREE.Vector3(0, 0.072, -0.018);
  g.userData.eyeRelief = 0.275;
  return g;
}

// =========================================================================
// 3. AWP / SCOUT — Hard-Surface Thumbhole Chassis + Bolt Action + Scope
// =========================================================================
function buildAWP(M, isScout = false) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  const bodyMat = isScout ? M.tanPolymer : M.awpBody;
  const sc = isScout ? 0.92 : 1.0;

  body.add(extrudeSideProfile([
    [-0.36, -0.088], [-0.36, 0.020], [-0.14, 0.024], [-0.08, 0.028],
    [0.36, 0.024], [0.39, -0.012], [0.12, -0.032], [0.02, -0.042],
    [-0.08, -0.105], [-0.135, -0.102], [-0.145, -0.068], [-0.31, -0.088]
  ], 0.040, bodyMat, 0.004, [
    [[-0.275, -0.056], [-0.155, -0.048], [-0.150, -0.005], [-0.275, -0.005]]
  ]));

  // Cheek rest & buttpad
  body.add(extrudeSideProfile([[-0.31, 0.018], [-0.18, 0.018], [-0.19, 0.042], [-0.30, 0.042]], 0.034, M.polymer, 0.003));
  body.add(extrudeSideProfile([[-0.376, -0.088], [-0.358, -0.088], [-0.358, 0.020], [-0.376, 0.020]], 0.042, M.polymer, 0.002));

  // Receiver & Bolt Assembly
  const rec = latheBarrel([[0.020, -0.08], [0.021, 0.24]], M.bluedSteel, 12);
  rec.position.y = 0.030;
  body.add(rec);

  const boltGrp = new THREE.Group();
  const boltBody = latheBarrel([[0.014, -0.05], [0.014, 0.09]], M.chrome, 10);
  boltBody.position.set(0.012, 0.032, 0);
  const boltHandle = curvedTube([
    [0.018, 0.030, 0.04], [0.048, 0.028, 0.055], [0.058, 0.010, 0.068]
  ], 0.005, M.chrome, 6, 6);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), M.bluedSteel);
  knob.position.set(0.058, 0.008, 0.070);
  boltGrp.add(boltBody, boltHandle, knob);
  g.userData.bolt = boltGrp;
  body.add(boltGrp);

  if (!isScout) {
    for (const bx of [-0.022, 0.022]) {
      const leg = latheBarrel([[0.006, 0.14], [0.006, 0.36], [0.009, 0.37]], M.gunmetal, 6);
      leg.position.set(bx, -0.022, 0);
      body.add(leg);
    }
  }

  // Barrel & muzzle brake
  const barrel = latheBarrel([
    [0.017, 0.24], [0.015, 0.50], [0.013, 0.72], [0.016, 0.73], [0.016, 0.79], [0.009, 0.792]
  ], M.bluedSteel, 14);
  barrel.position.y = 0.030;
  body.add(barrel);
  body.add(extrudeSideProfile([[0.725, 0.014], [0.798, 0.014], [0.798, 0.046], [0.725, 0.046]], 0.028, M.gunmetal, 0.002));

  // Tactical Optical Scope Tube centered cleanly on X=0, Y=0.092
  const scope = latheBarrel([
    [0.021, -0.105], [0.023, -0.095], [0.023, -0.045], [0.0165, -0.020],
    [0.0165, 0.145], [0.026, 0.195], [0.029, 0.275], [0.026, 0.280]
  ], M.sightHood, 14);
  scope.position.y = 0.092;
  body.add(scope);
  for (const z of [-0.01, -0.12]) {
    addBox(body, 0.028, 0.052, 0.022, 0, 0.066, z, M.gunmetal);
  }
  const turTop = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.024, 10), M.gunmetal);
  turTop.position.set(0, 0.115, -0.065);
  const turSide = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.024, 10), M.gunmetal);
  turSide.rotation.z = Math.PI / 2;
  turSide.position.set(0.022, 0.092, -0.065);
  const lensRear = new THREE.Mesh(new THREE.CircleGeometry(0.019, 14), M.scopeGlass);
  lensRear.position.set(0, 0.092, 0.098);
  const lensFront = new THREE.Mesh(new THREE.CircleGeometry(0.025, 14), M.scopeGlass);
  lensFront.rotation.y = Math.PI;
  lensFront.position.set(0, 0.092, -0.281);
  body.add(turTop, turSide, lensRear, lensFront);

  // Magazine
  const mag = extrudeSideProfile([[0.03, -0.032], [0.115, -0.032], [0.115, -0.098], [0.035, -0.098]], 0.028, M.bluedSteel, 0.002);
  g.userData.mag = mag;
  body.add(mag);

  body.scale.setScalar(sc);
  g.add(body);
  g.userData.muzzlePos = new THREE.Vector3(0, 0.030 * sc, -0.82 * sc);
  g.userData.sightPos  = new THREE.Vector3(0, 0.092 * sc, 0.105 * sc);
  g.userData.eyeRelief = 0.20;
  return g;
}

// =========================================================================
// 4. DESERT EAGLE .50 AE — Brushed Chrome Slide + Open Combat Iron Sights
// =========================================================================
function buildDeagle(M) {
  const g = new THREE.Group();

  const fixedBarrel = extrudeSideProfile([
    [0.055, -0.002], [0.228, -0.002], [0.222, 0.038], [0.195, 0.045], [0.055, 0.045]
  ], 0.032, M.deagleChr, 0.003);

  const slideGrp = new THREE.Group();
  const rearSlide = extrudeSideProfile([
    [-0.035, -0.004], [0.095, -0.004], [0.095, 0.045], [-0.024, 0.045], [-0.042, 0.020]
  ], 0.037, M.deagleChr, 0.003);
  slideGrp.add(rearSlide);
  g.userData.slide = slideGrp;
  g.add(fixedBarrel, slideGrp);

  // TRUE Z-OPEN IRON SIGHTS: Rear U-notch moves with blowback slide, bright green front tritium bead on fixed barrel!
  addOpenIronSights(g, M, {
    sightY: 0.056,
    rearZ: 0.012,
    frontZ: -0.208,
    baseRearY: 0.044,
    baseFrontY: 0.044,
    notchHalfW: 0.0082,
    rearPostW: 0.0038,
    rearDepth: 0.011,
    rearParent: slideGrp,
    wingedFront: false
  });

  // Frame, trigger guard, hammer, bore, grip, mag
  g.add(extrudeSideProfile([[-0.056, -0.018], [0.205, -0.018], [0.215, -0.002], [-0.045, -0.002]], 0.032, M.gunmetal, 0.0025));
  g.add(curvedTube([[0, -0.016, -0.095], [0, -0.052, -0.088], [0, -0.054, -0.025], [0, -0.018, -0.012]], 0.004, M.gunmetal, 8, 6));
  g.add(curvedTube([[0, -0.016, -0.052], [0, -0.038, -0.044]], 0.003, M.bluedSteel, 6, 6));
  g.add(extrudeSideProfile([[-0.048, 0.004], [-0.028, 0.004], [-0.032, 0.026], [-0.054, 0.022]], 0.010, M.bluedSteel, 0.0015));

  const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.012, 10), M.bore);
  bore.rotation.x = Math.PI / 2; bore.position.set(0, 0.020, -0.228);
  g.add(bore);

  g.add(extrudeSideProfile([[-0.042, -0.016], [0.016, -0.016], [-0.016, -0.122], [-0.072, -0.112]], 0.034, M.polymer, 0.004));
  const mag = extrudeSideProfile([[-0.068, -0.114], [-0.012, -0.124], [-0.018, -0.136], [-0.074, -0.126]], 0.032, M.bluedSteel, 0.002);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.020, -0.25);
  g.userData.sightPos  = new THREE.Vector3(0, 0.056, 0.012);
  g.userData.eyeRelief = 0.27;
  return g;
}

// =========================================================================
// 5. USP .45 TACTICAL (Suppressor-Height Open Sights + Axial Suppressor) & GLOCK-18
// =========================================================================
function buildUSP(M) {
  const g = new THREE.Group();

  const slideGrp = new THREE.Group();
  slideGrp.add(extrudeSideProfile([
    [-0.025, 0.00], [0.188, 0.00], [0.184, 0.035], [-0.022, 0.035]
  ], 0.030, M.gunmetal, 0.0025));
  g.userData.slide = slideGrp;
  g.add(slideGrp);

  // Suppressor-height open iron sights (y=0.049 clears detachable suppressor cleanly!)
  addOpenIronSights(g, M, {
    sightY: 0.049,
    rearZ: 0.012,
    frontZ: -0.174,
    baseRearY: 0.034,
    baseFrontY: 0.034,
    notchHalfW: 0.0078,
    rearPostW: 0.0036,
    rearDepth: 0.010,
    rearParent: slideGrp,
    wingedFront: false
  });

  const innerBarrel = latheBarrel([[0.0085, 0.04], [0.0085, 0.192]], M.chrome, 10);
  innerBarrel.position.y = 0.018;
  g.add(innerBarrel);
  g.add(extrudeSideProfile([[-0.042, -0.016], [0.182, -0.016], [0.184, 0.0], [-0.032, 0.0]], 0.028, M.polymer, 0.002));
  g.add(extrudeSideProfile([[-0.034, -0.014], [0.014, -0.014], [-0.014, -0.110], [-0.060, -0.102]], 0.028, M.polymer, 0.003));
  g.add(curvedTube([[0, -0.014, -0.082], [0, -0.044, -0.076], [0, -0.046, -0.018], [0, -0.016, -0.008]], 0.0032, M.polymer, 8, 6));

  const tip = latheBarrel([[0.0085, 0.186], [0.0085, 0.202], [0.006, 0.203]], M.bluedSteel, 10);
  tip.position.y = 0.018;
  g.add(tip);

  // Axial Detachable USP Tactical Suppressor!
  const sup = buildAxialSilencer(M, 0.0155, 0.180, 0.018, -0.196);
  g.userData.silencer = sup.pivot;
  g.userData.silencerCyl = sup.cyl;
  g.add(sup.pivot);

  const mag = extrudeSideProfile([[-0.056, -0.103], [-0.010, -0.112], [-0.016, -0.122], [-0.062, -0.113]], 0.024, M.bluedSteel, 0.0015);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.018, -0.22);
  g.userData.sightPos  = new THREE.Vector3(0, 0.049, 0.012);
  g.userData.eyeRelief = 0.26;
  return g;
}

function buildGlock(M) {
  const g = new THREE.Group();

  const slideGrp = new THREE.Group();
  slideGrp.add(extrudeSideProfile([
    [-0.022, 0.002], [0.175, 0.002], [0.174, 0.032], [-0.022, 0.032]
  ], 0.028, M.bluedSteel, 0.002));
  g.userData.slide = slideGrp;
  g.add(slideGrp);

  // Crisp Open U-Notch Iron Sights (attached to slide)
  addOpenIronSights(g, M, {
    sightY: 0.045,
    rearZ: 0.010,
    frontZ: -0.164,
    baseRearY: 0.031,
    baseFrontY: 0.031,
    notchHalfW: 0.0076,
    rearPostW: 0.0035,
    rearDepth: 0.010,
    rearParent: slideGrp,
    wingedFront: false
  });

  const gBarrel = latheBarrel([[0.0075, 0.03], [0.0075, 0.174]], M.gunmetal, 10);
  gBarrel.position.y = 0.018;
  g.add(gBarrel);
  g.add(extrudeSideProfile([[-0.036, -0.014], [0.172, -0.014], [0.173, 0.002], [-0.028, 0.002]], 0.027, M.polymer, 0.002));
  g.add(extrudeSideProfile([[-0.030, -0.012], [0.014, -0.012], [-0.016, -0.105], [-0.058, -0.098]], 0.027, M.polymer, 0.003));
  g.add(curvedTube([[0, -0.012, -0.075], [0, -0.042, -0.070], [0, -0.042, -0.016], [0, -0.014, -0.008]], 0.003, M.polymer, 8, 6));

  const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.008, 8), M.bore);
  bore.rotation.x = Math.PI / 2; bore.position.set(0, 0.018, -0.176);
  g.add(bore);

  const mag = extrudeSideProfile([[-0.054, -0.099], [-0.012, -0.106], [-0.018, -0.116], [-0.060, -0.109]], 0.023, M.bluedSteel, 0.0015);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.018, -0.20);
  g.userData.sightPos  = new THREE.Vector3(0, 0.045, 0.010);
  g.userData.eyeRelief = 0.26;
  return g;
}

// =========================================================================
// 6. MP5 NAVY (Holo), P90 (Holo), FAMAS (Holo), M3 SHOTGUN (Open Iron)
// =========================================================================
function buildMP5(M) {
  const g = new THREE.Group();
  const upper = latheBarrel([[0.016, -0.10], [0.016, 0.34], [0.012, 0.345], [0.012, 0.38]], M.bluedSteel, 12);
  upper.position.y = 0.024;
  g.add(upper);
  g.add(extrudeSideProfile([[-0.09, -0.024], [0.16, -0.024], [0.16, 0.026], [-0.09, 0.026]], 0.034, M.bluedSteel, 0.0025));
  g.add(extrudeSideProfile([[0.155, -0.018], [0.32, -0.008], [0.315, 0.026], [0.155, 0.026]], 0.038, M.polymer, 0.004));

  // Iconic open MP5 front ring (y=0.046 stays well below Holo sightline at y=0.074!)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0028, 6, 12), M.bluedSteel);
  ring.position.set(0, 0.046, -0.335);
  g.add(ring);

  // Slim-Rim Open BattleBit Holographic Reflex Sight on top rail!
  addBattleBitHoloSight(g, M, {
    railY: 0.040,
    sightY: 0.074,
    centerZ: -0.020,
    winW: 0.034,
    winH: 0.026,
    frameT: 0.0022,
    depth: 0.034,
    railZ0: -0.13,
    railZ1: 0.06
  });

  // Sliding stock bars + buttpad
  for (const sx of [-0.016, 0.016]) {
    addBox(g, 0.006, 0.012, 0.22, sx, 0.008, 0.19, M.gunmetal);
  }
  g.add(extrudeSideProfile([[-0.31, -0.042], [-0.285, -0.042], [-0.285, 0.032], [-0.31, 0.032]], 0.036, M.polymer, 0.0025));
  g.add(extrudeSideProfile([[-0.075, -0.022], [-0.035, -0.022], [-0.062, -0.108], [-0.098, -0.100]], 0.026, M.polymer, 0.0025));

  const mag = extrudeSideProfile([
    [0.09, -0.022], [0.132, -0.022], [0.172, -0.168], [0.132, -0.178], [0.092, -0.058]
  ], 0.020, M.bluedSteel, 0.002);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.024, -0.40);
  g.userData.sightPos  = new THREE.Vector3(0, 0.074, -0.020);
  g.userData.eyeRelief = 0.265;
  return g;
}

function buildP90(M) {
  const g = new THREE.Group();
  // Bullpup P90 body with twin grip cutouts (front bridge sits cleanly below y=0.068)
  g.add(extrudeSideProfile([
    [-0.22, -0.065], [0.22, -0.048], [0.24, 0.048], [0.19, 0.068],
    [0.12, 0.068], [0.10, 0.044], [-0.22, 0.042]
  ], 0.044, M.polymer, 0.004, [
    [[-0.04, -0.045], [0.06, -0.040], [0.06, 0.015], [-0.04, 0.015]],
    [[0.09, -0.036], [0.17, -0.032], [0.17, 0.012], [0.09, 0.012]]
  ]));
  const mag = extrudeSideProfile([[-0.18, 0.042], [0.10, 0.042], [0.10, 0.060], [-0.18, 0.060]], 0.036, M.bakelite, 0.002);
  g.userData.mag = mag;
  g.add(mag);
  const barrel = latheBarrel([[0.011, 0.22], [0.012, 0.30]], M.gunmetal, 10);
  barrel.position.y = 0.014;
  g.add(barrel);

  // Slim-Rim Open BattleBit Compact Reflex Holo Sight mounted cleanly on P90 forward bridge!
  addBattleBitHoloSight(g, M, {
    railY: 0.068,
    sightY: 0.098,
    centerZ: -0.145,
    winW: 0.033,
    winH: 0.025,
    frameT: 0.0021,
    depth: 0.032,
    railZ0: -0.190,
    railZ1: -0.110
  });

  g.userData.muzzlePos = new THREE.Vector3(0, 0.014, -0.32);
  g.userData.sightPos  = new THREE.Vector3(0, 0.098, -0.145);
  g.userData.eyeRelief = 0.30;
  return g;
}

function buildFamas(M) {
  const g = new THREE.Group();
  // Bullpup FAMAS chassis
  g.add(extrudeSideProfile([
    [-0.24, -0.042], [0.22, -0.030], [0.22, 0.038], [-0.24, 0.038]
  ], 0.042, M.polymer, 0.003));
  // Iconic FAMAS carry-handle arch built with open twin side-pillars + top flat rail (y=0.068) so holo sits cleanly on top!
  for (const pz of [0.13, -0.01, -0.17]) {
    addBox(g, 0.022, 0.030, 0.024, 0, 0.052, pz, M.bluedSteel);
  }
  addBox(g, 0.024, 0.008, 0.33, 0, 0.068, -0.02, M.bluedSteel);

  // Slim-Rim Open BattleBit Holographic Sight mounted cleanly on top of the FAMAS carry bridge!
  addBattleBitHoloSight(g, M, {
    railY: 0.072,
    sightY: 0.104,
    centerZ: -0.025,
    winW: 0.035,
    winH: 0.027,
    frameT: 0.0022,
    depth: 0.035,
    railZ0: -0.14,
    railZ1: 0.06
  });

  g.add(extrudeSideProfile([[0.04, -0.032], [0.08, -0.032], [0.05, -0.115], [0.012, -0.108]], 0.026, M.polymer, 0.0025));
  const barrel = latheBarrel([[0.011, 0.22], [0.012, 0.48]], M.gunmetal, 12);
  barrel.position.y = 0.012;
  g.add(barrel);
  const mag = extrudeSideProfile([[-0.15, -0.040], [-0.095, -0.040], [-0.095, -0.165], [-0.15, -0.165]], 0.024, M.gunmetal, 0.002);
  g.userData.mag = mag;
  g.add(mag);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.012, -0.50);
  g.userData.sightPos  = new THREE.Vector3(0, 0.104, -0.025);
  g.userData.eyeRelief = 0.275;
  return g;
}

function buildM3(M) {
  const g = new THREE.Group();
  g.add(extrudeSideProfile([[-0.095, -0.024], [0.14, -0.024], [0.14, 0.032], [-0.08, 0.032]], 0.033, M.bluedSteel, 0.002));
  g.add(extrudeSideProfile([
    [-0.36, -0.095], [-0.36, -0.012], [-0.16, 0.012], [-0.095, 0.026],
    [-0.095, -0.022], [-0.15, -0.042], [-0.17, -0.102], [-0.21, -0.098], [-0.21, -0.058]
  ], 0.034, M.polymer, 0.003));
  const topBarrel = latheBarrel([[0.014, 0.13], [0.013, 0.62], [0.009, 0.622]], M.gunmetal, 12);
  topBarrel.position.y = 0.020;
  const magTube = latheBarrel([[0.013, 0.13], [0.013, 0.56]], M.bluedSteel, 10);
  magTube.position.y = -0.008;
  const pump = latheBarrel([[0.022, 0.22], [0.025, 0.24], [0.025, 0.40], [0.021, 0.42]], M.polymer, 12);
  pump.position.y = -0.008;
  g.userData.pump = pump;
  g.add(topBarrel, magTube, pump);

  // Open Ghost-Notch Rear + Bright Glowing Green Front Shotgun Sight!
  addOpenIronSights(g, M, {
    sightY: 0.052,
    rearZ: -0.035,
    frontZ: -0.595,
    baseRearY: 0.032,
    baseFrontY: 0.030,
    notchHalfW: 0.0094,
    rearPostW: 0.0038,
    rearDepth: 0.011,
    wingedFront: true
  });

  g.userData.muzzlePos = new THREE.Vector3(0, 0.020, -0.64);
  g.userData.sightPos  = new THREE.Vector3(0, 0.052, -0.035);
  g.userData.eyeRelief = 0.27;
  return g;
}

// =========================================================================
// 7. COMBAT KNIFE, GRENADES & C4 (BattleBit Low-Poly Hard-Surface)
// =========================================================================
function buildKnife(M) {
  const g = new THREE.Group();
  const grip = latheBarrel([
    [0.014, -0.11], [0.018, -0.095], [0.015, -0.075], [0.018, -0.055],
    [0.015, -0.035], [0.017, -0.015], [0.014, 0.0]
  ], M.polymer, 10);
  grip.scale.set(0.75, 1.0, 1.0);
  g.add(grip);

  g.add(extrudeSideProfile([[-0.006, -0.032], [0.008, -0.030], [0.008, 0.032], [-0.006, 0.030]], 0.024, M.gunmetal, 0.002));
  g.add(extrudeSideProfile([
    [0.006, -0.014], [0.165, -0.016], [0.225, -0.004], [0.258, 0.016],
    [0.195, 0.014], [0.165, 0.024], [0.006, 0.022]
  ], 0.0045, M.chrome, 0.0015));
  addBox(g, 0.007, 0.006, 0.13, 0, 0.008, -0.095, M.bluedSteel);

  g.userData.muzzlePos = new THREE.Vector3(0, 0.01, -0.26);
  return g;
}

function buildGrenade(M, kind) {
  const g = new THREE.Group();
  if (kind === 'he') {
    const body = latheBarrel([
      [0.016, -0.055], [0.044, -0.032], [0.048, 0.0], [0.044, 0.032], [0.022, 0.052]
    ], M.olive, 12);
    body.rotation.x = Math.PI / 2;
    g.add(body);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.049, 0.016, 12), M.bandRed));
  } else {
    const cylMat = kind === 'flash' ? M.gunmetal : M.olive;
    const bandMat = kind === 'flash' ? M.bandBlue : M.bandWhite;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.12, 12), cylMat));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0355, 0.0355, 0.022, 12), bandMat));
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.028, 10), M.gunmetal);
  neck.position.y = 0.068;
  const spoon = curvedTube([[0.014, 0.078, 0], [0.036, 0.062, 0], [0.044, 0.012, 0], [0.038, -0.032, 0]], 0.005, M.bluedSteel, 8, 6);
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0032, 6, 12), M.brass);
  pin.position.set(-0.024, 0.072, 0);
  g.add(neck, spoon, pin);
  return g;
}

function buildC4(M) {
  const g = new THREE.Group();
  g.add(extrudeSideProfile([[-0.11, -0.032], [0.11, -0.032], [0.11, 0.032], [-0.11, 0.032]], 0.16, M.c4Clay, 0.004));
  for (const z of [-0.062, 0.062]) addBox(g, 0.172, 0.072, 0.028, 0, 0, z, M.polymer);
  addBox(g, 0.098, 0.018, 0.126, 0, 0.040, 0, M.bluedSteel);
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.036), M.c4Lcd);
  lcd.rotation.x = -Math.PI / 2;
  lcd.position.set(-0.004, 0.050, -0.036);
  g.add(lcd);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      addBox(g, 0.016, 0.006, 0.014, -0.026 + c * 0.026, 0.051, 0.004 + r * 0.020, M.gunmetal);
    }
  }
  g.add(curvedTube([[0.048, 0.044, -0.02], [0.072, 0.056, 0.005], [0.068, 0.032, 0.045]], 0.0045, M.wireRed, 8, 6));
  g.add(curvedTube([[-0.048, 0.044, -0.02], [-0.074, 0.054, 0.010], [-0.065, 0.032, 0.048]], 0.0045, M.wireBlue, 8, 6));
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), M.c4Led);
  led.position.set(0.040, 0.052, -0.036);
  g.userData.led = led;
  g.add(led);
  return g;
}

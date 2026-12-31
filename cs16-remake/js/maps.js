// BattleBit Remastered × CS2 Map Builders: de_dust2 & fy_iceworld
// - Static architecture & props merged by shared material via BufferGeometryUtils (~15-25 static Draw Calls!)
// - 23 live destructible wooden crates & double doors on de_dust2 (stage 1/2 cracks, cascading stacks, O(1) round reset!)
// - Preserves 100% of classic colliders, doorway widths, ramps, bombsites, spawns, and obstacle-free waypoints!
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { GAME_MODES } from './constants.js';

// Bake world-scale planar UVs directly into BoxGeometry so merged static walls share ONE material with zero stretching!
function makeTiledBoxGeo(w, h, d, tileScale = 3.2, singleFit = false) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (!singleFit) {
    const uv = geo.attributes.uv;
    const rW = Math.max(0.25, w / tileScale);
    const rH = Math.max(0.25, h / tileScale);
    const rD = Math.max(0.25, d / tileScale);
    // BoxGeometry vertex layout: 0..3 (+X: d×h), 4..7 (-X: d×h), 8..11 (+Y: w×d), 12..15 (-Y: w×d), 16..19 (+Z: w×h), 20..23 (-Z: w×h)
    const scales = [
      [rD, rH], [rD, rH],
      [rW, rD], [rW, rD],
      [rW, rH], [rW, rH]
    ];
    for (let f = 0; f < 6; f++) {
      const [su, sv] = scales[f];
      const base = f * 4;
      for (let k = 0; k < 4; k++) {
        uv.setXY(base + k, uv.getX(base + k) * su, uv.getY(base + k) * sv);
      }
    }
    uv.needsUpdate = true;
  }
  return geo;
}

// Build a world-transformed BufferGeometry helper cleanly ready for mergeGeometries
function xformGeo(geo, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(tx, ty, tz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')),
    new THREE.Vector3(sx, sy, sz)
  );
  geo.applyMatrix4(m);
  return geo;
}

export class MapBuilder {
  constructor(textureLib, assetManager = null) {
    this.tex = textureLib;
    this.assets = assetManager;
  }

  build(mapName) {
    if (mapName === 'fy_iceworld') {
      return this._buildIceworld();
    }
    return this._buildDust2();
  }

  _createContext(meta) {
    const group = new THREE.Group();
    const colliders = [];    // { minX, maxX, minY, maxY, minZ, maxZ, penetrable, surface, isFloor }
    const shootMeshes = [];  // Raycast targets for bullets & camera boom (with userData.collider)
    const radarWalls = [];   // 2D rects { x, z, w, d, color, disabled? }
    const destructibles = []; // Live destructible wood crates & doors (NEVER merged into static batches!)
    const destructibleById = new Map();

    const ownedGeos = new Set();
    const ownedMats = new Set();
    const ownMesh = (mesh, ownsLocalMat = false) => {
      if (!mesh) return mesh;
      if (mesh.geometry && !ownedGeos.has(mesh.geometry)) {
        ownedGeos.add(mesh.geometry);
        mesh.userData.ownedGeometry = true;
      }
      if (ownsLocalMat && mesh.material && !Array.isArray(mesh.material) && !ownedMats.has(mesh.material)) {
        ownedMats.add(mesh.material);
        mesh.userData.ownedMaterial = true;
      }
      return mesh;
    };

    // Static geometry merge buckets keyed by (material.uuid + shadow flags + renderOrder)
    const staticBuckets = new Map();
    const pushStaticGeo = (mat, geo, castShadow = false, receiveShadow = true, renderOrder = 0) => {
      if (!mat || !geo) return;
      const key = `${mat.uuid}_${castShadow ? 1 : 0}_${receiveShadow ? 1 : 0}_${renderOrder}`;
      let b = staticBuckets.get(key);
      if (!b) {
        b = { mat, castShadow, receiveShadow, renderOrder, geos: [] };
        staticBuckets.set(key, b);
      }
      b.geos.push(geo);
    };

    // Shared 1x1x1 unit cube + dummy cached material for ZERO-draw-call invisible static shootMeshes raycast proxies!
    const unitProxyGeo = new THREE.BoxGeometry(1, 1, 1);
    const rayProxyMat = this.tex.getSiteFloorBorderMaterial();
    let unitProxyOwned = false;
    const addStaticShootProxy = (cx, cy, cz, w, h, d, collider) => {
      const proxy = new THREE.Mesh(unitProxyGeo, rayProxyMat);
      proxy.position.set(cx, cy, cz);
      proxy.scale.set(w, h, d);
      proxy.visible = false; // Zero WebGL render cost; Three.js Raycaster still intersects layer-0 meshes!
      proxy.updateMatrixWorld(true);
      proxy.userData.collider = collider;
      proxy.userData.isMapGeometry = true;
      if (!unitProxyOwned) {
        unitProxyOwned = true;
        ownMesh(proxy, false);
        group.add(proxy); // Ensures main.js loadMap() disposes unitProxyGeo cleanly on map switch!
      }
      shootMeshes.push(proxy);
      return proxy;
    };

    // Build merged 4-side floor Contact AO strip geometry around an AABB
    const buildAoStripGeos = (minX, maxX, minZ, maxZ, yAO = 0.012, aoW = 0.65) => {
      const w = maxX - minX, d = maxZ - minZ;
      const makeStrip = (sw, sd, sx, sz, rotZ) => {
        const g = new THREE.PlaneGeometry(sw, sd);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rotZ, 'XYZ'));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(sx, yAO, sz), q, new THREE.Vector3(1, 1, 1));
        g.applyMatrix4(m);
        return g;
      };
      return [
        makeStrip(w, aoW, (minX + maxX) * 0.5, maxZ + aoW * 0.5, 0),
        makeStrip(w, aoW, (minX + maxX) * 0.5, minZ - aoW * 0.5, Math.PI),
        makeStrip(d, aoW, maxX + aoW * 0.5, (minZ + maxZ) * 0.5, Math.PI / 2),
        makeStrip(d, aoW, minX - aoW * 0.5, (minZ + maxZ) * 0.5, -Math.PI / 2)
      ];
    };

    const addBox = (x1, y1, z1, x2, y2, z2, matType, opts = {}) => {
      const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
      const minZ = Math.min(z1, z2), maxZ = Math.max(z1, z2);
      const w = maxX - minX, h = maxY - minY, d = maxZ - minZ;
      if (w <= 0.001 || h <= 0.001 || d <= 0.001) return null;

      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      const tileScale = opts.tileScale || 3.2;
      const singleFit = opts.singleFit ?? (matType === 'wood_crate' || matType === 'metal_crate' || matType === 'wood_door');
      const mat = opts.customMaterial || this.tex.getMaterial(matType, 1, 1);
      const castShadow = !opts.noShadow && h > 0.3 && maxY < 10;
      const receiveShadow = opts.receiveShadow !== undefined ? !!opts.receiveShadow : true;

      const collider = {
        minX, maxX, minY, maxY, minZ, maxZ,
        penetrable: !!opts.penetrable,
        surface: opts.surface || meta.defaultSurface,
        isFloor: !!opts.isFloor
      };

      let radarWall = null;
      if (!opts.isFloor && !opts.noRadar && maxY > 1.2 && minY < 3.2) {
        radarWall = {
          x: minX, z: minZ, w, d,
          color: opts.penetrable ? 'rgba(185,138,76,0.78)' : (opts.radarColor || 'rgba(130,155,120,0.45)')
        };
        radarWalls.push(radarWall);
      }

      // ---------------------------------------------------------------------
      // DESTRUCTIBLE PATH: Keep individual unmerged live mesh + crack overlay + extraVisuals!
      // ---------------------------------------------------------------------
      if (opts.destructible) {
        const dCfg = typeof opts.destructible === 'object' ? opts.destructible : {};
        const id = dCfg.id || `dest_${destructibles.length}`;
        const isDoor = !!dCfg.isDoor || matType === 'wood_door';
        const maxHp = dCfg.maxHp ?? (isDoor ? 160 : 140);

        collider.destructibleId = id;
        if (radarWall) radarWall.destructibleId = id;

        const geo = makeTiledBoxGeo(w, h, d, tileScale, singleFit);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx, cy, cz);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = receiveShadow;
        mesh.userData.collider = collider;
        mesh.userData.isMapGeometry = true;
        mesh.userData.destructibleId = id;
        ownMesh(mesh, false);
        group.add(mesh);

        if (!opts.noCollide) {
          colliders.push(collider);
          shootMeshes.push(mesh);
        }

        // Pre-built staggered crack overlay shell (0.018..0.024m prevents Z-fighting even on adjacent crates & stays inside door iron straps!)
        const crackPad = 0.018 + (destructibles.length % 3) * 0.003;
        const crackGeo = new THREE.BoxGeometry(w + crackPad, h + crackPad, d + crackPad);
        const crackMesh = new THREE.Mesh(crackGeo, this.tex.getDamageOverlayMaterial(1));
        crackMesh.position.set(cx, cy, cz);
        crackMesh.visible = false;
        crackMesh.castShadow = false;
        crackMesh.receiveShadow = false;
        crackMesh.renderOrder = 4;
        ownMesh(crackMesh, false);
        group.add(crackMesh);

        const extraVisuals = [];
        // Merge this destructible's own 4 Contact AO strips cleanly 4mm above static wall AO (y=0.016 vs 0.012 -> zero Z-fighting!)
        if (!opts.isFloor && !opts.noAO && Math.abs(minY) < 0.05 && h >= 1.1 && (w >= 1.2 || d >= 1.2)) {
          const aoMat = this.tex.getContactAoMaterial(meta.defaultSurface === 'snow' ? 0.24 : 0.34);
          const aoGeos = buildAoStripGeos(minX, maxX, minZ, maxZ, 0.016, isDoor ? 0.48 : 0.60);
          const mergedAo = mergeGeometries(aoGeos, false);
          for (const g of aoGeos) g.dispose();
          if (mergedAo) {
            const aoMesh = new THREE.Mesh(mergedAo, aoMat);
            aoMesh.renderOrder = 2;
            ownMesh(aoMesh, false);
            group.add(aoMesh);
            extraVisuals.push(aoMesh);
          }
        }

        const record = {
          id,
          isDoor,
          hp: maxHp,
          maxHp,
          destroyed: false,
          damageStage: 0,
          mesh,
          collider,
          radarWall,
          crackMesh,
          extraVisuals,
          cascadeChildren: Array.isArray(dCfg.cascadeChildren) ? [...dCfg.cascadeChildren] : [],
          bounds: { minX, maxX, minY, maxY, minZ, maxZ }
        };
        destructibles.push(record);
        destructibleById.set(id, record);
        return record;
      }

      // ---------------------------------------------------------------------
      // STATIC MERGED PATH: Bake world transform + planar UVs into shared material bucket!
      // ---------------------------------------------------------------------
      const geo = makeTiledBoxGeo(w, h, d, tileScale, singleFit);
      geo.translate(cx, cy, cz);
      pushStaticGeo(mat, geo, castShadow, receiveShadow, 0);

      if (!opts.noCollide) {
        colliders.push(collider);
        addStaticShootProxy(cx, cy, cz, w, h, d, collider);
      }

      // Static grounded Contact AO strips merged into ONE global AO draw call!
      if (!opts.isFloor && !opts.noAO && Math.abs(minY) < 0.05 && h >= 1.1 && (w >= 1.2 || d >= 1.2)) {
        const aoMat = this.tex.getContactAoMaterial(meta.defaultSurface === 'snow' ? 0.24 : 0.34);
        for (const sg of buildAoStripGeos(minX, maxX, minZ, maxZ)) {
          pushStaticGeo(aoMat, sg, false, false, 1);
        }
      }
      return null;
    };

    // Non-colliding, shadow-free BattleBit architectural detail box (merged cleanly into static buckets!)
    const addDecorBox = (x1, y1, z1, x2, y2, z2, matType, opts = {}) => addBox(x1, y1, z1, x2, y2, z2, matType, {
      noCollide: true,
      noShadow: true,
      noRadar: true,
      noAO: true,
      ...opts
    });

    // Lightweight volumetric-feel sunlit dust shaft (crossed additive feathered planes merged by sunbeam material!)
    const addSunbeamShaft = (cx, cy, cz, width, height, tiltX = 0.36, tiltZ = -0.34, baseYaw = 0, opacity = 0.13, colorHex = 0xffe6b0) => {
      const mat = this.tex.getSunbeamMaterial(opacity, colorHex);
      const qTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, 0, tiltZ, 'XYZ'));
      const pos = new THREE.Vector3(cx, cy, cz);
      const scale = new THREE.Vector3(1, 1, 1);
      for (const [pw, yawOff] of [[width, baseYaw], [width * 0.84, baseYaw + 0.62]]) {
        const g = new THREE.PlaneGeometry(pw, height);
        const q = qTilt.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yawOff, 0)));
        g.applyMatrix4(new THREE.Matrix4().compose(pos, q, scale));
        pushStaticGeo(mat, g, false, false, 6);
      }
    };

    // Smooth walkable stairs/ramp helper (steps <= 0.38m so players & bots climb effortlessly)
    const addRamp = (x1, z1, x2, z2, yStart, yEnd, axis, matType, steps = 6) => {
      const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
      const minZ = Math.min(z1, z2), maxZ = Math.max(z1, z2);
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        const stepTop = yStart + (yEnd - yStart) * ((i + 0.85) / steps);
        if (axis === 'z') {
          const sz1 = minZ + (maxZ - minZ) * t0;
          const sz2 = minZ + (maxZ - minZ) * t1;
          addBox(minX, Math.min(yStart, yEnd) - 0.1, sz1, maxX, stepTop, sz2, matType, {
            isFloor: true, noRadar: true, surface: meta.defaultSurface, tileScale: 2.5
          });
        } else {
          const sx1 = minX + (maxX - minX) * t0;
          const sx2 = minX + (maxX - minX) * t1;
          addBox(sx1, Math.min(yStart, yEnd) - 0.1, minZ, sx2, stepTop, maxZ, matType, {
            isFloor: true, noRadar: true, surface: meta.defaultSurface, tileScale: 2.5
          });
        }
      }
    };

    const addSiteDecal = (x, y, z, w, h, letter, rotY = 0) => {
      const mat = this.tex.getSiteDecalMaterial(letter);
      const g = xformGeo(new THREE.PlaneGeometry(w, h), x, y, z, 0, rotY, 0);
      pushStaticGeo(mat, g, false, false, 2);
    };

    const addSiteFloorBorder = (minX, maxX, minZ, maxZ, y) => {
      const lineMat = this.tex.getSiteFloorBorderMaterial();
      const t = 0.16;
      const w = maxX - minX, d = maxZ - minZ;
      const strips = [
        [w, t, (minX + maxX) * 0.5, minZ],
        [w, t, (minX + maxX) * 0.5, maxZ],
        [t, d, minX, (minZ + maxZ) * 0.5],
        [t, d, maxX, (minZ + maxZ) * 0.5]
      ];
      for (const [sw, sd, sx, sz] of strips) {
        const g = xformGeo(new THREE.PlaneGeometry(sw, sd), sx, y + 0.032, sz, -Math.PI / 2, 0, 0);
        pushStaticGeo(lineMat, g, false, false, 2);
      }
    };

    // Low-poly BattleBit tunnel ceiling lamp fixture (merged into static buckets!)
    const lampHousingMat = this.tex.getTintedDetailMaterial('metal', 0x2d3236, 0.50, 0.55, 0.65);
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe8b0 });
    const addTunnelLamp = (x, y, z) => {
      pushStaticGeo(lampHousingMat, xformGeo(new THREE.BoxGeometry(0.96, 0.12, 0.36), x, y, z), false, false, 0);
      pushStaticGeo(lampHousingMat, xformGeo(new THREE.BoxGeometry(0.10, 0.16, 0.10), x - 0.36, y + 0.08, z), false, false, 0);
      pushStaticGeo(lampHousingMat, xformGeo(new THREE.BoxGeometry(0.10, 0.16, 0.10), x + 0.36, y + 0.08, z), false, false, 0);
      pushStaticGeo(lampBulbMat, xformGeo(new THREE.BoxGeometry(0.80, 0.06, 0.24), x, y - 0.07, z), false, false, 0);
    };

    // Forged iron straps for destructible double doors: merged into 1 single mesh per door & attached to destRecord.extraVisuals!
    const skinDoubleDoor = (destRecord, x1, y1, z1, x2, y2, z2) => {
      if (!destRecord) return;
      const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1), d = Math.abs(z2 - z1);
      const alongZ = d > w;
      const span = alongZ ? d : w;
      const thick = alongZ ? w : d;
      const cx = (x1 + x2) * 0.5, cy = (y1 + y2) * 0.5, cz = (z1 + z2) * 0.5;
      const strapMat = this.tex.getTintedDetailMaterial('iron', 0x2d3238, 0.44, 0.72, 0.85);
      const rotY = alongZ ? Math.PI * 0.5 : 0;

      const partGeos = [];
      for (const hy of [-h * 0.34, 0, h * 0.34]) {
        partGeos.push(xformGeo(new THREE.BoxGeometry(span + 0.02, 0.14, thick + 0.06), 0, hy, 0));
      }
      for (const sx of [-span * 0.48, span * 0.48]) {
        partGeos.push(xformGeo(new THREE.BoxGeometry(0.12, h, thick + 0.04), sx, 0, 0));
      }
      const mergedStraps = mergeGeometries(partGeos, false);
      for (const g of partGeos) g.dispose();
      if (mergedStraps) {
        const strapMesh = new THREE.Mesh(mergedStraps, strapMat);
        strapMesh.position.set(cx, cy, cz);
        strapMesh.rotation.y = rotY;
        strapMesh.castShadow = false;
        strapMesh.receiveShadow = true;
        ownMesh(strapMesh, false);
        group.add(strapMesh);
        if (destRecord.extraVisuals) destRecord.extraVisuals.push(strapMesh);
      }
    };

    // Build a crisp low-poly BattleBit military ammo box (either merged static or attached to a destructible crate's extraVisuals!)
    const buildLowPolyAmmoBox = (x, y, z, rotY, attachToDestId = null) => {
      const ammoMat = this.tex.getTintedDetailMaterial('ammo', 0x45563d, 0.78, 0.18, 0.52);
      const latchMat = this.tex.getTintedDetailMaterial('latch', 0x282d32, 0.46, 0.65, 0.75);
      const bodyGeo = xformGeo(new THREE.BoxGeometry(0.56, 0.28, 0.32), 0, 0.14, 0);
      const lidGeo = xformGeo(new THREE.BoxGeometry(0.60, 0.06, 0.36), 0, 0.30, 0);
      const latchGeo = xformGeo(new THREE.BoxGeometry(0.12, 0.10, 0.38), 0, 0.25, 0);

      const destRec = attachToDestId ? destructibleById.get(attachToDestId) : null;
      if (destRec) {
        // Attach to destructible's extraVisuals so ammo box disappears cleanly when crate shatters!
        const grp = new THREE.Group();
        grp.position.set(x, y, z);
        grp.rotation.y = rotY;
        const bodyMerged = mergeGeometries([bodyGeo, lidGeo], false);
        bodyGeo.dispose(); lidGeo.dispose();
        const mBody = new THREE.Mesh(bodyMerged, ammoMat);
        mBody.receiveShadow = true;
        ownMesh(mBody, false);
        const mLatch = new THREE.Mesh(latchGeo, latchMat);
        ownMesh(mLatch, false);
        grp.add(mBody, mLatch);
        group.add(grp);
        destRec.extraVisuals.push(grp);
      } else {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
        const mat4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
        bodyGeo.applyMatrix4(mat4);
        lidGeo.applyMatrix4(mat4);
        latchGeo.applyMatrix4(mat4);
        pushStaticGeo(ammoMat, bodyGeo, false, true, 0);
        pushStaticGeo(ammoMat, lidGeo, false, true, 0);
        pushStaticGeo(latchMat, latchGeo, false, true, 0);
      }
    };

    // BattleBit Low-Poly Concrete Jersey Road Barrier (1:1 stepped visual + colliders + shootMeshes alignment!)
    const addConcreteBarrier = (x, y, z, rotY = 0) => {
      const concMat = this.tex.getTintedDetailMaterial('concrete', 0xbab4a6, 0.92, 0.02, 0.38);
      const stripeMat = this.tex.getTintedDetailMaterial('hazard', 0xd69628, 0.78, 0.04, 0.42);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
      const mat4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
      // Wide foot plinth + tapered upper body + top rail + caution strip (all merged cleanly into static buckets!)
      const parts = [
        xformGeo(new THREE.BoxGeometry(1.80, 0.24, 0.76), 0, 0.12, 0),
        xformGeo(new THREE.BoxGeometry(1.76, 0.44, 0.46), 0, 0.46, 0),
        xformGeo(new THREE.BoxGeometry(1.74, 0.24, 0.38), 0, 0.80, 0)
      ];
      for (const g of parts) {
        g.applyMatrix4(mat4);
        pushStaticGeo(concMat, g, true, true, 0);
      }
      const stripe = xformGeo(new THREE.BoxGeometry(1.40, 0.10, 0.42), 0, 0.82, 0);
      stripe.applyMatrix4(mat4);
      pushStaticGeo(stripeMat, stripe, false, true, 0);

      // 2-tier axis-aligned solid colliders + shootMeshes matching lower plinth & upper body 1:1 (zero invisible air hits over top lip!)
      const cCos = Math.abs(Math.cos(rotY)), cSin = Math.abs(Math.sin(rotY));
      const tiers = [
        { hw: 0.90, hd: 0.38, y0: 0.00, y1: 0.24 },
        { hw: 0.88, hd: 0.23, y0: 0.24, y1: 0.92 }
      ];
      for (const t of tiers) {
        const extX = cCos * t.hw + cSin * t.hd;
        const extZ = cSin * t.hw + cCos * t.hd;
        const col = {
          minX: x - extX, maxX: x + extX,
          minY: y + t.y0, maxY: y + t.y1,
          minZ: z - extZ, maxZ: z + extZ,
          penetrable: false, surface: 'stone', isFloor: false
        };
        colliders.push(col);
        addStaticShootProxy(x, y + (t.y0 + t.y1) * 0.5, z, extX * 2, t.y1 - t.y0, extZ * 2, col);
      }

      // Grounded Contact AO strip beneath the Jersey barrier base plinth
      if (Math.abs(y) < 0.05) {
        const baseExtX = cCos * 0.90 + cSin * 0.38;
        const baseExtZ = cSin * 0.90 + cCos * 0.38;
        const aoMat = this.tex.getContactAoMaterial(meta.defaultSurface === 'snow' ? 0.24 : 0.34);
        for (const sg of buildAoStripGeos(x - baseExtX, x + baseExtX, z - baseExtZ, z + baseExtZ, 0.012, 0.45)) {
          pushStaticGeo(aoMat, sg, false, false, 1);
        }
      }
    };

    // Non-colliding Iconic Dust2 Architectural Props (all merged into static material buckets -> tiny DC count!)
    const addDust2Props = () => {
      const beamMat = this.tex.getTintedDetailMaterial('wood', 0x7c5432, 0.88, 0.04, 0.42);
      const ironMat = this.tex.getTintedDetailMaterial('iron', 0x2c3136, 0.44, 0.72, 0.82);
      const cableMat = this.tex.getTintedDetailMaterial('cable', 0x1b1e22, 0.80, 0.05, 0.35);
      const drumMat = this.tex.getTintedDetailMaterial('drum_g', 0x4e604a, 0.56, 0.42, 0.65);
      const drumRust = this.tex.getTintedDetailMaterial('drum_r', 0x8f4b2c, 0.68, 0.32, 0.55);
      const propCrateMat = this.tex.getTintedDetailMaterial('prop_crate', 0x6c6148, 0.86, 0.06, 0.42);
      const jerryMat = this.tex.getTintedDetailMaterial('jerry', 0x3f5e3b, 0.58, 0.34, 0.62);
      const cementMat = this.tex.getTintedDetailMaterial('cement', 0xc2b69e, 0.94, 0.02, 0.36);
      const winHoleMat = new THREE.MeshBasicMaterial({ color: 0x17120e });
      const skylightGlowMat = new THREE.MeshBasicMaterial({ color: 0xfff5d8 });
      const sandMat = this.tex.getMaterial('dust_sand', 1, 1);

      // 1. Protruding wooden roof support beams along upper Dust2 adobe walls
      const beamRows = [
        { x: -10, y: 5.5, zStart: 11, zEnd: 25, dir: 1 },
        { x: 10,  y: 5.5, zStart: 9,  zEnd: 25, dir: -1 },
        { x: 24,  y: 5.6, zStart: -11, zEnd: 17, dir: 1 },
        { x: 44,  y: 5.8, zStart: -15, zEnd: 15, dir: -1 },
        { x: -18, y: 5.5, zStart: -38, zEnd: -13, dir: 1 }
      ];
      for (const row of beamRows) {
        for (let z = row.zStart; z <= row.zEnd; z += 3.5) {
          pushStaticGeo(beamMat, xformGeo(new THREE.BoxGeometry(1.1, 0.24, 0.24), row.x + row.dir * 0.45, row.y, z), false, true, 0);
        }
      }

      // 2. Decorative recessed dark barred windows high on adobe facade walls
      const addWallWindow = (x, y, z, rotY) => {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
        const mat4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
        const fGeo = new THREE.BoxGeometry(1.65, 1.95, 0.16).applyMatrix4(mat4);
        const hGeo = new THREE.BoxGeometry(1.36, 1.66, 0.20).applyMatrix4(mat4);
        pushStaticGeo(beamMat, fGeo, false, true, 0);
        pushStaticGeo(winHoleMat, hGeo, false, false, 0);
        for (let bx = -0.42; bx <= 0.42; bx += 0.28) {
          const bGeo = xformGeo(new THREE.CylinderGeometry(0.025, 0.025, 1.66, 6), bx, 0, 0.06).applyMatrix4(mat4);
          pushStaticGeo(ironMat, bGeo, false, false, 0);
        }
      };
      addWallWindow(-9.9, 4.2, 18, Math.PI / 2);
      addWallWindow(9.9, 4.2, 16, -Math.PI / 2);
      addWallWindow(43.9, 4.4, -2, -Math.PI / 2);
      addWallWindow(43.9, 4.4, 8, -Math.PI / 2);
      addWallWindow(-43.9, 4.2, -24, Math.PI / 2);
      addWallWindow(12, 4.6, -39.9, 0);
      addWallWindow(-10, 4.6, -39.9, 0);

      // 3. Overhead sagging desert power cables spanning Mid, Long A & CT Mid!
      const addCable = (p1, p2, sag = 1.4) => {
        const mid = new THREE.Vector3((p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5 - sag, (p1[2] + p2[2]) * 0.5);
        const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(...p1), mid, new THREE.Vector3(...p2)]);
        pushStaticGeo(cableMat, new THREE.TubeGeometry(curve, 12, 0.032, 5, false), false, false, 0);
      };
      addCable([-11, 6.2, 14], [11, 6.2, 10], 1.1);
      addCable([-11, 6.0, 2], [11, 6.0, -2], 0.95);
      addCable([23, 6.4, 12], [44, 6.4, 4], 1.5);
      addCable([23, 6.4, -6], [44, 6.4, -12], 1.3);
      addCable([-19, 6.2, -22], [18, 6.2, -28], 1.8);

      // 4. Recessed Stone Archway Framing (Mid Doors, Long Doors & B Tunnel Entrance — ZERO Z-fighting!)
      addDecorBox(-5.92, -0.04, -9.65, -5.35, 3.72, -9.38, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(5.35, -0.04, -9.65, 5.92, 3.72, -9.38, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-6.12, 3.66, -9.69, 6.12, 4.12, -9.34, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(-0.68, 3.56, -9.73, 0.68, 4.26, -9.28, 'dust_wall',   { tileScale: 1.8 });

      addDecorBox(-5.92, -0.04, -11.42, -5.35, 3.72, -11.15, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(5.35, -0.04, -11.42, 5.92, 3.72, -11.15, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-6.12, 3.66, -11.46, 6.12, 4.12, -11.11, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(-0.68, 3.56, -11.52, 0.68, 4.26, -11.07, 'dust_wall',   { tileScale: 1.8 });

      addDecorBox(25.42, -0.04, 20.95, 25.95, 3.72, 21.22, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(34.05, -0.04, 20.95, 34.58, 3.72, 21.22, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(25.24, 3.66, 20.91, 34.76, 4.12, 21.26, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(29.32, 3.56, 20.87, 30.68, 4.26, 21.32, 'dust_wall',   { tileScale: 1.8 });

      addDecorBox(25.42, -0.04, 18.78, 25.95, 3.72, 19.05, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(34.05, -0.04, 18.78, 34.58, 3.72, 19.05, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(25.24, 3.66, 18.74, 34.76, 4.12, 19.09, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(29.32, 3.56, 18.68, 30.68, 4.26, 19.13, 'dust_wall',   { tileScale: 1.8 });

      addDecorBox(-38.58, -0.04, 21.95, -38.05, 3.92, 22.22, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-27.95, -0.04, 21.95, -27.42, 3.92, 22.22, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-38.76, 3.86, 21.91, -27.24, 4.32, 22.26, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(-33.68, 3.76, 21.87, -32.32, 4.46, 22.32, 'dust_wall',   { tileScale: 1.8 });

      // 5. Sandstone Top-Wall Cornice Trims & Perimeter String-Course Molding
      addDecorBox(-12.16, 6.00, -9.38,  -9.84, 6.42, 27.14,  'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(-12.16, 6.00, -19.14, -9.84, 6.42, -11.42, 'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(9.84,   6.00, 6.86,   12.16, 6.42, 27.14,  'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(9.84,   6.00, -9.38,  12.16, 6.42, -3.86,  'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(9.84,   6.00, -19.14, 12.16, 6.42, -11.42, 'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(-12.22, 6.06, -11.36, 12.22, 6.52, -9.44,  'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(12.22,  6.04, 18.82,  43.82, 6.48, 21.18,  'dust_wall_b', { tileScale: 2.8 });
      addDecorBox(21.84,  6.22, -14.16, 24.16, 6.64, 18.74,  'dust_wall_b', { tileScale: 2.6 });
      addDecorBox(-20.16, 6.00, -39.82, -17.84, 6.44, -9.84, 'dust_wall_b', { tileScale: 2.6 });

      addDecorBox(-43.70, 6.95, -40.05, 43.70, 7.32, -39.76, 'dust_wall_b', { tileScale: 3.0 });
      addDecorBox(-43.70, 6.95, 43.76,  43.70, 7.32, 44.05,  'dust_wall_b', { tileScale: 3.0 });
      addDecorBox(43.76,  6.95, -39.70, 44.05, 7.32, 43.70,  'dust_wall_b', { tileScale: 3.0 });
      addDecorBox(-44.05, 6.95, -39.70, -43.76, 7.32, 43.70, 'dust_wall_b', { tileScale: 3.0 });

      // 6. Crisp Sandstone Baseboards along Main Sightlines
      addDecorBox(-10.05, -0.05, 16.75, -9.89, 0.34, 26.80, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-10.05, -0.05, 9.25,  -9.89, 0.34, 13.75, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-10.05, -0.05, -9.25, -9.89, 0.34, -2.25, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(9.89,   -0.05, 7.25,  10.05, 0.34, 26.80, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(9.89,   -0.05, -9.25, 10.05, 0.34, -4.25, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(23.95,  -0.05, -13.75, 24.11, 0.34, 6.20, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(23.95,  -0.05, 10.25, 24.11, 0.34, 16.80, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(43.89,  -0.05, -10.75, 44.05, 0.34, -9.25, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(43.89,  -0.05, -5.45, 44.05, 0.34, 0.75,  'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(43.89,  -0.05, 4.80,  44.05, 0.34, 8.60,  'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-9.80,  -0.05, -40.05, 16.80, 0.34, -39.89, 'dust_wall_b', { tileScale: 2.4 });
      addDecorBox(-20.11, -0.05, -39.65, -19.95, 0.34, -33.25, 'dust_wall_b', { tileScale: 2.2 });
      addDecorBox(-20.11, -0.05, -16.75, -19.95, 0.34, -12.25, 'dust_wall_b', { tileScale: 2.2 });

      // 7. Upper B-Tunnel Skylight Aperture Grille + Volumetric Sunlit Dust Shafts
      pushStaticGeo(skylightGlowMat, xformGeo(new THREE.PlaneGeometry(1.9, 1.9), -30.2, 4.555, 2.0, Math.PI / 2, 0, 0), false, false, 0);
      for (const [fw, fh, fd, fx, fz] of [
        [2.16, 0.060, 0.14, 0, -1.0], [2.16, 0.060, 0.14, 0, 1.0],
        [0.14, 0.052, 1.84, -1.0, 0], [0.14, 0.052, 1.84, 1.0, 0],
        [1.84, 0.044, 0.06, 0, -0.35], [1.84, 0.044, 0.06, 0, 0.35]
      ]) {
        pushStaticGeo(ironMat, xformGeo(new THREE.BoxGeometry(fw, fh, fd), -30.2 + fx, 4.53, 2.0 + fz), false, false, 0);
      }

      // Unified sunbeam material -> all 5 shafts merge into 1 single Draw Call!
      addSunbeamShaft(-30.95, 2.30,  1.30, 2.15, 4.9, 0.28, -0.32, 0.35, 0.14, 0xffe6b2);
      addSunbeamShaft(-33.00, 1.90, 18.40, 4.60, 4.6, 0.44, -0.28, 0.00, 0.14, 0xffe6b2);
      addSunbeamShaft(-12.40, 1.90,  3.10, 3.80, 4.6, 0.26, -0.46, 1.57, 0.14, 0xffe6b2);
      addSunbeamShaft( -0.40, 1.82, -11.90, 2.15, 4.5, 0.48, -0.22, 0.00, 0.14, 0xffe6b2);
      addSunbeamShaft( 29.60, 1.85, 17.70, 3.20, 4.4, 0.46, -0.24, 0.00, 0.14, 0xffe6b2);

      // 8. Low-Poly BattleBit Tactical Props (Drums, Supply Cases, Ammo Boxes, Jerrycans, Cement Bags, Concrete Barriers, Sand Drifts!)
      const drums = [
        [42.8, 0, 17.5, drumMat], [41.9, 0, 17.8, drumRust],
        [42.8, 1.8, -38.6, drumRust], [-42.6, 0, -13.5, drumMat],
        [-11.2, 0, -38.8, drumMat], [24.7, 0, 17.6, drumRust]
      ];
      for (const [dx, dy, dz, dMat] of drums) {
        pushStaticGeo(dMat, xformGeo(new THREE.CylinderGeometry(0.40, 0.40, 1.12, 10), dx, dy + 0.56, dz), false, true, 0);
        // Low-poly rolling barrel ribs
        pushStaticGeo(ironMat, xformGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 10), dx, dy + 0.34, dz), false, false, 0);
        pushStaticGeo(ironMat, xformGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 10), dx, dy + 0.78, dz), false, false, 0);
      }

      // Low-poly decorative equipment cases
      const smallCrates = [
        [33.4, 1.8, -28.0, 0.14, 0.96, 0.54, 0.56],
        [-28.2, 0, -24.2, -0.22, 0.90, 0.52, 0.54],
        [-8.0, 0, 22.8, 0.08, 0.86, 0.48, 0.50],
        [11.8, 1.6, 41.2, 0.25, 0.90, 0.52, 0.54]
      ];
      for (const [x, y, z, rot, w, h, d] of smallCrates) {
        pushStaticGeo(propCrateMat, xformGeo(new THREE.BoxGeometry(w, h, d), x, y + h * 0.5, z, 0, rot, 0), false, true, 0);
        pushStaticGeo(ironMat, xformGeo(new THREE.BoxGeometry(w + 0.03, 0.07, d + 0.03), x, y + h - 0.06, z, 0, rot, 0), false, false, 0);
      }

      // Military ammo boxes: 2 on indestructible metal crates (static), 2 on destructible crates (attached to extraVisuals!)
      buildLowPolyAmmoBox(-26.0, 1.7, -34.0, -0.4, null);
      buildLowPolyAmmoBox(-2.5, 1.7, -33.4, 0.3, null);
      buildLowPolyAmmoBox(29.9, 3.2, -27.8, 0.5, 'a_short_crate');
      buildLowPolyAmmoBox(6.2, 1.45, 4.6, 0.8, 'mid_xbox');

      // Low-poly green military jerrycans
      const cans = [
        [41.2, 0, 17.5, 0.7], [-41.9, 0, -13.1, -0.5],
        [-10.5, 0, -38.4, 1.1], [24.8, 1.8, -35.8, 0.3]
      ];
      for (const [x, y, z, rot] of cans) {
        pushStaticGeo(jerryMat, xformGeo(new THREE.BoxGeometry(0.36, 0.48, 0.20), x, y + 0.24, z, 0, rot, 0), false, true, 0);
        pushStaticGeo(ironMat, xformGeo(new THREE.BoxGeometry(0.18, 0.08, 0.08), x, y + 0.52, z, 0, rot, 0), false, false, 0);
      }

      // Low-poly stacked cement bags
      const bags = [
        [42.4, 0, 14.4, 0.25], [42.3, 0.22, 14.3, 0.45],
        [-42.4, 0, 18.6, -0.3], [-12.6, 1.6, 34.4, 0.15]
      ];
      for (const [x, y, z, rot] of bags) {
        pushStaticGeo(cementMat, xformGeo(new THREE.BoxGeometry(0.76, 0.22, 0.48), x, y + 0.11, z, 0, rot, 0), false, true, 0);
      }

      // 2 Solid Collidable Concrete Road Barriers (added to BOTH colliders AND shootMeshes!)
      addConcreteBarrier(-14.2, 0, -37.2, 0.0);
      addConcreteBarrier(40.8, 0, 34.5, 0.0);

      // Corner sand wedges cleanly inside perimeter walls
      const drifts = [
        [-42.2, 0, 39.5], [42.2, 0, 39.0], [42.4, 0, 9.8], [-8.8, 0, 19.6], [8.8, 0, 21.0]
      ];
      for (const [sx, sy, sz] of drifts) {
        pushStaticGeo(sandMat, xformGeo(new THREE.ConeGeometry(1.45, 0.46, 7), sx, sy + 0.14, sz, 0, 0, 0, 1.1, 0.65, 1.4), false, true, 0);
      }

      // Track our 2 local basic materials for exact 1x disposal on map switch
      const localMats = [winHoleMat, skylightGlowMat];
      return localMats;
    };

    // Non-colliding Iconic Iceworld Winter Props (ALL merged into static material buckets -> ~12 total Draw Calls!)
    const addIceworldProps = () => {
      const icicleMat = new THREE.MeshStandardMaterial({
        color: 0xdcf4ff, roughness: 0.16, metalness: 0.16,
        transparent: true, opacity: 0.84, envMapIntensity: 1.25
      });
      const snowMat = this.tex.getMaterial('ice_floor', 1, 1);
      const rimMat = this.tex.getGlacierRimMaterial();
      const iceGlowMat = this.tex.getIceGlowMaterial(0.22, 0x5cd8ff);
      const snowEdgeMat = this.tex.getSnowEdgeMaterial(0.56);

      const pillarBounds = [
        [-14.5, -13.0, -5.5, -4.5],
        [  5.5, -13.0, 14.5, -4.5],
        [-14.5,   4.5, -5.5, 13.0],
        [  5.5,   4.5, 14.5, 13.0]
      ];
      for (const [x1, z1, x2, z2] of pillarBounds) {
        const px = (x1 + x2) * 0.5;
        const pz = (z1 + z2) * 0.5;

        // 1. Sculpted crystal glacier vertical corner bevel rims (0.055m proud, y=0.04..4.94 -> ZERO Z-fighting!)
        for (const [cx, cz] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]]) {
          pushStaticGeo(rimMat, xformGeo(new THREE.BoxGeometry(0.11, 4.90, 0.11), cx, 2.49, cz), false, true, 0);
        }
        // Frosted crown rim collar strictly below y=5.20 snow cap
        addDecorBox(x1 - 0.10, 4.98, z1 - 0.10, x2 + 0.10, 5.15, z2 + 0.10, 'ice_floor', { customMaterial: rimMat });

        // 2. Subtle cool cyan sub-surface bounce glow beneath each central ice pillar
        pushStaticGeo(iceGlowMat, xformGeo(new THREE.PlaneGeometry(13.4, 12.8), px, 0.032, pz, -Math.PI / 2, 0, 0), false, false, 2);

        // 3. Icicle fringes dangling cleanly off overhanging snow-cap lip edges (merged into 1 DC!)
        for (let i = -3.8; i <= 3.8; i += 1.25) {
          for (const sideZ of [-4.34, 4.34]) {
            const len = 0.35 + Math.abs(Math.sin(i * 3.1 + sideZ)) * 0.42;
            pushStaticGeo(icicleMat, xformGeo(new THREE.ConeGeometry(0.08, len, 6), px + i, 5.2 - len * 0.48, pz + sideZ, Math.PI, 0, 0), false, false, 0);
          }
          for (const sideX of [-4.59, 4.59]) {
            const len = 0.32 + Math.abs(Math.cos(i * 2.9 + sideX)) * 0.38;
            pushStaticGeo(icicleMat, xformGeo(new THREE.ConeGeometry(0.08, len, 6), px + sideX, 5.2 - len * 0.48, pz + i, Math.PI, 0, 0), false, false, 0);
          }
        }

        // 4. Soft wind-blown snow drifts nestled at pillar corners + feathered snow-drift floor edge blend!
        for (const [ox, oz] of [[-4.5, -4.3], [4.5, -4.3], [-4.5, 4.3], [4.5, 4.3]]) {
          pushStaticGeo(snowMat, xformGeo(new THREE.SphereGeometry(0.95, 8, 6), px + ox, 0.06, pz + oz, 0, 0, 0, 1.3, 0.30, 1.3), false, true, 0);
          pushStaticGeo(snowEdgeMat, xformGeo(new THREE.PlaneGeometry(3.5, 3.5), px + ox, 0.036, pz + oz, -Math.PI / 2, 0, 0), false, false, 3);
        }
      }

      // Center ice block snow-crust cap + cyan sub-surface bounce glow
      addDecorBox(-2.26, 1.38, -1.66, 2.26, 1.50, 1.66, 'ice_floor', { tileScale: 2.2 });
      pushStaticGeo(iceGlowMat, xformGeo(new THREE.PlaneGeometry(6.8, 6.0), 0, 0.032, 0, -Math.PI / 2, 0, 0), false, false, 2);

      // Frosted glacier upper perimeter rim rail along inner arena walls
      addDecorBox(-22.34, 7.28, -22.55, 22.34, 7.45, -22.36, 'ice_floor', { customMaterial: rimMat });
      addDecorBox(-22.34, 7.28,  22.36, 22.34, 7.45,  22.55, 'ice_floor', { customMaterial: rimMat });
      addDecorBox(-22.55, 7.28, -22.32, -22.36, 7.45, 22.32, 'ice_floor', { customMaterial: rimMat });
      addDecorBox( 22.36, 7.28, -22.32,  22.55, 7.45, 22.32, 'ice_floor', { customMaterial: rimMat });

      // Subtle cool glacial bounce fill lights inside central cross-lanes (3 PointLights -> fast 120 FPS!)
      const centerIceLight = new THREE.PointLight(0x8ce5ff, 0.95, 26, 1.5);
      centerIceLight.position.set(0, 2.2, 0);
      const westIceLight = new THREE.PointLight(0xa2edff, 0.65, 18, 1.6);
      westIceLight.position.set(-10, 1.6, 0);
      const eastIceLight = new THREE.PointLight(0xa2edff, 0.65, 18, 1.6);
      eastIceLight.position.set(10, 1.6, 0);
      group.add(centerIceLight, westIceLight, eastIceLight);

      return [icicleMat];
    };

    // Finalize all static geometry buckets into ~12-18 merged Draw Calls with ownedGeometry = true!
    const flushStaticBatches = (localOwnedMaterials = []) => {
      const ownedMatSet = new Set(localOwnedMaterials);
      ownedMatSet.add(lampBulbMat);
      const usedOwnedMats = new Set();
      for (const b of staticBuckets.values()) {
        if (!b.geos.length) continue;
        const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
        if (b.geos.length > 1) {
          for (const g of b.geos) g.dispose();
        }
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, b.mat);
        mesh.castShadow = b.castShadow;
        mesh.receiveShadow = b.receiveShadow;
        mesh.renderOrder = b.renderOrder;
        mesh.userData.isMapGeometry = true;
        const ownsMat = ownedMatSet.has(b.mat);
        if (ownsMat) usedOwnedMats.add(b.mat);
        ownMesh(mesh, ownsMat);
        group.add(mesh);
      }
      for (const m of ownedMatSet) {
        if (!usedOwnedMats.has(m)) m.dispose();
      }
      if (!unitProxyOwned) unitProxyGeo.dispose();
      staticBuckets.clear();
    };

    return {
      group, colliders, shootMeshes, radarWalls, destructibles,
      addBox, addDecorBox, addSunbeamShaft, addRamp, addSiteDecal, addSiteFloorBorder,
      addTunnelLamp, skinDoubleDoor, addDust2Props, addIceworldProps, flushStaticBatches, meta
    };
  }

  // =========================================================================
  // MAP 1: de_dust2 (沙漠灰 — BattleBit Crisp Low-Poly + 23 Destructibles!)
  // =========================================================================
  _buildDust2() {
    const meta = {
      name: 'de_dust2',
      displayName: 'de_dust2 (沙漠灰)',
      mode: GAME_MODES.BOMB,
      defaultSurface: 'sand',
      skyColor: 0xe6d4b2,
      fogColor: 0xe6d3ae,
      fogNear: 58,
      fogFar: 150,
      sunColor: 0xfff4d6,
      sunIntensity: 1.35,
      ambientColor: 0xbcb096,
      ambientIntensity: 0.88,
      bounds: { minX: -46, maxX: 46, minZ: -42, maxZ: 46 }
    };
    const ctx = this._createContext(meta);
    const { addBox, addRamp, addSiteDecal, addSiteFloorBorder, addTunnelLamp, skinDoubleDoor } = ctx;

    // 1. Main Desert Floor Slab
    addBox(-46, -1.0, -42, 46, 0, 46, 'dust_sand', { isFloor: true, tileScale: 4.5, surface: 'sand' });

    // 2. Outer Perimeter Sandstone Walls (high desert architecture)
    addBox(-46, 0, -42, 46, 9.5, -40, 'dust_wall');  // North wall (behind A / CT / B)
    addBox(-46, 0, 44, 46, 9.5, 46, 'dust_wall');    // South wall (behind T Spawn)
    addBox(-46, 0, -40, -44, 9.5, 44, 'dust_wall');  // West wall (B side)
    addBox(44, 0, -40, 46, 9.5, 44, 'dust_wall');    // East wall (Long A side)

    // Decorative upper desert towers/parapets for iconic Dust2 skyline
    addBox(-46, 9.5, -42, -24, 14, -39, 'dust_wall_b', { noCollide: true, noRadar: true });
    addBox(20, 9.5, -42, 46, 15, -39, 'dust_wall_b', { noCollide: true, noRadar: true });
    addBox(43, 9.5, -18, 46, 14, 16, 'dust_wall_b', { noCollide: true, noRadar: true });
    addBox(-16, 9.5, 43, 16, 13.5, 46, 'dust_wall_b', { noCollide: true, noRadar: true });

    // 3. T SPAWN
    addBox(-14, 0, 32, 16, 1.6, 44, 'dust_tile', { isFloor: true, noRadar: true, surface: 'stone' });
    addBox(-14, 1.6, 32.0, -3.5, 3.2, 33.0, 'dust_wall_b', { noAO: true });
    addBox(3.5, 1.6, 32.0, 16, 3.2, 33.0, 'dust_wall_b', { noAO: true });
    addRamp(-3.4, 25.5, 3.4, 32.0, 0, 1.6, 'z', 'dust_tile', 6);   // Suicide -> Mid
    addRamp(-20.0, 33.0, -14.0, 41.0, 0, 1.6, 'x', 'dust_tile', 6); // West -> Outside B
    addRamp(16.0, 32.0, 22.0, 40.0, 1.6, 0, 'x', 'dust_tile', 6);   // East -> Outside Long A

    // 4. MID LANE + MID DOUBLE DOORS + XBOX
    addBox(-12, 0, 9, -10, 6.2, 27, 'dust_wall');
    addBox(-12, 0, -19, -10, 6.2, -2, 'dust_wall');
    addBox(-12, 3.8, -2, -10, 6.2, 9, 'dust_wall_b', { noRadar: true });

    addBox(10, 0, 7, 12, 6.2, 27, 'dust_wall');
    addBox(10, 0, -19, 12, 6.2, -4, 'dust_wall');

    // [Destructible #1] Classic Mid Xbox crate (high durability 240 HP!)
    addBox(4.8, 0, 3.2, 7.6, 1.45, 6.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.8,
      destructible: { id: 'mid_xbox', maxHp: 240 }
    });
    // [Destructible #2] Mid left cover box
    addBox(-9.5, 0, 14, -7.2, 1.5, 16.5, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5,
      destructible: { id: 'mid_left', maxHp: 140 }
    });

    // ICONIC MID DOUBLE DOORS ([Destructibles #3, #4])
    addBox(-10, 0, -11.2, -5.4, 6.2, -9.6, 'dust_wall_b');
    addBox(5.4, 0, -11.2, 10, 6.2, -9.6, 'dust_wall_b');
    addBox(-5.4, 3.6, -11.2, 5.4, 6.2, -9.6, 'dust_wall_b', { noRadar: true });
    const midDoorL = addBox(-5.4, 0, -10.6, -1.15, 3.6, -10.0, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.6,
      destructible: { id: 'mid_door_l', maxHp: 160, isDoor: true }
    });
    const midDoorR = addBox(1.15, 0, -10.6, 5.4, 3.6, -10.0, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.6,
      destructible: { id: 'mid_door_r', maxHp: 160, isDoor: true }
    });
    skinDoubleDoor(midDoorL, -5.4, 0, -10.6, -1.15, 3.6, -10.0);
    skinDoubleDoor(midDoorR, 1.15, 0, -10.6, 5.4, 3.6, -10.0);

    // 5. SHORT A / CATWALK
    addRamp(10.0, -4.0, 16.0, 7.0, 0, 1.8, 'x', 'dust_tile', 6);
    addBox(16, 0, -18, 22, 1.8, 7.0, 'dust_tile', { isFloor: true, noRadar: true, surface: 'stone' });
    addBox(22, 0, -14, 24, 6.4, 19, 'dust_wall');
    addBox(16.0, 1.8, -18, 16.7, 3.0, -4, 'dust_wall_b', { noAO: true });
    // [Destructible #5] Catwalk crate
    addBox(18.5, 1.8, -11, 21.0, 3.2, -8.5, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5, noAO: true,
      destructible: { id: 'catwalk_crate', maxHp: 140 }
    });

    // 6. LONG A + LONG DOORS + A SITE (East side)
    addBox(12, 0, 19, 26, 6.2, 21, 'dust_wall');
    addBox(34, 0, 19, 44, 6.2, 21, 'dust_wall');
    addBox(26, 3.6, 19, 34, 6.2, 21, 'dust_wall_b', { noRadar: true });
    // [Destructibles #6, #7] Penetrable Long Doors wings
    const longDoorL = addBox(26.0, 0, 19.7, 27.9, 3.6, 20.3, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.4,
      destructible: { id: 'long_door_l', maxHp: 160, isDoor: true }
    });
    const longDoorR = addBox(32.1, 0, 19.7, 34.0, 3.6, 20.3, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.4,
      destructible: { id: 'long_door_r', maxHp: 160, isDoor: true }
    });
    skinDoubleDoor(longDoorL, 26.0, 0, 19.7, 27.9, 3.6, 20.3);
    skinDoubleDoor(longDoorR, 32.1, 0, 19.7, 34.0, 3.6, 20.3);

    // Long A cover crates (indestructible blue metal crate + [Destructibles #8, #9])
    addBox(24.2, 0, 6.5, 27.6, 2.2, 10.0, 'metal_crate', { surface: 'metal', tileScale: 2.8 });
    addBox(38.0, 0, 1.0, 42.5, 1.5, 4.5, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.6,
      destructible: { id: 'long_pit_crate', maxHp: 140 }
    });
    addBox(39.5, 0, -9.0, 43.2, 1.8, -5.8, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.6,
      destructible: { id: 'long_corner_crate', maxHp: 140 }
    });

    // A SITE ELEVATED PLATFORM
    addBox(18, 0, -40, 44, 1.8, -18, 'dust_tile', { isFloor: true, noRadar: true, surface: 'stone' });
    addRamp(24.0, -18.0, 44.0, -11.0, 1.8, 0, 'z', 'dust_sand', 6);
    addRamp(12.0, -34.0, 18.0, -23.0, 0, 1.8, 'x', 'dust_tile', 6);
    addBox(17.2, 0, -23, 18.0, 2.7, -18, 'dust_wall_b');
    addBox(17.2, 0, -40, 18.0, 2.7, -34, 'dust_wall_b');

    // A Site Classic Crates ([Destructibles #10, #11, #12, #13] + cascade a_stack_bottom -> a_stack_top!)
    addBox(26.0, 1.8, -29.0, 29.0, 3.8, -26.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5, noAO: true,
      destructible: { id: 'a_stack_bottom', maxHp: 140, cascadeChildren: ['a_stack_top'] }
    });
    addBox(29.0, 1.8, -29.0, 31.2, 3.2, -26.8, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.2, noAO: true,
      destructible: { id: 'a_short_crate', maxHp: 140 }
    });
    addBox(26.5, 3.8, -28.6, 28.5, 5.2, -26.6, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.0, noAO: true,
      destructible: { id: 'a_stack_top', maxHp: 140 }
    });
    addBox(35.5, 1.8, -34.5, 38.5, 3.5, -31.5, 'metal_crate', { surface: 'metal', tileScale: 2.5, noAO: true });
    addBox(22.0, 1.8, -36.5, 24.5, 3.3, -34.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.4, noAO: true,
      destructible: { id: 'a_goose_crate', maxHp: 140 }
    });
    addSiteDecal(21.5, 5.1, -39.97, 3.2, 3.2, 'A', 0);
    addSiteDecal(24.03, 3.2, -4.0, 2.3, 2.3, 'A', Math.PI * 0.5);

    // 7. CT SPAWN & CT MID COVER (indestructible metal + [Destructibles #14, #15])
    addBox(-4.0, 0, -35.0, -1.0, 1.7, -32.0, 'metal_crate', { surface: 'metal', tileScale: 2.5 });
    addBox(5.5, 0, -36.5, 8.2, 1.5, -33.8, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.4,
      destructible: { id: 'ct_spawn_crate', maxHp: 140 }
    });
    addBox(-9.5, 0, -24.5, -6.8, 1.6, -21.8, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.4,
      destructible: { id: 'ct_mid_crate', maxHp: 140 }
    });

    // 8. B TUNNELS
    addBox(-44, 0, 20, -38, 6.2, 22, 'dust_wall');
    addBox(-28, 0, 20, -22, 6.2, 22, 'dust_wall');
    addBox(-38, 3.8, 20, -28, 6.2, 22, 'dust_wall_b', { noRadar: true });
    addBox(-24, 0, 8, -22, 6.2, 20, 'dust_tunnel');
    addBox(-24, 0, -10, -22, 6.2, -2, 'dust_tunnel');
    addBox(-44, 0, -12, -37.5, 6.2, -10, 'dust_tunnel');
    addBox(-30.5, 0, -12, -22, 6.2, -10, 'dust_tunnel');
    addBox(-37.5, 3.8, -12, -30.5, 6.2, -10, 'dust_wall_b', { noRadar: true });
    // Strictly disjoint ceiling slabs tucked inside tunnel walls (ZERO Z-Fighting!)
    addBox(-43.95, 4.6, -9.95, -24.05, 5.4, 19.95, 'dust_tunnel', { noRadar: true, noShadow: true, noAO: true });
    addBox(-24.0, 4.6, -1.95, -12.05, 5.4, 8.95, 'dust_tunnel', { noRadar: true, noShadow: true, noAO: true });
    // Tunnel interior pillar + [Destructible #16] cover box
    addBox(-35.5, 0, 4.0, -33.0, 4.6, 6.5, 'dust_tunnel');
    addBox(-28.0, 0, 12.0, -25.5, 1.5, 14.5, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.4,
      destructible: { id: 'b_tunnel_crate', maxHp: 140 }
    });

    // Warm tunnel overhead & sunlit bounce GI point lights (4 PointLights total -> lean fast PBR shader!)
    const tunLight1 = new THREE.PointLight(0xffdca0, 2.55, 29, 1.38);
    tunLight1.position.set(-33, 3.85, 11.5);
    ctx.group.add(tunLight1);
    addTunnelLamp(-33, 4.55, 8);

    const tunLight2 = new THREE.PointLight(0xffdfa8, 2.35, 25, 1.38);
    tunLight2.position.set(-15.5, 3.85, 3.5);
    ctx.group.add(tunLight2);
    addTunnelLamp(-17, 4.55, 3.5);

    const tunLight3 = new THREE.PointLight(0xffdaa0, 2.00, 23, 1.4);
    tunLight3.position.set(-33, 4.0, -5);
    ctx.group.add(tunLight3);
    addTunnelLamp(-33, 4.55, -5);

    const longDoorsBounce = new THREE.PointLight(0xffe2b2, 1.50, 20, 1.55);
    longDoorsBounce.position.set(30.0, 2.6, 19.6);
    ctx.group.add(longDoorsBounce);

    addSiteFloorBorder(21.5, 37.5, -36.5, -21.5, 1.8);
    addSiteFloorBorder(-37.2, -23.5, -36.5, -18.5, 0.0);

    // Wall separating B Site (x < -20) from CT Mid (x > -18): B DOORS & B WINDOW!
    addBox(-20, 0, -40, -18, 6.2, -33, 'dust_wall');
    addBox(-20, 0, -33, -18, 1.05, -28, 'dust_wall_b');
    addBox(-20, 3.4, -33, -18, 6.2, -28, 'dust_wall_b', { noRadar: true });
    addBox(-20, 0, -28, -18, 6.2, -25, 'dust_wall');
    // [Destructibles #17, #18] B Double Doors
    addBox(-20, 3.6, -25, -18, 6.2, -17, 'dust_wall_b', { noRadar: true });
    const bDoorL = addBox(-19.3, 0, -25.0, -18.7, 3.6, -22.6, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.4,
      destructible: { id: 'b_door_l', maxHp: 160, isDoor: true }
    });
    const bDoorR = addBox(-19.3, 0, -19.4, -18.7, 3.6, -17.0, 'wood_door', {
      penetrable: true, surface: 'wood', tileScale: 3.4,
      destructible: { id: 'b_door_r', maxHp: 160, isDoor: true }
    });
    skinDoubleDoor(bDoorL, -19.3, 0, -25.0, -18.7, 3.6, -22.6);
    skinDoubleDoor(bDoorR, -19.3, 0, -19.4, -18.7, 3.6, -17.0);
    addBox(-20, 0, -17, -18, 6.2, -10, 'dust_wall');
    addBox(-22, 0, -12, -20, 6.2, -10, 'dust_wall');

    // B SITE PLATFORM + CLASSIC CRATES ([Destructibles #19, #20, #21] + cascade b_stack_bottom -> b_stack_top!)
    addBox(-44, 0, -40, -38, 1.35, -27, 'dust_tile', { isFloor: true, noRadar: true, surface: 'stone' });
    addRamp(-38.0, -33.0, -35.0, -28.0, 1.35, 0, 'x', 'dust_tile', 4);
    addBox(-32.5, 0, -29.0, -29.5, 2.1, -26.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.6,
      destructible: { id: 'b_stack_bottom', maxHp: 140, cascadeChildren: ['b_stack_top'] }
    });
    addBox(-32.0, 2.1, -28.6, -30.0, 3.5, -26.6, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.0,
      destructible: { id: 'b_stack_top', maxHp: 140 }
    });
    addBox(-27.5, 0, -35.5, -24.5, 1.7, -32.5, 'metal_crate', { surface: 'metal', tileScale: 2.5 });
    addBox(-36.0, 0, -20.0, -33.2, 1.6, -17.2, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5,
      destructible: { id: 'b_tunnel_exit_crate', maxHp: 140 }
    });
    addSiteDecal(-31.0, 3.6, -39.97, 3.2, 3.2, 'B', 0);

    // Outside T-to-B & T-to-Long cover boxes ([Destructibles #22, #23])
    addBox(-31.0, 0, 30.0, -28.0, 1.7, 33.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5,
      destructible: { id: 't_out_b_crate', maxHp: 140 }
    });
    addBox(27.0, 0, 29.0, 30.0, 1.7, 32.0, 'wood_crate', {
      penetrable: true, surface: 'wood', tileScale: 2.5,
      destructible: { id: 't_out_long_crate', maxHp: 140 }
    });

    // Build props AFTER destructible crates exist (so ammo boxes on mid_xbox & a_short_crate attach to extraVisuals!)
    const localMats = ctx.addDust2Props();
    // Flush ALL static geometry buckets into ~15 merged draw calls!
    ctx.flushStaticBatches(localMats);

    // Spawn Points (5 per side + extras)
    const spawns = {
      T: [
        { x: 0, y: 1.65, z: 39, yaw: 0 },
        { x: -4.5, y: 1.65, z: 38.5, yaw: 0 },
        { x: 4.5, y: 1.65, z: 38.5, yaw: 0 },
        { x: -8.5, y: 1.65, z: 36.5, yaw: 0.2 },
        { x: 9.0, y: 1.65, z: 36.5, yaw: -0.2 },
        { x: -2.0, y: 1.65, z: 41.5, yaw: 0 },
        { x: 2.5, y: 1.65, z: 41.5, yaw: 0 }
      ],
      CT: [
        { x: 2.0, y: 0.05, z: -35, yaw: Math.PI },
        { x: -2.0, y: 0.05, z: -37, yaw: Math.PI },
        { x: 6.0, y: 0.05, z: -31, yaw: Math.PI },
        { x: -6.5, y: 0.05, z: -34, yaw: Math.PI },
        { x: 10.0, y: 0.05, z: -35, yaw: Math.PI },
        { x: 0.0, y: 0.05, z: -31, yaw: Math.PI },
        { x: -4.5, y: 0.05, z: -38, yaw: Math.PI }
      ]
    };

    const buyZones = {
      T:  { minX: -16, maxX: 18, minZ: 30, maxZ: 44 },
      CT: { minX: -12, maxX: 16, minZ: -40, maxZ: -26 }
    };

    const bombSites = [
      { id: 'A', label: 'A 包点', minX: 20, maxX: 39, minZ: -38, maxZ: -20, center: { x: 29, y: 1.85, z: -31 } },
      { id: 'B', label: 'B 包点', minX: -41, maxX: -22, minZ: -38, maxZ: -17, center: { x: -31, y: 0.05, z: -31 } }
    ];

    // Clean Obstacle-Free Tactical Waypoint Graph (100% preserved!)
    const waypoints = [
      /* 0  */ { id: 0,  name: 't_spawn',     x: 0,    y: 1.6, z: 37,  neighbors: [1, 2, 3] },
      /* 1  */ { id: 1,  name: 'suicide',     x: 0,    y: 0.2, z: 24,  neighbors: [0, 4, 5] },
      /* 2  */ { id: 2,  name: 't_out_b',     x: -24,  y: 0,   z: 36,  neighbors: [0, 14] },
      /* 3  */ { id: 3,  name: 't_out_long',  x: 24,   y: 0,   z: 35,  neighbors: [0, 28] },
      /* 4  */ { id: 4,  name: 'mid_south',   x: -2,   y: 0,   z: 14,  neighbors: [1, 5, 6] },
      /* 5  */ { id: 5,  name: 'mid_center',  x: 1,    y: 0,   z: 2,   neighbors: [1, 4, 6, 7, 16] },
      /* 6  */ { id: 6,  name: 'mid_north',   x: 0,    y: 0,   z: -6,  neighbors: [4, 5, 8] },
      /* 7  */ { id: 7,  name: 'cat_stairs',  x: 13,   y: 0.9, z: 1.5, neighbors: [5, 29] },
      /* 8  */ { id: 8,  name: 'mid_doors',   x: 0,    y: 0,   z: -14, neighbors: [6, 9, 10] },
      /* 9  */ { id: 9,  name: 'ct_mid',      x: -4,   y: 0,   z: -19, neighbors: [8, 10, 11, 12] },
      /* 10 */ { id: 10, name: 'ct_spawn',    x: 4,    y: 0,   z: -31, neighbors: [8, 9, 12, 13, 30] },
      /* 11 */ { id: 11, name: 'ct_b_out',    x: -14,  y: 0,   z: -20, neighbors: [9, 18, 30] },
      /* 12 */ { id: 12, name: 'ct_a_foot',   x: 10,   y: 0,   z: -28, neighbors: [9, 10, 13] },
      /* 13 */ { id: 13, name: 'ct_a_ramp',   x: 16,   y: 1.2, z: -28, neighbors: [10, 12, 24] },
      /* 14 */ { id: 14, name: 'out_b_ent',   x: -33,  y: 0,   z: 27,  neighbors: [2, 15] },
      /* 15 */ { id: 15, name: 'upper_b_s',   x: -31,  y: 0,   z: 14,  neighbors: [14, 31] },
      /* 16 */ { id: 16, name: 'lower_b',     x: -17,  y: 0,   z: 3,   neighbors: [5, 31] },
      /* 17 */ { id: 17, name: 'upper_b_n',   x: -34,  y: 0,   z: -6,  neighbors: [31, 26] },
      /* 18 */ { id: 18, name: 'b_doors',     x: -21,  y: 0,   z: -21, neighbors: [11, 26, 27] },
      /* 19 */ { id: 19, name: 'long_doors',  x: 30,   y: 0,   z: 20,  neighbors: [28, 20] },
      /* 20 */ { id: 20, name: 'long_a_mid',  x: 33,   y: 0,   z: 6,   neighbors: [19, 21] },
      /* 21 */ { id: 21, name: 'long_a_n',    x: 34,   y: 0,   z: -9,  neighbors: [20, 23] },
      /* 22 */ { id: 22, name: 'catwalk',     x: 19,   y: 1.8, z: -14, neighbors: [29, 24] },
      /* 23 */ { id: 23, name: 'a_ramp',      x: 33,   y: 1.2, z: -17, neighbors: [21, 24, 25] },
      /* 24 */ { id: 24, name: 'site_a_w',    x: 23,   y: 1.8, z: -24, neighbors: [13, 22, 23, 25], site: 'A' },
      /* 25 */ { id: 25, name: 'site_a_e',    x: 33,   y: 1.8, z: -32, neighbors: [23, 24], site: 'A' },
      /* 26 */ { id: 26, name: 'site_b_s',    x: -34,  y: 0,   z: -22, neighbors: [17, 18, 32], site: 'B' },
      /* 27 */ { id: 27, name: 'site_b_n',    x: -31,  y: 0,   z: -33, neighbors: [18, 32], site: 'B' },
      /* 28 */ { id: 28, name: 'long_appr',   x: 33,   y: 0,   z: 28,  neighbors: [3, 19] },
      /* 29 */ { id: 29, name: 'cat_top',     x: 18.5, y: 1.8, z: 1.5, neighbors: [7, 22] },
      /* 30 */ { id: 30, name: 'ct_b_lane',   x: -11,  y: 0,   z: -28, neighbors: [10, 11] },
      /* 31 */ { id: 31, name: 'upper_b_mid', x: -28,  y: 0,   z: 3,   neighbors: [15, 16, 17] },
      /* 32 */ { id: 32, name: 'site_b_w',    x: -35,  y: 0,   z: -29, neighbors: [26, 27], site: 'B' }
    ];

    return {
      ...meta,
      group: ctx.group,
      colliders: ctx.colliders,
      shootMeshes: ctx.shootMeshes,
      radarWalls: ctx.radarWalls,
      destructibles: ctx.destructibles,
      spawns,
      buyZones,
      bombSites,
      waypoints,
      floorWeapons: []
    };
  }

  // =========================================================================
  // MAP 2: fy_iceworld (经典雪地 — BattleBit Low-Poly Crystalline Glacier!)
  // =========================================================================
  _buildIceworld() {
    const meta = {
      name: 'fy_iceworld',
      displayName: 'fy_iceworld (雪地刚枪)',
      mode: GAME_MODES.ELIMINATION,
      defaultSurface: 'snow',
      skyColor: 0xd4ecfa,
      fogColor: 0xdef2fc,
      fogNear: 44,
      fogFar: 112,
      sunColor: 0xf8fcff,
      sunIntensity: 1.25,
      ambientColor: 0xaacae4,
      ambientIntensity: 0.95,
      bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 }
    };
    const ctx = this._createContext(meta);
    const { addBox } = ctx;

    // 1. Crisp Snow/Ice Arena Floor
    addBox(-24, -1.0, -24, 24, 0, 24, 'ice_floor', { isFloor: true, tileScale: 3.0, surface: 'snow' });

    // 2. Outer Frosted Perimeter Walls
    addBox(-24, 0, -24, 24, 7.5, -22.5, 'ice_wall', { surface: 'snow' });
    addBox(-24, 0, 22.5, 24, 7.5, 24, 'ice_wall', { surface: 'snow' });
    addBox(-24, 0, -22.5, -22.5, 7.5, 22.5, 'ice_wall', { surface: 'snow' });
    addBox(22.5, 0, -22.5, 24, 7.5, 22.5, 'ice_wall', { surface: 'snow' });

    // Trim caps along ALL 4 outer walls
    addBox(-24, 7.5, -24, 24, 8.2, -22.2, 'ice_trim', { noCollide: true, noRadar: true, noAO: true });
    addBox(-24, 7.5, 22.2, 24, 8.2, 24, 'ice_trim', { noCollide: true, noRadar: true, noAO: true });
    addBox(-24, 7.5, -22.2, -22.2, 8.2, 22.2, 'ice_trim', { noCollide: true, noRadar: true, noAO: true });
    addBox(22.2, 7.5, -22.2, 24, 8.2, 22.2, 'ice_trim', { noCollide: true, noRadar: true, noAO: true });

    // 3. ICONIC 4 THICK SYMMETRICAL ICE PILLARS
    const pillars = [
      [-14.5, -13.0, -5.5, -4.5], // NW pillar
      [  5.5, -13.0, 14.5, -4.5], // NE pillar
      [-14.5,   4.5, -5.5, 13.0], // SW pillar
      [  5.5,   4.5, 14.5, 13.0]  // SE pillar
    ];
    for (const [x1, z1, x2, z2] of pillars) {
      addBox(x1, 0, z1, x2, 5.2, z2, 'ice_block', {
        surface: 'snow', tileScale: 2.6, radarColor: 'rgba(110,195,238,0.68)'
      });
      addBox(x1 - 0.15, 5.2, z1 - 0.15, x2 + 0.15, 5.65, z2 + 0.15, 'ice_floor', {
        noCollide: true, noRadar: true
      });
    }

    // 4. Center tactical low-cover ice block + side cover booths
    addBox(-2.2, 0, -1.6, 2.2, 1.45, 1.6, 'ice_block', {
      surface: 'snow', tileScale: 2.0, radarColor: 'rgba(110,195,238,0.68)'
    });
    addBox(-22.5, 0, -2.5, -19.0, 2.4, 2.5, 'ice_trim', { surface: 'metal' });
    addBox(19.0, 0, -2.5, 22.5, 2.4, 2.5, 'ice_trim', { surface: 'metal' });

    // Non-colliding icicle fringes, crystal rims, cyan glows & snow drifts (ALL merged!)
    const localMats = ctx.addIceworldProps();
    ctx.flushStaticBatches(localMats);

    const spawns = {
      T: [
        { x: -10, y: 0.05, z: 18.5, yaw: 0 },
        { x: -4.5, y: 0.05, z: 18.5, yaw: 0 },
        { x: 0, y: 0.05, z: 19.5, yaw: 0 },
        { x: 4.5, y: 0.05, z: 18.5, yaw: 0 },
        { x: 10, y: 0.05, z: 18.5, yaw: 0 },
        { x: -7, y: 0.05, z: 20.5, yaw: 0 },
        { x: 7, y: 0.05, z: 20.5, yaw: 0 }
      ],
      CT: [
        { x: -10, y: 0.05, z: -18.5, yaw: Math.PI },
        { x: -4.5, y: 0.05, z: -18.5, yaw: Math.PI },
        { x: 0, y: 0.05, z: -19.5, yaw: Math.PI },
        { x: 4.5, y: 0.05, z: -18.5, yaw: Math.PI },
        { x: 10, y: 0.05, z: -18.5, yaw: Math.PI },
        { x: -7, y: 0.05, z: -20.5, yaw: Math.PI },
        { x: 7, y: 0.05, z: -20.5, yaw: Math.PI }
      ]
    };

    const buyZones = {
      T:  { minX: -22, maxX: 22, minZ: 12, maxZ: 22 },
      CT: { minX: -22, maxX: 22, minZ: -22, maxZ: -12 }
    };

    const floorWeapons = [
      { weaponId: 'ak47',   x: -11, y: 0.12, z: 15.6 },
      { weaponId: 'ak47',   x: -7,  y: 0.12, z: 15.6 },
      { weaponId: 'mp5',    x: -3,  y: 0.12, z: 15.6 },
      { weaponId: 'awp',    x: 0,   y: 0.12, z: 15.6 },
      { weaponId: 'm4a1',   x: 3,   y: 0.12, z: 15.6 },
      { weaponId: 'm3',     x: 7,   y: 0.12, z: 15.6 },
      { weaponId: 'deagle', x: 11,  y: 0.12, z: 15.6 },
      { weaponId: 'm4a1',   x: -11, y: 0.12, z: -15.6 },
      { weaponId: 'm4a1',   x: -7,  y: 0.12, z: -15.6 },
      { weaponId: 'mp5',    x: -3,  y: 0.12, z: -15.6 },
      { weaponId: 'awp',    x: 0,   y: 0.12, z: -15.6 },
      { weaponId: 'ak47',   x: 3,   y: 0.12, z: -15.6 },
      { weaponId: 'm3',     x: 7,   y: 0.12, z: -15.6 },
      { weaponId: 'deagle', x: 11,  y: 0.12, z: -15.6 }
    ];

    const waypoints = [
      /* 0  */ { id: 0,  name: 't_w',   x: -18, y: 0, z: 17,  neighbors: [1, 3] },
      /* 1  */ { id: 1,  name: 't_c',   x: 0,   y: 0, z: 16,  neighbors: [0, 2, 4] },
      /* 2  */ { id: 2,  name: 't_e',   x: 18,  y: 0, z: 17,  neighbors: [1, 5] },
      /* 3  */ { id: 3,  name: 'mid_w', x: -18, y: 0, z: 8,   neighbors: [0, 6] },
      /* 4  */ { id: 4,  name: 'mid_s', x: 0,   y: 0, z: 7,   neighbors: [1, 7, 8] },
      /* 5  */ { id: 5,  name: 'mid_e', x: 18,  y: 0, z: 8,   neighbors: [2, 9] },
      /* 6  */ { id: 6,  name: 'c_w',   x: -17, y: 0, z: 0,   neighbors: [3, 7, 10] },
      /* 7  */ { id: 7,  name: 'c_wl',  x: -4,  y: 0, z: 0,   neighbors: [4, 6, 11] },
      /* 8  */ { id: 8,  name: 'c_er',  x: 4,   y: 0, z: 0,   neighbors: [4, 9, 11] },
      /* 9  */ { id: 9,  name: 'c_e',   x: 17,  y: 0, z: 0,   neighbors: [5, 8, 12] },
      /* 10 */ { id: 10, name: 'nw',    x: -18, y: 0, z: -8,  neighbors: [6, 13] },
      /* 11 */ { id: 11, name: 'mid_n', x: 0,   y: 0, z: -7,  neighbors: [7, 8, 14] },
      /* 12 */ { id: 12, name: 'ne',    x: 18,  y: 0, z: -8,  neighbors: [9, 15] },
      /* 13 */ { id: 13, name: 'ct_w',  x: -18, y: 0, z: -17, neighbors: [10, 14] },
      /* 14 */ { id: 14, name: 'ct_c',  x: 0,   y: 0, z: -16, neighbors: [11, 13, 15] },
      /* 15 */ { id: 15, name: 'ct_e',  x: 18,  y: 0, z: -17, neighbors: [12, 14] }
    ];

    return {
      ...meta,
      group: ctx.group,
      colliders: ctx.colliders,
      shootMeshes: ctx.shootMeshes,
      radarWalls: ctx.radarWalls,
      destructibles: [],
      spawns,
      buyZones,
      bombSites: [],
      waypoints,
      floorWeapons
    };
  }
}

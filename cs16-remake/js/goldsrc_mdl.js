// GoldSrc Half-Life / CS 1.6 MDL (Version 10, "IDST") Binary Parser for Three.js
// Parses studiohdr_t, mstudiobone_t bind-pose hierarchy, mstudiotexture_t (8-bit palette),
// mstudiobodyparts_t / mstudiomodel_t / mstudiomesh_t triangle strips & fans into Three.js Meshes.
import * as THREE from '../vendor/three.module.min.js';

const UNIT_SCALE = 0.0256; // GoldSrc units -> meters (matches PLAYER_PHYSICS)

function readCString(view, offset, maxLen) {
  let s = '';
  for (let i = 0; i < maxLen; i++) {
    const ch = view.getUint8(offset + i);
    if (ch === 0) break;
    s += String.fromCharCode(ch);
  }
  return s;
}

// Build 4x4 bind-pose transform for a GoldSrc bone (GoldSrc Euler: roll X, pitch Y, yaw Z)
function boneLocalMatrix(tx, ty, tz, rx, ry, rz) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'ZYX'));
  m.compose(new THREE.Vector3(tx, ty, tz), q, new THREE.Vector3(1, 1, 1));
  return m;
}

// Convert GoldSrc (X=forward, Y=left, Z=up) -> Three.js (X=right, Y=up, Z=-forward)
function goldsrcToThreeVec(v, out) {
  out.set(-v.y * UNIT_SCALE, v.z * UNIT_SCALE, -v.x * UNIT_SCALE);
  return out;
}

export function parseGoldSrcMDL(arrayBuffer, opts = {}) {
  const view = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 244) throw new Error('MDL buffer too small');

  const magic = readCString(view, 0, 4);
  const version = view.getInt32(4, true);
  if (magic !== 'IDST' || version !== 10) {
    throw new Error(`Unsupported MDL format: ${magic} v${version}`);
  }

  // studiohdr_t offsets (official Half-Life SDK studio.h)
  const numBones        = view.getInt32(140, true);
  const boneIndex       = view.getInt32(144, true);
  const numTextures     = view.getInt32(180, true);
  const textureIndex    = view.getInt32(184, true);
  const numSkinRef      = view.getInt32(192, true);
  const skinIndex       = view.getInt32(200, true);
  const numBodyparts    = view.getInt32(204, true);
  const bodypartIndex   = view.getInt32(208, true);

  // 1. Parse Bones & compute global bind-pose matrices (mstudiobone_t = 112 bytes each)
  const bones = [];
  const globalMats = [];
  for (let i = 0; i < numBones; i++) {
    const off = boneIndex + i * 112;
    const parent = view.getInt32(off + 32, true);
    const tx = view.getFloat32(off + 64, true);
    const ty = view.getFloat32(off + 68, true);
    const tz = view.getFloat32(off + 72, true);
    const rx = view.getFloat32(off + 76, true);
    const ry = view.getFloat32(off + 80, true);
    const rz = view.getFloat32(off + 84, true);
    const local = boneLocalMatrix(tx, ty, tz, rx, ry, rz);
    const global = new THREE.Matrix4();
    if (parent >= 0 && parent < i) {
      global.multiplyMatrices(globalMats[parent], local);
    } else {
      global.copy(local);
    }
    bones.push({ parent, local });
    globalMats.push(global);
  }

  // 2. Parse Embedded 8-bit Palettized Textures (mstudiotexture_t = 80 bytes each)
  const materials = [];
  for (let i = 0; i < numTextures; i++) {
    const off = textureIndex + i * 80;
    const flags = view.getInt32(off + 64, true);
    const w = view.getInt32(off + 68, true);
    const h = view.getInt32(off + 72, true);
    const dataOffset = view.getInt32(off + 76, true);

    if (w <= 0 || h <= 0 || dataOffset + w * h + 768 > arrayBuffer.byteLength) {
      materials.push(new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7 }));
      continue;
    }

    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const palOffset = dataOffset + w * h;
    const masked = (flags & 0x0040) !== 0; // STUDIO_NF_MASKED
    const chrome = (flags & 0x0002) !== 0; // STUDIO_NF_CHROME

    for (let p = 0; p < w * h; p++) {
      const idx = view.getUint8(dataOffset + p);
      const r = view.getUint8(palOffset + idx * 3);
      const g = view.getUint8(palOffset + idx * 3 + 1);
      const b = view.getUint8(palOffset + idx * 3 + 2);
      const a = (masked && idx === 255) ? 0 : 255;
      img.data[p * 4]     = r;
      img.data[p * 4 + 1] = g;
      img.data[p * 4 + 2] = b;
      img.data[p * 4 + 3] = a;
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

    materials.push(new THREE.MeshStandardMaterial({
      map: tex,
      roughness: chrome ? 0.25 : 0.72,
      metalness: chrome ? 0.85 : 0.12,
      alphaTest: masked ? 0.5 : 0,
      transparent: masked,
      side: THREE.DoubleSide
    }));
  }

  // Skin reference lookup table
  const skinTable = [];
  for (let i = 0; i < numSkinRef; i++) {
    skinTable.push(view.getInt16(skinIndex + i * 2, true));
  }

  // 3. Parse Bodyparts -> first Submodel -> Meshes (triangle strips & fans)
  const root = new THREE.Group();
  const tmpV = new THREE.Vector3();
  const outV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  for (let bp = 0; bp < numBodyparts; bp++) {
    const bpOff = bodypartIndex + bp * 76; // mstudiobodyparts_t = 76 bytes
    const numModels = view.getInt32(bpOff + 64, true);
    const modelIndex = view.getInt32(bpOff + 72, true);
    if (numModels <= 0) continue;

    // Load default submodel 0 (mstudiomodel_t = 112 bytes)
    const mOff = modelIndex;
    const numMeshes     = view.getInt32(mOff + 72, true);
    const meshIndex     = view.getInt32(mOff + 76, true);
    const numVerts      = view.getInt32(mOff + 80, true);
    const vertInfoIndex = view.getInt32(mOff + 84, true);
    const vertIndex     = view.getInt32(mOff + 88, true);
    const numNorms      = view.getInt32(mOff + 92, true);
    const normInfoIndex = view.getInt32(mOff + 96, true);
    const normIndex     = view.getInt32(mOff + 100, true);

    // Pre-transform vertices into Three.js bind-pose world space
    const transformedVerts = new Float32Array(numVerts * 3);
    for (let v = 0; v < numVerts; v++) {
      const bIdx = view.getUint8(vertInfoIndex + v);
      tmpV.set(
        view.getFloat32(vertIndex + v * 12, true),
        view.getFloat32(vertIndex + v * 12 + 4, true),
        view.getFloat32(vertIndex + v * 12 + 8, true)
      );
      if (bIdx < globalMats.length) tmpV.applyMatrix4(globalMats[bIdx]);
      goldsrcToThreeVec(tmpV, outV);
      transformedVerts[v * 3]     = outV.x;
      transformedVerts[v * 3 + 1] = outV.y;
      transformedVerts[v * 3 + 2] = outV.z;
    }

    const transformedNorms = new Float32Array(numNorms * 3);
    for (let n = 0; n < numNorms; n++) {
      const bIdx = view.getUint8(normInfoIndex + n);
      tmpN.set(
        view.getFloat32(normIndex + n * 12, true),
        view.getFloat32(normIndex + n * 12 + 4, true),
        view.getFloat32(normIndex + n * 12 + 8, true)
      );
      if (bIdx < globalMats.length) tmpN.transformDirection(globalMats[bIdx]);
      transformedNorms[n * 3]     = -tmpN.y;
      transformedNorms[n * 3 + 1] = tmpN.z;
      transformedNorms[n * 3 + 2] = -tmpN.x;
    }

    for (let mi = 0; mi < numMeshes; mi++) {
      const msOff = meshIndex + mi * 20; // mstudiomesh_t = 20 bytes
      const triIndex = view.getInt32(msOff + 4, true);
      const skinRef  = view.getInt32(msOff + 8, true);

      const texIdx = skinRef < skinTable.length ? skinTable[skinRef] : 0;
      const mat = materials[texIdx] || materials[0] || new THREE.MeshStandardMaterial({ color: 0x999999 });
      const texW = (mat.map && mat.map.image) ? mat.map.image.width : 256;
      const texH = (mat.map && mat.map.image) ? mat.map.image.height : 256;

      const positions = [];
      const normals = [];
      const uvs = [];

      const pushVert = (vIdx, nIdx, s, t) => {
        positions.push(transformedVerts[vIdx * 3], transformedVerts[vIdx * 3 + 1], transformedVerts[vIdx * 3 + 2]);
        if (nIdx < numNorms) {
          normals.push(transformedNorms[nIdx * 3], transformedNorms[nIdx * 3 + 1], transformedNorms[nIdx * 3 + 2]);
        } else {
          normals.push(0, 1, 0);
        }
        uvs.push(s / texW, t / texH);
      };

      let cursor = triIndex;
      while (cursor + 2 <= arrayBuffer.byteLength) {
        let count = view.getInt16(cursor, true);
        cursor += 2;
        if (count === 0) break;

        const isFan = count < 0;
        const absCount = Math.abs(count);
        const strip = [];
        for (let k = 0; k < absCount; k++) {
          const vIdx = view.getInt16(cursor, true);
          const nIdx = view.getInt16(cursor + 2, true);
          const s    = view.getInt16(cursor + 4, true);
          const t    = view.getInt16(cursor + 6, true);
          cursor += 8;
          strip.push([vIdx, nIdx, s, t]);
        }

        for (let k = 0; k < absCount - 2; k++) {
          if (isFan) {
            pushVert(...strip[0]);
            pushVert(...strip[k + 1]);
            pushVert(...strip[k + 2]);
          } else if (k % 2 === 0) {
            pushVert(...strip[k]);
            pushVert(...strip[k + 1]);
            pushVert(...strip[k + 2]);
          } else {
            pushVert(...strip[k + 1]);
            pushVert(...strip[k]);
            pushVert(...strip[k + 2]);
          }
        }
      }

      if (positions.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = !opts.isViewModel;
        mesh.receiveShadow = !opts.isViewModel;
        root.add(mesh);
      }
    }
  }

  // Optional auto-centering / ground-snapping for player models
  if (opts.groundAlign) {
    const box = new THREE.Box3().setFromObject(root);
    if (isFinite(box.min.y)) {
      root.position.y -= box.min.y;
    }
  }
  return root;
}

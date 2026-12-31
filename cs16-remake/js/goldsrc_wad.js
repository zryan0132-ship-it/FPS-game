// GoldSrc WAD3 Binary Texture Archive Parser + Local CS 1.6 cstrike Pack Loader
import { parseGoldSrcMDL } from './goldsrc_mdl.js';

function readStr(view, off, len) {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = view.getUint8(off + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/**
 * Parse a Half-Life / CS 1.6 WAD3 file into a Map<lowercaseName, HTMLCanvasElement>
 */
export function parseGoldSrcWAD3(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const result = new Map();
  if (arrayBuffer.byteLength < 12) return result;
  if (readStr(view, 0, 4) !== 'WAD3') return result;

  const numLumps = view.getInt32(4, true);
  const dirOffset = view.getInt32(8, true);

  for (let i = 0; i < numLumps; i++) {
    const eOff = dirOffset + i * 32;
    if (eOff + 32 > arrayBuffer.byteLength) break;
    const filePos = view.getInt32(eOff, true);
    const type = view.getUint8(eOff + 12);
    const name = readStr(view, eOff + 16, 16).toLowerCase();

    // Type 0x43 (67) = standard miptex_t world texture
    if (type !== 0x43) continue;
    if (filePos + 40 > arrayBuffer.byteLength) continue;

    const w = view.getUint32(filePos + 16, true);
    const h = view.getUint32(filePos + 20, true);
    const mip0 = view.getUint32(filePos + 24, true);
    const mip3 = view.getUint32(filePos + 36, true);
    if (w === 0 || h === 0 || w > 1024 || h > 1024) continue;

    const palStart = filePos + mip3 + ((w >> 3) * (h >> 3)) + 2;
    if (palStart + 768 > arrayBuffer.byteLength) continue;

    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    const pxStart = filePos + mip0;

    for (let p = 0; p < w * h; p++) {
      const idx = view.getUint8(pxStart + p);
      img.data[p * 4]     = view.getUint8(palStart + idx * 3);
      img.data[p * 4 + 1] = view.getUint8(palStart + idx * 3 + 1);
      img.data[p * 4 + 2] = view.getUint8(palStart + idx * 3 + 2);
      img.data[p * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    result.set(name, c);
  }
  return result;
}

// Filename mappings from official CS 1.6 cstrike/ paths to our game engine IDs
const WEAPON_MDL_MAP = {
  'v_ak47.mdl': 'ak47',
  'v_m4a1.mdl': 'm4a1',
  'v_awp.mdl': 'awp',
  'v_scout.mdl': 'scout',
  'v_deagle.mdl': 'deagle',
  'v_usp.mdl': 'usp',
  'v_glock18.mdl': 'glock18',
  'v_mp5.mdl': 'mp5',
  'v_p90.mdl': 'p90',
  'v_m3.mdl': 'm3',
  'v_galil.mdl': 'galil',
  'v_famas.mdl': 'famas',
  'v_knife.mdl': 'knife',
  'v_hegrenade.mdl': 'hegrenade',
  'v_flashbang.mdl': 'flashbang',
  'v_smokegrenade.mdl': 'smokegrenade',
  'v_c4.mdl': 'c4'
};

const PLAYER_MDL_MAP = {
  'urban.mdl': 'CT_0',
  'gsg9.mdl':  'CT_1',
  'sas.mdl':   'CT_2',
  'gign.mdl':  'CT_3',
  'terror.mdl':'T_0',
  'leet.mdl':  'T_1',
  'arctic.mdl':'T_2',
  'guerilla.mdl':'T_3'
};

const SOUND_WAV_MAP = {
  'ak47-1.wav': 'ak47',
  'm4a1_unsil-1.wav': 'm4a1',
  'm4a1-1.wav': 'm4a1_sil',
  'awp1.wav': 'awp',
  'scout_fire-1.wav': 'scout',
  'deagle-1.wav': 'deagle',
  'usp_unsil-1.wav': 'usp',
  'usp1.wav': 'usp_sil',
  'glock18-2.wav': 'glock',
  'mp5-1.wav': 'mp5',
  'm3-1.wav': 'shotgun',
  'bhit_helmet-1.wav': 'bhit_helmet',
  'headshot1.wav': 'headshot'
};

const WAD_TEXTURE_HINTS = [
  { target: 'dust_sand',   keys: ['sand', 'ground', 'dust_sand', 'dirt'] },
  { target: 'dust_wall',   keys: ['sandwall', 'wall01', 'plaster', 'dust_wall'] },
  { target: 'dust_wall_b', keys: ['brick', 'stonewall', 'trim'] },
  { target: 'wood_crate',  keys: ['crate', 'crat', 'box'] },
  { target: 'wood_door',   keys: ['door', 'wooddoor'] },
  { target: 'ice_block',   keys: ['ice', 'frost'] },
  { target: 'ice_floor',   keys: ['snow'] }
];

export class GoldSrcPackLoader {
  constructor(game) {
    this.game = game;
    this.playerMdlBuffers = {}; // 'CT_0' -> ArrayBuffer (re-parsed per bot instance cleanly)
    this.stats = { weaponMdls: 0, playerMdls: 0, wavs: 0, wadTextures: 0 };
  }

  /**
   * Import an entire local CS 1.6 cstrike/ directory from a FileList (webkitdirectory)
   */
  async importFileList(fileList) {
    this.stats = { weaponMdls: 0, playerMdls: 0, wavs: 0, wadTextures: 0 };
    const files = Array.from(fileList || []);

    for (const file of files) {
      const name = file.name.toLowerCase();
      try {
        if (WEAPON_MDL_MAP[name]) {
          const buf = await file.arrayBuffer();
          const wid = WEAPON_MDL_MAP[name];
          const grp = parseGoldSrcMDL(buf, { isViewModel: true });
          this.game.viewModel.setNativeMdlOverride(wid, grp);
          this.stats.weaponMdls++;
        } else if (PLAYER_MDL_MAP[name]) {
          const buf = await file.arrayBuffer();
          this.playerMdlBuffers[PLAYER_MDL_MAP[name]] = buf;
          this.stats.playerMdls++;
        } else if (SOUND_WAV_MAP[name]) {
          const buf = await file.arrayBuffer();
          const ok = await this.game.sound.loadWavOverride(SOUND_WAV_MAP[name], buf);
          if (ok) this.stats.wavs++;
        } else if (name.endsWith('.wad')) {
          const buf = await file.arrayBuffer();
          const texMap = parseGoldSrcWAD3(buf);
          for (const hint of WAD_TEXTURE_HINTS) {
            for (const [tName, canvas] of texMap.entries()) {
              if (hint.keys.some(k => tName.includes(k))) {
                this.game.textures.overrideTextureFromCanvas(hint.target, canvas);
                this.stats.wadTextures++;
                break;
              }
            }
          }
        }
      } catch (err) {
        this.game.ui.logConsole(`跳过无效资源 ${file.name}: ${err.message}`);
      }
    }

    // Reload current map if WAD3 textures were updated
    if (this.stats.wadTextures > 0 && this.game.currentMap) {
      this.game.loadMap(this.game.currentMap.name);
    }

    const msg = `原版资源载入完成: 武器 MDL ${this.stats.weaponMdls} 个 | 人物 MDL ${this.stats.playerMdls} 个 | 音效 WAV ${this.stats.wavs} 个 | WAD3 贴图 ${this.stats.wadTextures} 张`;
    this.game.ui.logConsole(msg);
    return { ...this.stats, summary: msg };
  }

  /**
   * Build a native GoldSrc player model instance if the user imported it
   */
  buildNativePlayerMesh(team, classIndex) {
    const key = `${team}_${classIndex % 4}`;
    const buf = this.playerMdlBuffers[key];
    if (!buf) return null;
    try {
      return parseGoldSrcMDL(buf, { isViewModel: false, groundAlign: true });
    } catch (_) {
      return null;
    }
  }
}

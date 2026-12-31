// Complete Curated High-Precision 3D Model, Photoscanned PBR Texture & Photographic HDRI Asset Catalog
export const ASSET_CATALOG = {
  hdri: [
    { id: 'dust2',    name: 'de_dust2 实拍晴空沙漠 HDRI', path: 'assets/hdri/dust2_desert.hdr',  source: 'Poly Haven (CC0)' },
    { id: 'iceworld', name: 'fy_iceworld 实拍雪山冬日 HDRI', path: 'assets/hdri/iceworld_snow.hdr', source: 'Poly Haven (CC0)' }
  ],
  weapons: [
    { id: 'vm_ak47_hires',   name: 'AK-47 第一人称高精带手动画 (1.96MB)', path: 'assets/models/weapons/vm_ak47_hires.glb',   sizeKB: 1955, role: '1P 主武器 AK-47 (带手臂动画)', source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_m4a1_hires',   name: 'M4A1 第一人称高精带手动画 (1.96MB)',  path: 'assets/models/weapons/vm_m4a1_hires.glb',   sizeKB: 1959, role: '1P 主武器 M4A1 (带手臂动画)',  source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_famas_hires',  name: 'FAMAS 第一人称高精带手动画 (1.93MB)', path: 'assets/models/weapons/vm_famas_hires.glb',  sizeKB: 1933, role: '1P 主武器 FAMAS (带手臂动画)', source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_mp5_hires',    name: 'MP5 第一人称高精带手动画 (1.94MB)',   path: 'assets/models/weapons/vm_mp5_hires.glb',    sizeKB: 1942, role: '1P 冲锋枪 MP5 (带手臂动画)',   source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_p90_hires',    name: 'P90 第一人称高精带手动画 (1.92MB)',   path: 'assets/models/weapons/vm_p90_hires.glb',    sizeKB: 1920, role: '1P 冲锋枪 P90 (带手臂动画)',   source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_pistol_hires', name: '战术手枪 第一人称带手动画 (361KB)',   path: 'assets/models/weapons/vm_pistol_hires.glb', sizeKB: 361,  role: '1P 初始副武器 USP/Glock',      source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'vm_knife_hires',  name: '战术匕首 第一人称带手动画 (1.10MB)',  path: 'assets/models/weapons/vm_knife_hires.glb',  sizeKB: 1105, role: '1P 近战匕首 (带手臂动画)',     source: 'terrarium-open-works (CC0 Rig)' },
    { id: 'ak47_hd',         name: 'AK-47 超高精写实枪体 (17.4万面)',     path: 'assets/models/weapons/ak47_hd.glb',         sizeKB: 4950, role: 'AK-47 超高模/展示枪体',        source: 'cozegame3D (GLB)' },
    { id: 'awp_hd',          name: 'AWP 重型狙击枪 (654KB 精建)',         path: 'assets/models/weapons/awp_hd.glb',          sizeKB: 654,  role: '主武器 AWP 重型狙击',          source: 'counter-strike-in-browser (MIT)' },
    { id: 'deagle_hd',       name: '沙漠之鹰 Desert Eagle (406KB)',       path: 'assets/models/weapons/deagle_hd.glb',       sizeKB: 406,  role: '副武器 沙漠之鹰',              source: 'terrarium-open-works (Open)' },
    { id: 'glock_hd',        name: 'Glock 18 紧凑战术手枪 (218KB)',       path: 'assets/models/weapons/glock_hd.glb',        sizeKB: 218,  role: '副武器 Glock-18 (地面/3P)',    source: 'terrarium-open-works (Open)' },
    { id: 'scout_hd',        name: 'Scout / Rem700 轻狙 (302KB)',         path: 'assets/models/weapons/scout_hd.glb',        sizeKB: 302,  role: '主武器 Scout 轻型狙击',        source: 'terrarium-open-works (Open)' },
    { id: 'shotgun_hd',      name: 'M3 战术泵动霰弹枪 (232KB)',           path: 'assets/models/weapons/shotgun_hd.glb',      sizeKB: 232,  role: '主武器 M3 霰弹枪',             source: 'terrarium-open-works (Open)' },
    { id: 'knife_cs',        name: 'CS 经典战术匕首 (200KB)',             path: 'assets/models/weapons/knife_cs.glb',        sizeKB: 200,  role: '近战匕首 (地面/3P)',           source: 'counter-strike-in-browser (MIT)' },
    { id: 'flashbang_hd',    name: '闪光震撼弹 Flashbang (512px PBR)',    path: 'assets/models/weapons/flashbang_hd.glb',    sizeKB: 362,  role: '战术投掷物 闪光弹',            source: 'terrarium-open-works (Open)' },
    { id: 'c4_hd',           name: 'C4 定时炸弹 (精建)',                  path: 'assets/models/weapons/c4_hd.glb',           sizeKB: 69,   role: '爆破模式 C4 炸弹',             source: 'counter-strike-in-browser (MIT)' },
    { id: 'fps_rifle_rig',   name: 'FPS 骨骼步枪参考骨架 (28骨/3动画)',   path: 'assets/models/weapons/fps_rifle_rig.glb',   sizeKB: 850,  role: '动画骨架参考',                 source: 'ThreeJS_FPS_2.0 (MIT)' }
  ],
  characters: [
    { id: 'soldier_rigged', name: '骨骼动画实战士兵 (49骨/Idle+Walk+Run)', path: 'assets/models/characters/soldier_rigged.glb',              sizeKB: 2110, role: 'CT/T 蒙皮行走跑动角色',   source: 'Three.js Official / Mixamo (MIT)' },
    { id: 'soldier_hd',     name: '重甲反恐战术兵 (60.2万面精压版)',       path: 'assets/models/characters/soldier_hd.glb',                  sizeKB: 3180, role: 'CT 重甲写实高模',         source: 'cozegame3D (GLB/Meshopt)' },
    { id: 'gear_helmet_hd', name: '高切 NVG 战术头盔 (1024px PBR)',        path: 'assets/models/characters/gear_helmet_hd.glb',              sizeKB: 258,  role: 'CT 头部防弹盔挂件',       source: 'terrarium-open-works (Open)' },
    { id: 'gear_vest_hd',   name: '橄榄防弹插板背心 (1024px PBR)',         path: 'assets/models/characters/gear_vest_hd.glb',                sizeKB: 337,  role: 'CT/T 防弹背心挂件',       source: 'terrarium-open-works (Open)' },
    { id: 'old_gas_mask',   name: '照片扫描军用防毒面具 (SAS 专属)',       path: 'assets/models/props/old_gas_mask/old_gas_mask_1k.gltf',    sizeKB: 2207, role: 'CT SAS 头部防毒面具',     source: 'Poly Haven (CC0)' }
  ],
  props: [
    { id: 'large_castle_door',     name: '照片扫描重型包铁木门 (Dust2 门)', path: 'assets/models/props/large_castle_door/large_castle_door_1k.gltf',         sizeKB: 3190, role: 'Dust2 中门/A大门/B门', source: 'Poly Haven (CC0)' },
    { id: 'old_military_crate',    name: '照片扫描军用旧木箱 (2.1万面)',    path: 'assets/models/props/old_military_crate/old_military_crate_1k.gltf',       sizeKB: 2437, role: 'Dust2 A/B点木箱',      source: 'Poly Haven (CC0)' },
    { id: 'ammo_box',              name: '照片扫描军用弹药箱 (4.4千面)',    path: 'assets/models/props/ammo_box/ammo_box_1k.gltf',                           sizeKB: 1438, role: 'Dust2 弹药补给箱',     source: 'Poly Haven (CC0)' },
    { id: 'barrel_01',             name: '照片扫描旧铁油桶 (做旧锈斑)',     path: 'assets/models/props/barrel_01/Barrel_01_1k.gltf',                         sizeKB: 676,  role: 'Dust2 角落铁油桶',     source: 'Poly Haven (CC0)' },
    { id: 'concrete_road_barrier', name: '照片扫描水泥战术路障 (6.1万面)',  path: 'assets/models/props/concrete_road_barrier/concrete_road_barrier_1k.gltf', sizeKB: 3662, role: '战术水泥掩体',         source: 'Poly Haven (CC0)' },
    { id: 'caged_hanging_light',   name: '照片扫描工业铁笼吊灯 (带发光贴图)',path: 'assets/models/props/caged_hanging_light/caged_hanging_light_1k.gltf',     sizeKB: 2994, role: 'Dust2 B洞隧道顶灯',    source: 'Poly Haven (CC0)' },
    { id: 'metal_jerrycan',        name: '照片扫描军绿铁油罐',              path: 'assets/models/props/metal_jerrycan/metal_jerrycan_green_1k.gltf',         sizeKB: 2592, role: 'Dust2 掩体油罐点缀',   source: 'Poly Haven (CC0)' },
    { id: 'cement_bag',            name: '照片扫描建筑水泥袋',              path: 'assets/models/props/cement_bag/cement_bag_1k.gltf',                       sizeKB: 1413, role: 'Dust2 墙角沙袋/杂物',  source: 'Poly Haven (CC0)' },
    { id: 'wood_crate_hd',         name: '超高精木箱 (97.3万面 Meshopt)',   path: 'assets/models/props/wood_crate_hd.glb',                                   sizeKB: 4596, role: '超高精木箱',           source: 'cozegame3D (GLB)' }
  ],
  textures: [
    { id: 'dust_sand',   name: 'Dust2 实拍沙漠细沙 (sand_01)',             dir: 'assets/textures/dust_sand',   source: 'Poly Haven (CC0)' },
    { id: 'dust_wall',   name: 'Dust2 实拍风化黄灰墙 (yellow_plaster_02)', dir: 'assets/textures/dust_wall',   source: 'Poly Haven (CC0)' },
    { id: 'dust_brick',  name: 'Dust2 实拍砂岩砖墙 (sandstone_brick)',     dir: 'assets/textures/dust_brick',  source: 'Poly Haven (CC0)' },
    { id: 'dust_blocks', name: 'Dust2 实拍切块砂岩 (sandstone_blocks)',    dir: 'assets/textures/dust_blocks', source: 'Poly Haven (CC0)' },
    { id: 'dust_tile',   name: 'Dust2 实拍石板地砖 (cobblestone_floor)',   dir: 'assets/textures/dust_tile',   source: 'Poly Haven (CC0)' },
    { id: 'dust_wood',   name: 'Dust2 实拍重型木门板 (dark_wooden_planks)',dir: 'assets/textures/dust_wood',   source: 'Poly Haven (CC0)' },
    { id: 'dust_metal',  name: 'Dust2 实拍波纹军工铁箱 (corrugated_iron)', dir: 'assets/textures/dust_metal',  source: 'Poly Haven (CC0)' },
    { id: 'ice_glacier', name: 'Iceworld 实拍冰川晶冰 (ambientCG Ice003)', dir: 'assets/textures/ice_glacier', source: 'ambientCG (CC0)' },
    { id: 'ice_frosted', name: 'Iceworld 实拍霜冻冰面 (ambientCG Ice002)', dir: 'assets/textures/ice_frosted', source: 'ambientCG (CC0)' },
    { id: 'ice_snow',    name: 'Iceworld 实拍冬日雪地 (Poly Haven snow_02)',dir:'assets/textures/ice_snow',    source: 'Poly Haven (CC0)' }
  ]
};

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { MorphicAssetEntry } from '../types';

export interface LoadedMorphicAssets {
  manifest: MorphicAssetEntry[];
  operativeGltf: GLTF | null;
  ossiaGltf: GLTF | null;
  weaponGltf: GLTF | null;
  operatorGltf: GLTF | null;
  beaconGltf: GLTF | null;
  coverGltf: GLTF | null;
  radianiteGltf: GLTF | null;
  villaGltf: GLTF | null;
  palazzoGltf: GLTF | null;
  bellTowerGltf: GLTF | null;
  archwayGltf: GLTF | null;
  foliageGltf: GLTF | null;
  marketStallGltf: GLTF | null;
  skyboxTexture: THREE.Texture | null;
  plazaTexture: THREE.Texture | null;
  wallTexture: THREE.Texture | null;
  portraitEmberUrl: string;
  portraitCobaltUrl: string;
  gunshotUrl: string | null;
  bgmUrl: string | null;
}

const DEFAULT_MANIFEST: MorphicAssetEntry[] = [
  {
    key: 'operative',
    role: '3D Rigged Attacker (SKIRR — 62 bones)',
    morphicModel: 'Morphic GPT Image 2 → Tripo H3.5 → Auto-Rig',
    morphicAssetId: '01a2b5c4-a247-7044-a5dd-5d8abba7dfae',
    path: './assets/models/operative_rigged.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'ossia',
    role: '3D Rigged Defender (OSSIA — 62 bones)',
    morphicModel: 'Morphic GPT Image 2 → Tripo H3.5 → Auto-Rig',
    morphicAssetId: '01a2b60f-4969-711a-b7a2-c26066361397',
    path: './assets/models/ossia_rigged.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'weapon',
    role: '3D Assault Rifle / SMG (VANDAL / RIPRAP)',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: '01a2b5be-3122-763e-a93c-b22b3814d237',
    path: './assets/models/riprap_smg.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'operator',
    role: '3D Heavy Sniper (OPERATOR-X)',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: '01a2b5d1-af55-7374-9015-110ef05a109b',
    path: './assets/models/operator_sniper.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'villa',
    role: '3D Italian Terracotta Townhouse Villa',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/italian_villa.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'palazzo',
    role: '3D Ochre Mediterranean Palazzo',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/italian_palazzo.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'bell_tower',
    role: '3D Medieval Italian Campanile Bell Tower',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/bell_tower.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'archway',
    role: '3D Travertine Courtyard Stone Archway',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/stone_archway.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'foliage',
    role: '3D Bougainvillea & Olive Courtyard Planter',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/mediterranean_foliage.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'market_stall',
    role: '3D Sunlit Piazza Market Stall',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: 'pending',
    path: './assets/models/market_stall.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'beacon',
    role: '3D Spike Device (Node 09 Beacon)',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: '01a2b5bd-f704-7376-b8e2-bc08f672942b',
    path: './assets/models/node09_beacon.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'radianite',
    role: '3D Radianite Energy Crate',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: '01a2b5d2-1096-71e1-a19a-939cbbe99f78',
    path: './assets/models/radianite_crate.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'cover',
    role: '3D Tactical HVAC Cover Barricade',
    morphicModel: 'Morphic Meshy 7.5 (Text to 3D)',
    morphicAssetId: '01a2b5be-547e-7421-be86-c91606c4a37d',
    path: './assets/models/cover_barricade.glb',
    kind: 'glb',
    status: 'pending',
  },
  {
    key: 'skybox',
    role: '360° Golden-Hour Mediterranean Skybox HDRI',
    morphicModel: 'Morphic GPT Image 2',
    morphicAssetId: 'pending',
    path: './assets/textures/mediterranean_skybox.jpg',
    kind: 'texture',
    status: 'pending',
  },
  {
    key: 'plaza_texture',
    role: 'Ascent Sandstone Courtyard PBR Base',
    morphicModel: 'Morphic GPT Image 2',
    morphicAssetId: '01a2b5bd-094c-742f-9e0c-43dc1a6a3c3e',
    path: './assets/textures/plaza_stone.jpg',
    kind: 'texture',
    status: 'pending',
  },
  {
    key: 'wall_texture',
    role: 'Mediterranean Terracotta Stucco PBR Base',
    morphicModel: 'Morphic GPT Image 2',
    morphicAssetId: '01a2b5bd-149a-7403-ae7e-e6c248896424',
    path: './assets/textures/terracotta_wall.jpg',
    kind: 'texture',
    status: 'pending',
  },
  {
    key: 'portrait_ember',
    role: 'Attacker Agent Portrait (SKIRR)',
    morphicModel: 'Morphic GPT Image 2',
    morphicAssetId: '01a2b5bd-1ac0-73f1-89be-ecfbd7772e14',
    path: './assets/portraits/skirr.jpg',
    kind: 'portrait',
    status: 'pending',
  },
  {
    key: 'portrait_cobalt',
    role: 'Defender Agent Portrait (OSSIA)',
    morphicModel: 'Morphic GPT Image 2',
    morphicAssetId: '01a2b5bd-1e13-7003-a1de-25078efaad14',
    path: './assets/portraits/ossia.jpg',
    kind: 'portrait',
    status: 'pending',
  },
  {
    key: 'sfx_gunshot',
    role: 'Tactical Rifle Gunshot SFX',
    morphicModel: 'Morphic Audio SFX',
    morphicAssetId: '01a2b5bc-7eb4-7373-b722-fb7e7b97e37c',
    path: './assets/audio/gunshot.mp3',
    kind: 'audio',
    status: 'pending',
  },
  {
    key: 'bgm_arena',
    role: 'Tactical Arena Music Loop',
    morphicModel: 'Morphic Audio Music',
    morphicAssetId: '01a2b5bd-3987-736f-9b12-cf1d6d96045c',
    path: './assets/audio/arena_bgm.mp3',
    kind: 'audio',
    status: 'pending',
  },
];

function makeFallbackPortraitSvg(team: 'ember' | 'cobalt'): string {
  const accent = team === 'ember' ? '#ff4655' : '#2fd4c6';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <rect width="120" height="120" fill="#131922"/>
    <circle cx="60" cy="48" r="25" fill="#252e3a" stroke="${accent}" stroke-width="4"/>
    <rect x="40" y="38" width="40" height="14" rx="6" fill="${accent}"/>
    <path d="M22 118 C24 84 96 84 98 118 Z" fill="${accent}"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

async function assetExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/html')) return false;
    return true;
  } catch {
    return false;
  }
}

export async function loadMorphicAssets(
  onProgress?: (loaded: number, total: number) => void
): Promise<LoadedMorphicAssets> {
  let manifest: MorphicAssetEntry[] = DEFAULT_MANIFEST.map((e) => ({ ...e }));

  try {
    const res = await fetch('./assets/morphic-manifest.json');
    if (res.ok) {
      const json = (await res.json()) as { assets?: MorphicAssetEntry[] };
      if (Array.isArray(json.assets) && json.assets.length > 0) {
        manifest = json.assets.map((e) => ({ ...e, status: 'pending' }));
      }
    }
  } catch {
    // Use defaults
  }

  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  const result: LoadedMorphicAssets = {
    manifest,
    operativeGltf: null,
    ossiaGltf: null,
    weaponGltf: null,
    operatorGltf: null,
    beaconGltf: null,
    coverGltf: null,
    radianiteGltf: null,
    villaGltf: null,
    palazzoGltf: null,
    bellTowerGltf: null,
    archwayGltf: null,
    foliageGltf: null,
    marketStallGltf: null,
    skyboxTexture: null,
    plazaTexture: null,
    wallTexture: null,
    portraitEmberUrl: makeFallbackPortraitSvg('ember'),
    portraitCobaltUrl: makeFallbackPortraitSvg('cobalt'),
    gunshotUrl: null,
    bgmUrl: null,
  };

  let done = 0;
  const total = manifest.length;

  await Promise.all(
    manifest.map(async (entry) => {
      try {
        const ok = await assetExists(entry.path);
        if (!ok) {
          entry.status = 'fallback';
          return;
        }

        if (entry.kind === 'glb') {
          const gltf = await gltfLoader.loadAsync(entry.path);
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.castShadow = true;
              m.receiveShadow = true;
            }
          });
          switch (entry.key) {
            case 'operative':
              result.operativeGltf = gltf;
              break;
            case 'ossia':
              result.ossiaGltf = gltf;
              break;
            case 'weapon':
              result.weaponGltf = gltf;
              break;
            case 'operator':
              result.operatorGltf = gltf;
              break;
            case 'beacon':
              result.beaconGltf = gltf;
              break;
            case 'cover':
              result.coverGltf = gltf;
              break;
            case 'radianite':
              result.radianiteGltf = gltf;
              break;
            case 'villa':
              result.villaGltf = gltf;
              break;
            case 'palazzo':
              result.palazzoGltf = gltf;
              break;
            case 'bell_tower':
              result.bellTowerGltf = gltf;
              break;
            case 'archway':
              result.archwayGltf = gltf;
              break;
            case 'foliage':
              result.foliageGltf = gltf;
              break;
            case 'market_stall':
              result.marketStallGltf = gltf;
              break;
          }
          entry.status = 'loaded';
        } else if (entry.kind === 'texture') {
          const tex = await texLoader.loadAsync(entry.path);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 8;
          if (entry.key === 'skybox') {
            tex.mapping = THREE.EquirectangularReflectionMapping;
            result.skyboxTexture = tex;
          } else {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            if (entry.key === 'plaza_texture') result.plazaTexture = tex;
            else if (entry.key === 'wall_texture') result.wallTexture = tex;
          }
          entry.status = 'loaded';
        } else if (entry.kind === 'portrait') {
          if (entry.key === 'portrait_ember') result.portraitEmberUrl = entry.path;
          else if (entry.key === 'portrait_cobalt') result.portraitCobaltUrl = entry.path;
          entry.status = 'loaded';
        } else if (entry.kind === 'audio') {
          if (entry.key === 'sfx_gunshot') result.gunshotUrl = entry.path;
          else if (entry.key === 'bgm_arena') result.bgmUrl = entry.path;
          entry.status = 'loaded';
        }
      } catch {
        entry.status = 'fallback';
      } finally {
        done += 1;
        onProgress?.(done, total);
      }
    })
  );

  return result;
}

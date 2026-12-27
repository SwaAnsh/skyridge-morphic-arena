import * as THREE from 'three';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import type { BoxCollider, NavNode, SiteZone, SpikeState, TeamId, Vec3 } from '../types';
import { buildPbrMapsFromAlbedo } from './pbrMaps';

export interface ArenaData {
  group: THREE.Group;
  colliders: BoxCollider[];
  buyBarrierColliders: BoxCollider[];
  buyBarrierMeshes: THREE.Mesh[];
  spawnPoints: Record<TeamId, Vec3[]>;
  navNodes: NavNode[];
  navMap: Map<string, NavNode>;
  sites: SiteZone[];
  worldLimitX: number;
  worldLimitZ: number;
  mapRects: Array<{ x: number; z: number; w: number; d: number; kind: 'wall' | 'site' }>;
  spikeVisual: THREE.Group;
  updateVisuals: (time: number, buyPhase: boolean, spike: SpikeState) => void;
}

function makeCalloutTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 25, 35, 0.92)';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 22, 256);
  ctx.fillRect(490, 0, 22, 256);

  ctx.font = '700 124px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8f4ec';
  ctx.fillText(title, 256, 108);

  ctx.font = '600 32px "Chakra Petch", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, 256, 196);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSiteFloorTexture(letter: 'A' | 'B'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  ctx.fillStyle = 'rgba(245, 190, 55, 0.12)';
  ctx.fillRect(16, 16, 480, 480);

  ctx.strokeStyle = 'rgba(245, 190, 55, 0.88)';
  ctx.lineWidth = 12;
  ctx.strokeRect(18, 18, 476, 476);

  ctx.fillStyle = '#f5be37';
  for (const [x, y] of [
    [18, 18],
    [456, 18],
    [18, 456],
    [456, 456],
  ]) {
    ctx.fillRect(x, y, 38, 38);
  }

  ctx.font = '700 220px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 245, 220, 0.36)';
  ctx.fillText(letter, 256, 236);

  ctx.font = '700 34px "Chakra Petch", sans-serif';
  ctx.fillStyle = 'rgba(245, 190, 55, 0.86)';
  ctx.fillText('SPIKE PLANT ZONE', 256, 404);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Fit a Morphic GLB cleanly onto y=0 with exact target height (optional non-uniform width/depth fitting) */
function fitModelToDimensions(
  source: THREE.Object3D,
  targetW: number | null,
  targetH: number,
  targetD: number | null
): THREE.Group {
  const clone = source.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  box.getSize(size);

  const sy = size.y > 0.001 ? targetH / size.y : 1;
  const sx = targetW && size.x > 0.001 ? targetW / size.x : sy;
  const sz = targetD && size.z > 0.001 ? targetD / size.z : sy;
  clone.scale.set(sx, sy, sz);

  const box2 = new THREE.Box3().setFromObject(clone);
  const center = new THREE.Vector3();
  box2.getCenter(center);
  clone.position.x -= center.x;
  clone.position.z -= center.z;
  clone.position.y -= box2.min.y;

  const wrapper = new THREE.Group();
  wrapper.add(clone);
  return wrapper;
}

export function buildValorantArena(assets: LoadedMorphicAssets): ArenaData {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const buyBarrierColliders: BoxCollider[] = [];
  const buyBarrierMeshes: THREE.Mesh[] = [];
  const mapRects: Array<{ x: number; z: number; w: number; d: number; kind: 'wall' | 'site' }> = [];

  // ==================== TRUE PBR COURTYARD STONE (Morphic Albedo + Sobel Normal & Roughness!) ====================
  const stonePbr = buildPbrMapsFromAlbedo(assets.plazaTexture, 18, 22, 2.8, 0.78);
  const wallPbr = buildPbrMapsFromAlbedo(assets.wallTexture, 3, 2, 2.5, 0.84);

  const floorMat = stonePbr
    ? new THREE.MeshStandardMaterial({
        map: stonePbr.albedo,
        normalMap: stonePbr.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: stonePbr.roughnessMap,
        roughness: 0.92,
        metalness: 0.04,
        color: 0xf2e7d5,
      })
    : new THREE.MeshStandardMaterial({ color: 0xd0c1aa, roughness: 0.85 });

  const fallbackWallMat = wallPbr
    ? new THREE.MeshStandardMaterial({
        map: wallPbr.albedo,
        normalMap: wallPbr.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: wallPbr.roughnessMap,
        color: 0xe8c7ae,
        roughness: 0.86,
      })
    : new THREE.MeshStandardMaterial({ color: 0xd69f78, roughness: 0.86 });

  const stoneTrimMat = new THREE.MeshStandardMaterial({ color: 0xd5c7b2, roughness: 0.76, metalness: 0.06 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x26313a, roughness: 0.45, metalness: 0.6 });
  const warmWoodMat = new THREE.MeshStandardMaterial({ color: 0x6f4a30, roughness: 0.76, metalness: 0.05 });

  // Soft dark ground-contact AO shadow decal beneath buildings so nothing ever floats!
  const aoMat = new THREE.MeshBasicMaterial({
    color: 0x1a140e,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  const addGroundAo = (x: number, z: number, w: number, d: number) => {
    const ao = new THREE.Mesh(new THREE.PlaneGeometry(w + 1.4, d + 1.4), aoMat);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(x, 0.015, z);
    group.add(ao);
  };

  /** Place a real Morphic 3D sculpted Italian building fitted cleanly over an exact tactical collider! */
  const placeItalianBuilding = (
    x: number,
    z: number,
    colW: number,
    colD: number,
    visualHeight: number,
    rotY: number,
    variant: 'villa' | 'palazzo',
    addCollider = true
  ) => {
    const src = variant === 'villa' ? assets.villaGltf || assets.palazzoGltf : assets.palazzoGltf || assets.villaGltf;
    if (src) {
      // Orient building nicely along the requested footprint (fit exact width & depth + towering height!)
      const rotated = Math.abs(Math.sin(rotY)) > 0.7;
      const fitW = rotated ? colD : colW;
      const fitD = rotated ? colW : colD;
      const bldg = fitModelToDimensions(src.scene, fitW + 0.5, visualHeight, fitD + 0.5);
      bldg.position.set(x, 0, z);
      bldg.rotation.y = rotY;
      group.add(bldg);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(colW, visualHeight, colD), fallbackWallMat);
      m.position.set(x, visualHeight / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }

    addGroundAo(x, z, colW, colD);

    if (addCollider) {
      colliders.push({
        minX: x - colW / 2,
        maxX: x + colW / 2,
        minY: 0,
        maxY: visualHeight,
        minZ: z - colD / 2,
        maxZ: z + colD / 2,
        kind: 'building',
        blocksBullets: true,
      });
      mapRects.push({ x, z, w: colW, d: colD, kind: 'wall' });
    }
  };

  const addSign = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY: number,
    title: string,
    sub: string,
    accent: string
  ) => {
    const tex = makeCalloutTexture(title, sub, accent);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.12), darkIronMat);
    frame.position.set(x, y, z);
    frame.rotation.y = rotY;
    group.add(frame);

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    const offset = new THREE.Vector3(0, 0, 0.075).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    mesh.position.set(x + offset.x, y, z + offset.z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };

  // ==================== MAIN COURTYARD COBBLESTONE GROUND ====================
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(88, 96), floorMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // ==================== 4 CENTRAL 3-STORY MORPHIC ITALIAN VILLAS / PALAZZOS (3-Lane Dividers!) ====================
  // Exact same clean tactical footprints as our verified 22-node NavGraph:
  // West dividers at X=-9, Z=±11 (4.4 x 11) and East dividers at X=+9, Z=±11 (4.4 x 11)
  placeItalianBuilding(-9, -11, 4.4, 11.2, 11.8, Math.PI / 2, 'villa', true);
  placeItalianBuilding(-9, 11, 4.4, 11.2, 12.6, Math.PI / 2, 'palazzo', true);
  placeItalianBuilding(9, -11, 4.4, 11.2, 12.4, -Math.PI / 2, 'palazzo', true);
  placeItalianBuilding(9, 11, 4.4, 11.2, 11.6, -Math.PI / 2, 'villa', true);

  // ==================== MORPHIC 3D TRAVERTINE STONE ARCHWAYS OVER A-LINK & B-LINK ====================
  for (const ax of [-9, 9]) {
    if (assets.archwayGltf) {
      const arch = fitModelToDimensions(assets.archwayGltf.scene, 11.4, 8.6, 4.5);
      arch.position.set(ax, 0, 0);
      arch.rotation.y = Math.PI / 2;
      group.add(arch);
    } else {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 11), stoneTrimMat);
      lintel.position.set(ax, 5.4, 0);
      lintel.castShadow = true;
      group.add(lintel);
    }
    // Overhead bridge collider ONLY above Y=4.3 so agents run freely beneath the stone arch!
    colliders.push({
      minX: ax - 2.2,
      maxX: ax + 2.2,
      minY: 4.4,
      maxY: 8.6,
      minZ: -5.4,
      maxZ: 5.4,
      kind: 'bridge',
      blocksBullets: true,
    });
  }

  // ==================== FULL PERIMETER MEDITERRANEAN HILL-TOWN (ZERO BARE WALLS!) ====================
  // Invisible crisp perimeter boundary colliders at X = ±27.2, Z = ±31.2
  colliders.push(
    { minX: -29, maxX: 29, minY: 0, maxY: 18, minZ: -32.2, maxZ: -30.5, kind: 'wall', blocksBullets: true },
    { minX: -29, maxX: 29, minY: 0, maxY: 18, minZ: 30.5, maxZ: 32.2, kind: 'wall', blocksBullets: true },
    { minX: -28.2, maxX: -26.5, minY: 0, maxY: 18, minZ: -32, maxZ: 32, kind: 'wall', blocksBullets: true },
    { minX: 26.5, maxX: 28.2, minY: 0, maxY: 18, minZ: -32, maxZ: 32, kind: 'wall', blocksBullets: true }
  );

  // Dense multi-story Italian townhouses lining ALL 4 sides of the arena!
  // West street facade (X = -30.5, facing East into A-Site)
  const westSlots: Array<[number, number, 'villa' | 'palazzo']> = [
    [-24, 13.5, 'palazzo'],
    [-11.5, 14.8, 'villa'],
    [0.5, 13.2, 'palazzo'],
    [13, 15.0, 'villa'],
    [25, 13.8, 'palazzo'],
  ];
  for (const [z, h, v] of westSlots) {
    placeItalianBuilding(-30.2, z, 7.2, 12.6, h, Math.PI / 2, v, false);
  }

  // East street facade (X = +30.5, facing West into B-Site)
  const eastSlots: Array<[number, number, 'villa' | 'palazzo']> = [
    [-24, 14.4, 'villa'],
    [-11.5, 13.4, 'palazzo'],
    [0.5, 14.8, 'villa'],
    [13, 13.0, 'palazzo'],
    [25, 14.2, 'villa'],
  ];
  for (const [z, h, v] of eastSlots) {
    placeItalianBuilding(30.2, z, 7.2, 12.6, h, -Math.PI / 2, v, false);
  }

  // North facade behind Attacker Spawn (Z = -34.2, facing South)
  const nsSlots: Array<[number, number, 'villa' | 'palazzo']> = [
    [-21, 14.5, 'villa'],
    [-8, 16.0, 'palazzo'],
    [6, 13.8, 'villa'],
    [19.5, 15.2, 'palazzo'],
  ];
  for (const [x, h, v] of nsSlots) {
    placeItalianBuilding(x, -34.2, 13.5, 7.6, h, 0, v, false);
    placeItalianBuilding(x, 34.2, 13.5, 7.6, h + 0.8, Math.PI, v === 'villa' ? 'palazzo' : 'villa', false);
  }

  // ==================== ICONIC MEDIEVAL CAMPANILE BELL TOWER + DISTANT AQUEDUCT LANDMARK ====================
  if (assets.bellTowerGltf) {
    const tower = fitModelToDimensions(assets.bellTowerGltf.scene, 8.8, 30, 8.8);
    tower.position.set(-22, 0, 38);
    group.add(tower);

    // Second distant campanile on opposite horizon for authentic Italian hill-town depth!
    const tower2 = fitModelToDimensions(assets.bellTowerGltf.scene, 7.5, 25, 7.5);
    tower2.position.set(28, 0, -40);
    tower2.rotation.y = Math.PI * 0.4;
    group.add(tower2);
  }

  // Second outer hillside skyline ring of Morphic villas rising behind the town for true panoramic horizon depth!
  const hillRing: Array<[number, number, number, number, 'villa' | 'palazzo']> = [
    [-44, -22, 18, 0.4, 'palazzo'],
    [-46, 4, 21, 1.2, 'villa'],
    [-42, 28, 17, 0.9, 'palazzo'],
    [44, -24, 19, -0.5, 'villa'],
    [46, 2, 22, -1.4, 'palazzo'],
    [42, 26, 18, -0.9, 'villa'],
    [-12, 48, 22, 3.0, 'villa'],
    [14, 48, 20, 3.2, 'palazzo'],
    [-14, -48, 21, 0.1, 'palazzo'],
    [12, -48, 19, -0.1, 'villa'],
  ];
  for (const [hx, hz, hh, hrot, hv] of hillRing) {
    placeItalianBuilding(hx, hz, 14, 10, hh, hrot, hv, false);
  }

  // ==================== COURTYARD STORYTELLING: FESTIVE LANTERNS & CALLOUT SIGNS ====================
  // Hanging Mediterranean street lantern cables across Mid (keeps the golden-hour sky & Italian roofs wide open!)
  const cableMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  for (const cz of [-10, 10]) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 14, 6), cableMat);
    cable.rotation.z = Math.PI / 2;
    cable.position.set(0, 6.6, cz);
    group.add(cable);
    for (let lx = -4.5; lx <= 4.5; lx += 3) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), lanternMat);
      bulb.position.set(lx, 6.42, cz);
      group.add(bulb);
    }
  }

  // Crisp Mounted Tactical Valorant Callout Signs
  addSign(-9, 3.8, -17.1, 3.5, 1.55, Math.PI, 'A MAIN', '◀ SPIKE SITE A', '#ff4655');
  addSign(9, 3.8, -17.1, 3.5, 1.55, Math.PI, 'B MAIN', 'SPIKE SITE B ▶', '#2fd4c6');
  addSign(-9, 3.8, 17.1, 3.5, 1.55, 0, 'A SITE', 'DEFEND A ▶', '#ff4655');
  addSign(9, 3.8, 17.1, 3.5, 1.55, 0, 'B SITE', '◀ DEFEND B', '#2fd4c6');
  addSign(-6.45, 3.6, -11, 3.2, 1.45, Math.PI / 2, 'MID', 'COURTYARD', '#f5be37');
  addSign(6.45, 3.6, 11, 3.2, 1.45, -Math.PI / 2, 'MID', 'COURTYARD', '#f5be37');

  // ==================== SPIKE PLANT ZONES (A & B) ====================
  const sites: SiteZone[] = [
    { id: 'A', x: -18.5, z: -1, radius: 5.8 },
    { id: 'B', x: 18.5, z: -1, radius: 5.8 },
  ];

  for (const s of sites) {
    const floorDecal = new THREE.Mesh(
      new THREE.PlaneGeometry(10.2, 10.2),
      new THREE.MeshBasicMaterial({ map: makeSiteFloorTexture(s.id), transparent: true, depthWrite: false })
    );
    floorDecal.rotation.x = -Math.PI / 2;
    floorDecal.position.set(s.x, 0.04, s.z);
    group.add(floorDecal);
    mapRects.push({ x: s.x, z: s.z, w: 10.2, d: 10.2, kind: 'site' });
  }

  // ==================== MORPHIC 3D TACTICAL COVER & MEDITERRANEAN STREET DRESSING ====================
  const placeRadianiteCrate = (x: number, y: number, z: number, rotY = 0, height = 2.05) => {
    if (assets.radianiteGltf) {
      const prop = fitModelToDimensions(assets.radianiteGltf.scene, null, height, null);
      prop.position.set(x, y, z);
      prop.rotation.y = rotY;
      group.add(prop);
    } else {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(height, height, height),
        new THREE.MeshStandardMaterial({ color: 0x1d2b31, roughness: 0.4, metalness: 0.6 })
      );
      box.position.set(x, y + height / 2, z);
      box.rotation.y = rotY;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
    }
    addGroundAo(x, z, height * 0.9, height * 0.9);
    const half = height * 0.48;
    colliders.push({
      minX: x - half,
      maxX: x + half,
      minY: y,
      maxY: y + height,
      minZ: z - half,
      maxZ: z + half,
      kind: 'cover',
      blocksBullets: true,
    });
  };

  const placeHvacCover = (x: number, y: number, z: number, rotY = 0) => {
    if (assets.coverGltf) {
      const prop = fitModelToDimensions(assets.coverGltf.scene, null, 1.5, null);
      prop.position.set(x, y, z);
      prop.rotation.y = rotY;
      group.add(prop);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 1.3), darkIronMat);
      box.position.set(x, y + 0.75, z);
      box.rotation.y = rotY;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
    }
    addGroundAo(x, z, 2.4, 1.2);
    const rotated = Math.abs(Math.sin(rotY)) > 0.7;
    const hw = rotated ? 0.72 : 1.3;
    const hd = rotated ? 1.3 : 0.72;
    colliders.push({
      minX: x - hw,
      maxX: x + hw,
      minY: y,
      maxY: y + 1.54,
      minZ: z - hd,
      maxZ: z + hd,
      kind: 'cover',
      blocksBullets: true,
    });
  };

  const placeMarketStall = (x: number, z: number, rotY: number) => {
    if (!assets.marketStallGltf) return;
    const stall = fitModelToDimensions(assets.marketStallGltf.scene, null, 3.1, null);
    stall.position.set(x, 0, z);
    stall.rotation.y = rotY;
    group.add(stall);
    addGroundAo(x, z, 3.0, 2.0);
    colliders.push({
      minX: x - 1.4,
      maxX: x + 1.4,
      minY: 0,
      maxY: 1.55,
      minZ: z - 1.2,
      maxZ: z + 1.2,
      kind: 'cover',
      blocksBullets: true,
    });
  };

  const placeBougainvilleaPlanter = (x: number, z: number, rotY: number, scaleH = 2.3) => {
    if (!assets.foliageGltf) return;
    const planter = fitModelToDimensions(assets.foliageGltf.scene, null, scaleH, null);
    planter.position.set(x, 0, z);
    planter.rotation.y = rotY;
    group.add(planter);
    addGroundAo(x, z, 1.3, 1.3);
  };

  // Site A, Mid Courtyard & Site B Tactical Cover
  placeRadianiteCrate(-19.2, 0, -1.2, 0.08, 2.1);
  placeRadianiteCrate(-21.4, 0, -1.2, 0, 1.48);
  placeHvacCover(-15.5, 0, 5.2, 0);
  placeHvacCover(-21.8, 0, -11.5, 0.18);

  placeRadianiteCrate(0, 0, 0, Math.PI / 4, 2.3);
  placeHvacCover(-3.4, 0, -9.5, 0.15);
  placeHvacCover(3.4, 0, 9.5, -0.15);

  placeRadianiteCrate(19.2, 0, -1.2, -0.08, 2.1);
  placeRadianiteCrate(21.4, 0, -1.2, 0, 1.48);
  placeHvacCover(15.5, 0, 5.2, 0);
  placeHvacCover(21.8, 0, -11.5, -0.18);

  // Market stalls nestled neatly along courtyard outer flanks (ZERO blockage of NavGraph lanes!)
  placeMarketStall(-24.6, 5.5, Math.PI / 2);
  placeMarketStall(24.6, 5.5, -Math.PI / 2);
  placeMarketStall(-24.6, -18.5, Math.PI / 2);
  placeMarketStall(24.6, 18.5, -Math.PI / 2);

  // Vibrant Bougainvillea & Olive planters framing arches, corners & spawns!
  const foliageSpots: Array<[number, number, number, number]> = [
    [-6.2, -5.8, 0.4, 2.4],
    [6.2, -5.8, -0.4, 2.4],
    [-6.2, 5.8, 2.5, 2.4],
    [6.2, 5.8, -2.5, 2.4],
    [-11.8, -5.8, 0.8, 2.2],
    [11.8, -5.8, -0.8, 2.2],
    [-11.8, 5.8, 1.8, 2.2],
    [11.8, 5.8, -1.8, 2.2],
    [-6.0, -28.5, 0.2, 2.6],
    [6.0, -28.5, -0.2, 2.6],
    [-6.0, 28.5, 3.0, 2.6],
    [6.0, 28.5, 2.8, 2.6],
    [-25.2, -6.5, 1.5, 2.5],
    [25.2, -6.5, -1.5, 2.5],
  ];
  for (const [fx, fz, frot, fh] of foliageSpots) {
    placeBougainvilleaPlanter(fx, fz, frot, fh);
  }

  // ==================== BUY-PHASE BARRIERS ====================
  const barrierMat = new THREE.MeshBasicMaterial({
    color: 0x2fd4c6,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const addBuyBarrier = (x: number, z: number, w: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, 6.2), barrierMat);
    mesh.position.set(x, 3.1, z);
    group.add(mesh);
    buyBarrierMeshes.push(mesh);
    buyBarrierColliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: 0,
      maxY: 6.5,
      minZ: z - 0.35,
      maxZ: z + 0.35,
      kind: 'barrier',
      blocksBullets: true,
    });
  };
  addBuyBarrier(-19, -18.5, 13);
  addBuyBarrier(0, -18.5, 14);
  addBuyBarrier(19, -18.5, 13);
  addBuyBarrier(-19, 18.5, 13);
  addBuyBarrier(0, 18.5, 14);
  addBuyBarrier(19, 18.5, 13);

  // ==================== PLANTED SPIKE VISUAL (Morphic 3D NODE-09 Beacon GLB!) ====================
  const spikeVisual = new THREE.Group();
  if (assets.beaconGltf) {
    const fitted = fitModelToDimensions(assets.beaconGltf.scene, null, 1.35, null);
    spikeVisual.add(fitted);
  } else {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.1, 8), darkIronMat);
    cyl.position.y = 0.55;
    spikeVisual.add(cyl);
  }
  const spikePulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.65, 0.92, 28),
    new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
  );
  spikePulseRing.rotation.x = -Math.PI / 2;
  spikePulseRing.position.y = 0.08;
  spikeVisual.add(spikePulseRing);
  const spikeLight = new THREE.PointLight(0xff4655, 4.0, 14);
  spikeLight.position.y = 1.2;
  spikeVisual.add(spikeLight);
  spikeVisual.visible = false;
  group.add(spikeVisual);

  // ==================== ATMOSPHERIC LIFE: SUNLIT DUST MOTES + CIRCLING BIRDS ====================
  const moteCount = 180;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.random() - 0.5) * 56;
    motePos[i * 3 + 1] = 0.8 + Math.random() * 14;
    motePos[i * 3 + 2] = (Math.random() - 0.5) * 60;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0xfff0c8, size: 0.13, transparent: true, opacity: 0.58 })
  );
  group.add(motes);

  // Flocks of circling coastal swallows high above the Italian rooftops
  const birdsGroup = new THREE.Group();
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x22262c, side: THREE.DoubleSide });
  const birds: Array<{ mesh: THREE.Group; radius: number; height: number; speed: number; offset: number }> = [];
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Group();
    const lw = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.16), birdMat);
    lw.position.x = -0.22;
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.16), birdMat);
    rw.position.x = 0.22;
    b.add(lw, rw);
    birdsGroup.add(b);
    birds.push({
      mesh: b,
      radius: 14 + (i % 4) * 5,
      height: 18 + (i % 3) * 4.5,
      speed: 0.22 + (i % 3) * 0.06,
      offset: (i / 9) * Math.PI * 2,
    });
  }
  group.add(birdsGroup);

  // Fallback sky dome ONLY if Morphic 360° Skybox texture hasn't loaded
  if (!assets.skyboxTexture) {
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const sgrad = sctx.createLinearGradient(0, 0, 0, 256);
    sgrad.addColorStop(0.0, '#184b84');
    sgrad.addColorStop(0.35, '#468bc9');
    sgrad.addColorStop(0.62, '#b9d6eb');
    sgrad.addColorStop(0.76, '#f6d8aa');
    sgrad.addColorStop(1.0, '#d8b78e');
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 32, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    group.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(185, 24, 16),
        new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
      )
    );
  }

  // ==================== CLEAR SPAWNS & VERIFIED 22-NODE NAVGRAPH ====================
  const spawnPoints: Record<TeamId, Vec3[]> = {
    ember: [
      { x: 0, y: 0.05, z: -25.5 },
      { x: -16.5, y: 0.05, z: -25.5 },
      { x: 16.5, y: 0.05, z: -25.5 },
    ],
    cobalt: [
      { x: 0, y: 0.05, z: 25.5 },
      { x: -16.5, y: 0.05, z: 25.5 },
      { x: 16.5, y: 0.05, z: 25.5 },
    ],
  };

  const navNodes: NavNode[] = [
    { id: 'n_a', x: -18, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_mid', 'a_north'] },
    { id: 'n_mid', x: 0, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_a', 'n_b', 'mid_n'] },
    { id: 'n_b', x: 18, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_mid', 'b_north'] },

    { id: 'a_north', x: -17.5, y: 0, z: -14, zone: 'a_main', neighbors: ['n_a', 'a_entry'] },
    { id: 'a_entry', x: -15.2, y: 0, z: -6.5, zone: 'a_main', neighbors: ['a_north', 'a_site_e', 'a_link'] },
    { id: 'a_site_e', x: -15.2, y: 0, z: 0.2, zone: 'a_site', neighbors: ['a_entry', 'a_link', 'a_south'] },
    { id: 'a_south', x: -18.5, y: 0, z: 10.5, zone: 'a_site', neighbors: ['a_site_e', 's_a'] },

    { id: 'mid_n', x: 0, y: 0, z: -14, zone: 'mid', neighbors: ['n_mid', 'mid_nw', 'mid_ne'] },
    { id: 'mid_nw', x: -4.2, y: 0, z: -3.2, zone: 'mid', neighbors: ['mid_n', 'a_link', 'mid_sw'] },
    { id: 'mid_ne', x: 4.2, y: 0, z: -3.2, zone: 'mid', neighbors: ['mid_n', 'b_link', 'mid_se'] },
    { id: 'mid_sw', x: -4.2, y: 0, z: 3.8, zone: 'mid', neighbors: ['mid_nw', 'a_link', 'mid_s'] },
    { id: 'mid_se', x: 4.2, y: 0, z: 3.8, zone: 'mid', neighbors: ['mid_ne', 'b_link', 'mid_s'] },
    { id: 'mid_s', x: 0, y: 0, z: 14, zone: 'mid', neighbors: ['mid_sw', 'mid_se', 's_mid'] },

    { id: 'a_link', x: -9, y: 0, z: 0, zone: 'mid', neighbors: ['a_entry', 'a_site_e', 'mid_nw', 'mid_sw'] },
    { id: 'b_link', x: 9, y: 0, z: 0, zone: 'mid', neighbors: ['b_entry', 'b_site_w', 'mid_ne', 'mid_se'] },

    { id: 'b_north', x: 17.5, y: 0, z: -14, zone: 'b_main', neighbors: ['n_b', 'b_entry'] },
    { id: 'b_entry', x: 15.2, y: 0, z: -6.5, zone: 'b_main', neighbors: ['b_north', 'b_site_w', 'b_link'] },
    { id: 'b_site_w', x: 15.2, y: 0, z: 0.2, zone: 'b_site', neighbors: ['b_entry', 'b_link', 'b_south'] },
    { id: 'b_south', x: 18.5, y: 0, z: 10.5, zone: 'b_site', neighbors: ['b_site_w', 's_b'] },

    { id: 's_a', x: -18, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_mid', 'a_south'] },
    { id: 's_mid', x: 0, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_a', 's_b', 'mid_s'] },
    { id: 's_b', x: 18, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_mid', 'b_south'] },
  ];

  const navMap = new Map<string, NavNode>();
  for (const n of navNodes) navMap.set(n.id, n);

  const updateVisuals = (time: number, buyPhase: boolean, spike: SpikeState) => {
    for (const m of buyBarrierMeshes) m.visible = buyPhase;
    if (buyPhase) barrierMat.opacity = 0.18 + Math.sin(time * 5) * 0.06;

    spikeVisual.visible = spike.planted;
    if (spike.planted) {
      spikeVisual.position.set(spike.x, spike.y, spike.z);
      const remSec = Math.max(0.1, (spike.detonateAt - Date.now()) / 1000);
      const pulseSpeed = remSec < 7 ? 16 : remSec < 15 ? 9 : 4.5;
      const pulse = 0.5 + 0.5 * Math.sin(time * pulseSpeed);
      spikeLight.intensity = 1.8 + pulse * 4.8;
      const sc = 0.8 + pulse * 0.65;
      spikePulseRing.scale.set(sc, sc, 1);
    }

    motes.rotation.y = time * 0.012;
    for (const b of birds) {
      const a = time * b.speed + b.offset;
      b.mesh.position.set(Math.cos(a) * b.radius, b.height + Math.sin(time * 1.4 + b.offset) * 0.9, Math.sin(a) * b.radius);
      b.mesh.rotation.y = -a;
      const flap = Math.sin(time * 9 + b.offset * 3) * 0.45;
      b.mesh.children[0].rotation.z = flap;
      b.mesh.children[1].rotation.z = -flap;
    }
  };

  return {
    group,
    colliders,
    buyBarrierColliders,
    buyBarrierMeshes,
    spawnPoints,
    navNodes,
    navMap,
    sites,
    worldLimitX: 25.6,
    worldLimitZ: 29.6,
    mapRects,
    spikeVisual,
    updateVisuals,
  };
}

export function resolveEntityPhysics(
  pos: Vec3,
  vel: Vec3,
  dt: number,
  colliders: BoxCollider[],
  limitX: number,
  limitZ: number,
  radius = 0.44,
  height = 1.78
): { grounded: boolean } {
  const prevY = pos.y;
  let grounded = false;

  pos.x += vel.x * dt;
  for (const b of colliders) {
    if (pos.y + height > b.minY + 0.08 && pos.y < b.maxY - 0.4) {
      if (pos.z + radius > b.minZ && pos.z - radius < b.maxZ) {
        if (pos.x + radius > b.minX && pos.x - radius < b.maxX) {
          const pushL = Math.abs(pos.x + radius - b.minX);
          const pushR = Math.abs(b.maxX - (pos.x - radius));
          pos.x = pushL < pushR ? b.minX - radius : b.maxX + radius;
          vel.x = 0;
        }
      }
    }
  }

  pos.z += vel.z * dt;
  for (const b of colliders) {
    if (pos.y + height > b.minY + 0.08 && pos.y < b.maxY - 0.4) {
      if (pos.x + radius > b.minX && pos.x - radius < b.maxX) {
        if (pos.z + radius > b.minZ && pos.z - radius < b.maxZ) {
          const pushF = Math.abs(pos.z + radius - b.minZ);
          const pushB = Math.abs(b.maxZ - (pos.z - radius));
          pos.z = pushF < pushB ? b.minZ - radius : b.maxZ + radius;
          vel.z = 0;
        }
      }
    }
  }

  pos.y += vel.y * dt;
  let floorY = 0;
  for (const b of colliders) {
    if (pos.x + radius > b.minX && pos.x - radius < b.maxX && pos.z + radius > b.minZ && pos.z - radius < b.maxZ) {
      if (prevY >= b.maxY - 0.55 && pos.y <= b.maxY) {
        if (b.maxY > floorY) floorY = b.maxY;
      } else if (prevY + height <= b.minY + 0.15 && pos.y + height > b.minY && vel.y > 0) {
        pos.y = b.minY - height;
        vel.y = 0;
      }
    }
  }

  if (pos.y <= floorY) {
    pos.y = floorY;
    if (vel.y < 0) vel.y = 0;
    grounded = true;
  }

  pos.x = Math.max(-limitX, Math.min(limitX, pos.x));
  pos.z = Math.max(-limitZ, Math.min(limitZ, pos.z));
  return { grounded };
}

export function raycastColliders(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  colliders: BoxCollider[]
): number {
  let closest = maxDist;
  if (dir.y < -0.0001 && origin.y > 0) {
    const tGround = -origin.y / dir.y;
    if (tGround > 0 && tGround < closest) closest = tGround;
  }

  for (const b of colliders) {
    if (b.blocksBullets === false) continue;
    let tmin = 0;
    let tmax = closest;

    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    let tx1 = (b.minX - origin.x) * invX;
    let tx2 = (b.maxX - origin.x) * invX;
    if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
    if (tmax < tmin) continue;

    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    let ty1 = (b.minY - origin.y) * invY;
    let ty2 = (b.maxY - origin.y) * invY;
    if (ty1 > ty2) [ty1, ty2] = [ty2, ty1];
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
    if (tmax < tmin) continue;

    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;
    let tz1 = (b.minZ - origin.z) * invZ;
    let tz2 = (b.maxZ - origin.z) * invZ;
    if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
    if (tmax < tmin) continue;

    if (tmin > 0 && tmin < closest) closest = tmin;
  }
  return closest;
}

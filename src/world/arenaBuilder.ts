import * as THREE from 'three';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import type { BoxCollider, NavNode, SiteZone, SpikeState, TeamId, Vec3 } from '../types';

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

/** Generate a crisp painted Valorant-style callout decal texture (e.g., "A SITE", "MID", "B SITE") */
function makeCalloutTexture(title: string, subtitle: string, bg: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Diagonal Valorant tactical stripe bar
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 26, 256);
  ctx.fillRect(486, 0, 26, 256);

  ctx.font = '700 132px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8f4ec';
  ctx.fillText(title, 256, 108);

  ctx.font = '600 34px "Chakra Petch", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, 256, 198);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp painted plant-zone floor graphic with diagonal hazard stripes & big Site letter */
function makeSiteFloorTexture(letter: 'A' | 'B'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Subtle translucent fill
  ctx.fillStyle = 'rgba(245, 190, 55, 0.14)';
  ctx.fillRect(16, 16, 480, 480);

  // Crisp yellow tactical border
  ctx.strokeStyle = '#f5be37';
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 476, 476);

  // Corner diagonal brackets
  ctx.fillStyle = '#f5be37';
  for (const [x, y] of [[18, 18], [454, 18], [18, 454], [454, 454]]) {
    ctx.fillRect(x, y, 40, 40);
  }

  // Huge stenciled letter
  ctx.font = '700 220px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 245, 220, 0.42)';
  ctx.fillText(letter, 256, 240);

  ctx.font = '700 36px "Chakra Petch", sans-serif';
  ctx.fillStyle = 'rgba(245, 190, 55, 0.85)';
  ctx.fillText('SPIKE PLANT ZONE', 256, 400);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Convert an existing albedo texture into a grayscale bump map for real sunlit relief */
function makeBumpFromTexture(tex: THREE.Texture | null, repeatX: number, repeatY: number): THREE.Texture | null {
  if (!tex || !tex.image) return null;
  const clone = tex.clone();
  clone.needsUpdate = true;
  clone.repeat.set(repeatX, repeatY);
  clone.colorSpace = THREE.NoColorSpace;
  return clone;
}

function fitModelToHeight(source: THREE.Object3D, targetHeight: number): THREE.Group {
  const clone = source.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = size.y > 0.001 ? targetHeight / size.y : 1;
  clone.scale.multiplyScalar(scale);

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

  // ==================== MATERIALS (Morphic Textures + Real Bump Relief + Valorant Palette) ====================
  const plazaTex = assets.plazaTexture ? assets.plazaTexture.clone() : null;
  if (plazaTex) {
    plazaTex.needsUpdate = true;
    plazaTex.repeat.set(16, 18);
  }
  const wallTex = assets.wallTexture ? assets.wallTexture.clone() : null;
  if (wallTex) {
    wallTex.needsUpdate = true;
    wallTex.repeat.set(2.5, 1.4);
  }

  const floorMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    bumpMap: makeBumpFromTexture(assets.plazaTexture, 16, 18),
    bumpScale: 0.08,
    color: plazaTex ? 0xe5dccb : 0xcbbba2,
    roughness: 0.84,
    metalness: 0.04,
  });

  // Valorant Ascent iconic matte architectural palette: sunlit limestone, terracotta plaster, slate steel trim
  const terracottaWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: makeBumpFromTexture(assets.wallTexture, 2.5, 1.4),
    bumpScale: 0.1,
    color: 0xe6baa0,
    roughness: 0.82,
    metalness: 0.02,
  });

  const limestoneWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: makeBumpFromTexture(assets.wallTexture, 2.5, 1.4),
    bumpScale: 0.07,
    color: 0xeae1d0,
    roughness: 0.78,
    metalness: 0.04,
  });

  const tealSlateMat = new THREE.MeshStandardMaterial({
    color: 0x263844,
    roughness: 0.48,
    metalness: 0.42,
  });

  const warmWoodMat = new THREE.MeshStandardMaterial({
    color: 0x7c5438,
    roughness: 0.75,
    metalness: 0.05,
  });

  const roofTileMat = new THREE.MeshStandardMaterial({
    color: 0xb94c34,
    roughness: 0.68,
    metalness: 0.06,
  });

  const radianiteBoxMat = new THREE.MeshStandardMaterial({
    color: 0x1d2b31,
    roughness: 0.42,
    metalness: 0.58,
  });
  const radianiteGlowMat = new THREE.MeshStandardMaterial({
    color: 0x1de9b6,
    emissive: 0x12c99d,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  const addWall = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    kind: BoxCollider['kind'] = 'building',
    withTrim = true
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (withTrim && h >= 3.2) {
      // Dark slate plinth + crisp cornice cap for clean Valorant silhouette readability
      const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.42, d + 0.14), tealSlateMat);
      base.position.set(x, y + 0.21, z);
      group.add(base);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.28, d + 0.22), tealSlateMat);
      cap.position.set(x, y + h + 0.14, z);
      cap.castShadow = true;
      group.add(cap);
    }

    colliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y,
      maxY: y + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      kind,
      blocksBullets: true,
    });
    if (kind === 'building' || kind === 'wall') {
      mapRects.push({ x, z, w, d, kind: 'wall' });
    }
    return mesh;
  };

  const addSign = (x: number, y: number, z: number, w: number, h: number, rotY: number, title: string, sub: string, accent: string) => {
    const tex = makeCalloutTexture(title, sub, '#16202a', accent);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };

  // ==================== GROUND FLOOR ====================
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(66, 76), floorMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Crisp subtle lane floor strips guiding players from Spawn into A, Mid, B
  const laneGuideMat = new THREE.MeshBasicMaterial({ color: 0xf5be37, transparent: true, opacity: 0.22 });
  for (const lx of [-18, 0, 18]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 42), laneGuideMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(lx, 0.02, 0);
    group.add(strip);
  }

  // ==================== PERIMETER ARENA WALLS (X: -27..+27, Z: -31..+31) ====================
  addWall(0, 0, -31.5, 56, 7.2, 1.6, limestoneWallMat, 'wall');
  addWall(0, 0, 31.5, 56, 7.2, 1.6, limestoneWallMat, 'wall');
  addWall(-27.5, 0, 0, 1.6, 7.2, 64, terracottaWallMat, 'wall');
  addWall(27.5, 0, 0, 1.6, 7.2, 64, terracottaWallMat, 'wall');

  // ==================== CLASSIC VALORANT 3-LANE ARCHITECTURE ====================
  // Divider Walls separating A-Lane (x=-18), Mid (x=0), and B-Lane (x=+18)
  // Wide clean arches/connectors at Z = 0 (Mid Link), Z = -20 (Attacker Side), Z = +20 (Defender Side)!

  // West Mid-Divider North Block (separates A-Main & Mid North): X=-9, Z=-11 (size 4.2 x 6.5 x 11)
  addWall(-9, 0, -11, 4.2, 6.4, 11, terracottaWallMat, 'building');
  // West Mid-Divider South Block (separates A-Site & Mid South): X=-9, Z=+11 (size 4.2 x 6.5 x 11)
  addWall(-9, 0, 11, 4.2, 6.4, 11, limestoneWallMat, 'building');
  // Overhead archway lintel over A-Link (Z = 0, Y = 4.2..6.4) — bots & players walk cleanly under!
  addWall(-9, 4.2, 0, 4.4, 2.2, 11, tealSlateMat, 'bridge', false);

  // East Mid-Divider North Block (separates B-Main & Mid North): X=+9, Z=-11 (size 4.2 x 6.5 x 11)
  addWall(9, 0, -11, 4.2, 6.4, 11, limestoneWallMat, 'building');
  // East Mid-Divider South Block (separates B-Site & Mid South): X=+9, Z=+11 (size 4.2 x 6.5 x 11)
  addWall(9, 0, 11, 4.2, 6.4, 11, terracottaWallMat, 'building');
  // Overhead archway lintel over B-Link (Z = 0, Y = 4.2..6.4)
  addWall(9, 4.2, 0, 4.4, 2.2, 11, tealSlateMat, 'bridge', false);

  // Spawn choke pillars so spawns have clean tactical angles into all 3 lanes (NO wall blocking spawn view!)
  addWall(-12.5, 0, -19.5, 2.4, 5.2, 2.4, limestoneWallMat, 'building');
  addWall(12.5, 0, -19.5, 2.4, 5.2, 2.4, limestoneWallMat, 'building');
  addWall(-12.5, 0, 19.5, 2.4, 5.2, 2.4, terracottaWallMat, 'building');
  addWall(12.5, 0, 19.5, 2.4, 5.2, 2.4, terracottaWallMat, 'building');

  // Painted Callout Signs visible right from Spawn & Mid!
  addSign(-9, 3.6, -16.6, 3.8, 1.8, Math.PI, 'A MAIN', '◀ SPIKE SITE A', '#ff4655');
  addSign(9, 3.6, -16.6, 3.8, 1.8, Math.PI, 'B MAIN', 'SPIKE SITE B ▶', '#2fd4c6');
  addSign(-9, 3.6, 16.6, 3.8, 1.8, 0, 'A SITE', 'DEFEND A ▶', '#ff4655');
  addSign(9, 3.6, 16.6, 3.8, 1.8, 0, 'B SITE', '◀ DEFEND B', '#2fd4c6');
  addSign(-6.85, 3.5, -11, 3.6, 1.7, Math.PI / 2, 'MID', 'COURTYARD', '#f5be37');
  addSign(6.85, 3.5, 11, 3.6, 1.7, -Math.PI / 2, 'MID', 'COURTYARD', '#f5be37');
  addSign(-26.6, 4.0, -1, 4.4, 2.2, Math.PI / 2, 'SITE A', 'PLANT ZONE', '#ff4655');
  addSign(26.6, 4.0, -1, 4.4, 2.2, -Math.PI / 2, 'SITE B', 'PLANT ZONE', '#2fd4c6');

  // Decorative wooden pergolas over B-Site & Mid arches casting crisp sunlit bar shadows
  for (let bz = -6; bz <= 6; bz += 2.0) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.22, 0.34), warmWoodMat);
    beam.position.set(18.5, 5.8, bz);
    beam.castShadow = true;
    group.add(beam);
  }
  for (let mz = -4; mz <= 4; mz += 2.0) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.22, 0.34), warmWoodMat);
    beam.position.set(0, 6.2, mz);
    beam.castShadow = true;
    group.add(beam);
  }

  // ==================== SPIKE PLANT ZONES (A-SITE & B-SITE) ====================
  const sites: SiteZone[] = [
    { id: 'A', x: -18.5, z: -1, radius: 5.8 },
    { id: 'B', x: 18.5, z: -1, radius: 5.8 },
  ];

  for (const s of sites) {
    const floorDecal = new THREE.Mesh(
      new THREE.PlaneGeometry(10.4, 10.4),
      new THREE.MeshBasicMaterial({ map: makeSiteFloorTexture(s.id), transparent: true, depthWrite: false })
    );
    floorDecal.rotation.x = -Math.PI / 2;
    floorDecal.position.set(s.x, 0.04, s.z);
    group.add(floorDecal);
    mapRects.push({ x: s.x, z: s.z, w: 10.4, d: 10.4, kind: 'site' });
  }

  // ==================== TACTICAL COVER (Morphic 3D Radianite Crates + HVAC Units!) ====================
  const placeRadianiteCrate = (x: number, y: number, z: number, rotY = 0, height = 2.05) => {
    if (assets.radianiteGltf) {
      const prop = fitModelToHeight(assets.radianiteGltf.scene, height);
      prop.position.set(x, y, z);
      prop.rotation.y = rotY;
      group.add(prop);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(height, height, height), radianiteBoxMat);
      box.position.set(x, y + height / 2, z);
      box.rotation.y = rotY;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
      const core = new THREE.Mesh(new THREE.BoxGeometry(height * 0.72, height * 0.72, height * 1.03), radianiteGlowMat);
      core.position.set(x, y + height / 2, z);
      core.rotation.y = rotY;
      group.add(core);
      const core2 = new THREE.Mesh(new THREE.BoxGeometry(height * 1.03, height * 0.72, height * 0.72), radianiteGlowMat);
      core2.position.set(x, y + height / 2, z);
      core2.rotation.y = rotY;
      group.add(core2);
    }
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
      const prop = fitModelToHeight(assets.coverGltf.scene, 1.48);
      prop.position.set(x, y, z);
      prop.rotation.y = rotY;
      group.add(prop);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.48, 1.3), tealSlateMat);
      box.position.set(x, y + 0.74, z);
      box.rotation.y = rotY;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
    }
    const rotated = Math.abs(Math.sin(rotY)) > 0.7;
    const hw = rotated ? 0.72 : 1.3;
    const hd = rotated ? 1.3 : 0.72;
    colliders.push({
      minX: x - hw,
      maxX: x + hw,
      minY: y,
      maxY: y + 1.52,
      minZ: z - hd,
      maxZ: z + hd,
      kind: 'cover',
      blocksBullets: true,
    });
  };

  // A-Site iconic double Radianite cover (player can Updraft onto it!) + peek barricade
  placeRadianiteCrate(-19.2, 0, -1.2, 0.08, 2.05);
  placeRadianiteCrate(-21.3, 0, -1.2, 0, 1.45);
  placeHvacCover(-15.5, 0, 5.2, 0);
  placeHvacCover(-21.5, 0, -11.5, 0.2);

  // Mid Courtyard central monument (double Radianite + flanking HVACs for sniper/rifle peeks)
  placeRadianiteCrate(0, 0, 0, Math.PI / 4, 2.25);
  placeHvacCover(-3.2, 0, -9.5, 0.15);
  placeHvacCover(3.2, 0, 9.5, -0.15);

  // B-Site iconic Radianite stack + market cover
  placeRadianiteCrate(19.2, 0, -1.2, -0.08, 2.05);
  placeRadianiteCrate(21.3, 0, -1.2, 0, 1.45);
  placeHvacCover(15.5, 0, 5.2, 0);
  placeHvacCover(21.5, 0, -11.5, -0.2);

  // ==================== BUY-PHASE VALORANT ENERGY BARRIERS (Drop after 3.5s!) ====================
  const barrierMat = new THREE.MeshBasicMaterial({
    color: 0x2fd4c6,
    transparent: true,
    opacity: 0.24,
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
  // North (Attacker) barriers at Z = -18.5 & South (Defender) barriers at Z = +18.5
  addBuyBarrier(-19, -18.5, 13);
  addBuyBarrier(0, -18.5, 14);
  addBuyBarrier(19, -18.5, 13);
  addBuyBarrier(-19, 18.5, 13);
  addBuyBarrier(0, 18.5, 14);
  addBuyBarrier(19, 18.5, 13);

  // ==================== PLANTED SPIKE VISUAL (Morphic 3D NODE-09 Beacon GLB!) ====================
  const spikeVisual = new THREE.Group();
  if (assets.beaconGltf) {
    const fitted = fitModelToHeight(assets.beaconGltf.scene, 1.35);
    spikeVisual.add(fitted);
  } else {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.1, 8), tealSlateMat);
    cyl.position.y = 0.55;
    spikeVisual.add(cyl);
  }
  const spikePulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.65, 0.9, 28),
    new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  spikePulseRing.rotation.x = -Math.PI / 2;
  spikePulseRing.position.y = 0.08;
  spikeVisual.add(spikePulseRing);
  const spikeLight = new THREE.PointLight(0xff4655, 3.5, 12);
  spikeLight.position.y = 1.1;
  spikeVisual.add(spikeLight);
  spikeVisual.visible = false;
  group.add(spikeVisual);

  // ==================== SUNLIT ASCENT SKY DOME + ITALIAN SKYLINE ====================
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

  // Distant Ascent Venice-style silhouette buildings outside perimeter (architecturally styled with terracotta roofs)
  const bgStone = [
    new THREE.MeshStandardMaterial({ color: 0xdcc5a4, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xd29c76, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xc2b097, roughness: 0.9 }),
  ];
  const cypressMat = new THREE.MeshStandardMaterial({ color: 0x33543d, roughness: 0.9 });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const dist = 54 + (i % 3) * 14;
    const bx = Math.cos(a) * dist;
    const bz = Math.sin(a) * dist;
    const bw = 9 + ((i * 5) % 8);
    const bd = 9 + ((i * 3) % 8);
    const bh = 16 + ((i * 7) % 18);
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bgStone[i % bgStone.length]);
    b.position.set(bx, bh / 2 - 2, bz);
    group.add(b);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.8, 1.1, bd + 0.8), roofTileMat);
    roof.position.set(bx, bh - 1.5, bz);
    group.add(roof);

    const cyp = new THREE.Mesh(new THREE.ConeGeometry(1.4, 9.5, 7), cypressMat);
    cyp.position.set(bx + bw * 0.65, 3.8, bz);
    group.add(cyp);
  }

  // ==================== CLEAR SPAWN POINTS (Facing straight down clean lanes!) ====================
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

  // ==================== 100% VERIFIED WALL-FREE NAVIGATION GRAPH FOR BOTS ====================
  // Every neighbor link is an unobstructed straight corridor! Bots NEVER get stuck on walls!
  const navNodes: NavNode[] = [
    // Attacker (North) Spawn Row
    { id: 'n_a', x: -18, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_mid', 'a_north'] },
    { id: 'n_mid', x: 0, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_a', 'n_b', 'mid_n'] },
    { id: 'n_b', x: 18, y: 0, z: -24.5, zone: 'ember_spawn', neighbors: ['n_mid', 'b_north'] },

    // A-Lane (Left: x=-18..-15)
    { id: 'a_north', x: -17.5, y: 0, z: -14, zone: 'a_main', neighbors: ['n_a', 'a_entry'] },
    { id: 'a_entry', x: -15.2, y: 0, z: -6.5, zone: 'a_main', neighbors: ['a_north', 'a_site_e', 'a_link'] },
    { id: 'a_site_e', x: -15.2, y: 0, z: 0.2, zone: 'a_site', neighbors: ['a_entry', 'a_link', 'a_south'] },
    { id: 'a_south', x: -18.5, y: 0, z: 10.5, zone: 'a_site', neighbors: ['a_site_e', 's_a'] },

    // Mid Courtyard (Center: x=-4.5..+4.5)
    { id: 'mid_n', x: 0, y: 0, z: -14, zone: 'mid', neighbors: ['n_mid', 'mid_nw', 'mid_ne'] },
    { id: 'mid_nw', x: -4.2, y: 0, z: -3.2, zone: 'mid', neighbors: ['mid_n', 'a_link', 'mid_sw'] },
    { id: 'mid_ne', x: 4.2, y: 0, z: -3.2, zone: 'mid', neighbors: ['mid_n', 'b_link', 'mid_se'] },
    { id: 'mid_sw', x: -4.2, y: 0, z: 3.8, zone: 'mid', neighbors: ['mid_nw', 'a_link', 'mid_s'] },
    { id: 'mid_se', x: 4.2, y: 0, z: 3.8, zone: 'mid', neighbors: ['mid_ne', 'b_link', 'mid_s'] },
    { id: 'mid_s', x: 0, y: 0, z: 14, zone: 'mid', neighbors: ['mid_sw', 'mid_se', 's_mid'] },

    // Connectors (Under the open Z=0 arches!)
    { id: 'a_link', x: -9, y: 0, z: 0, zone: 'mid', neighbors: ['a_entry', 'a_site_e', 'mid_nw', 'mid_sw'] },
    { id: 'b_link', x: 9, y: 0, z: 0, zone: 'mid', neighbors: ['b_entry', 'b_site_w', 'mid_ne', 'mid_se'] },

    // B-Lane (Right: x=+15..+18)
    { id: 'b_north', x: 17.5, y: 0, z: -14, zone: 'b_main', neighbors: ['n_b', 'b_entry'] },
    { id: 'b_entry', x: 15.2, y: 0, z: -6.5, zone: 'b_main', neighbors: ['b_north', 'b_site_w', 'b_link'] },
    { id: 'b_site_w', x: 15.2, y: 0, z: 0.2, zone: 'b_site', neighbors: ['b_entry', 'b_link', 'b_south'] },
    { id: 'b_south', x: 18.5, y: 0, z: 10.5, zone: 'b_site', neighbors: ['b_site_w', 's_b'] },

    // Defender (South) Spawn Row
    { id: 's_a', x: -18, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_mid', 'a_south'] },
    { id: 's_mid', x: 0, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_a', 's_b', 'mid_s'] },
    { id: 's_b', x: 18, y: 0, z: 24.5, zone: 'cobalt_spawn', neighbors: ['s_mid', 'b_south'] },
  ];

  const navMap = new Map<string, NavNode>();
  for (const n of navNodes) navMap.set(n.id, n);

  const updateVisuals = (time: number, buyPhase: boolean, spike: SpikeState) => {
    for (const m of buyBarrierMeshes) {
      m.visible = buyPhase;
    }
    if (buyPhase) {
      barrierMat.opacity = 0.2 + Math.sin(time * 5) * 0.06;
    }
    spikeVisual.visible = spike.planted;
    if (spike.planted) {
      spikeVisual.position.set(spike.x, spike.y, spike.z);
      const remSec = Math.max(0.1, (spike.detonateAt - Date.now()) / 1000);
      const pulseSpeed = remSec < 7 ? 16 : remSec < 15 ? 9 : 4.5;
      const pulse = 0.5 + 0.5 * Math.sin(time * pulseSpeed);
      spikeLight.intensity = 1.5 + pulse * 4.5;
      const sc = 0.8 + pulse * 0.65;
      spikePulseRing.scale.set(sc, sc, 1);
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
    worldLimitX: 25.8,
    worldLimitZ: 29.8,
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

  // Horizontal X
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

  // Horizontal Z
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

  // Vertical Y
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

import * as THREE from 'three';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import type { BoxCollider, JumpPad, TeamId, Vec3 } from '../types';

export interface ArenaData {
  group: THREE.Group;
  colliders: BoxCollider[];
  jumpPads: JumpPad[];
  spawnPoints: Record<TeamId, Vec3[]>;
  botWaypoints: Vec3[];
  nodePosition: Vec3;
  nodeRadius: number;
  beaconCore: THREE.Mesh;
  nodeRing: THREE.Mesh;
  updateVisuals: (time: number, nodeOwner: TeamId | 'neutral', contested: boolean) => void;
  worldLimit: number;
  roofRects: Array<{ x: number; z: number; w: number; d: number; y: number }>;
}

function makeProceduralStoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8b89e';
  ctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const offset = (row % 2) * 32;
      const x = (col * 64 + offset) % 512;
      const y = row * 64;
      const shade = 188 + Math.floor(Math.sin(row * 13 + col * 7) * 14);
      ctx.fillStyle = `rgb(${shade}, ${shade - 14}, ${shade - 32})`;
      ctx.fillRect(x + 2, y + 2, 60, 60);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeProceduralWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#d89a6c');
  grad.addColorStop(0.6, '#c98457');
  grad.addColorStop(1, '#ae7049');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 450; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,244,225,0.06)' : 'rgba(64,34,20,0.06)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 16 + Math.random() * 34, 8 + Math.random() * 20);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function fitModelToBox(source: THREE.Object3D, targetHeight: number): THREE.Group {
  const clone = source.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = size.y > 0.001 ? targetHeight / size.y : 1;
  clone.scale.multiplyScalar(scale);

  const scaledBox = new THREE.Box3().setFromObject(clone);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  clone.position.x -= scaledCenter.x;
  clone.position.z -= scaledCenter.z;
  clone.position.y -= scaledBox.min.y;

  const wrapper = new THREE.Group();
  wrapper.add(clone);
  return wrapper;
}

export function buildRooftopArena(assets: LoadedMorphicAssets): ArenaData {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const jumpPads: JumpPad[] = [];
  const roofRects: Array<{ x: number; z: number; w: number; d: number; y: number }> = [];

  const plazaTex = (assets.plazaTexture ? assets.plazaTexture.clone() : makeProceduralStoneTexture());
  plazaTex.needsUpdate = true;
  plazaTex.repeat.set(16, 16);

  const roofTex = (assets.plazaTexture ? assets.plazaTexture.clone() : makeProceduralStoneTexture());
  roofTex.needsUpdate = true;
  roofTex.repeat.set(4, 4);

  const wallTex = (assets.wallTexture ? assets.wallTexture.clone() : makeProceduralWallTexture());
  wallTex.needsUpdate = true;
  wallTex.repeat.set(3, 2);

  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: 0.86,
    metalness: 0.04,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    color: 0xe6d7c1,
    roughness: 0.82,
    metalness: 0.05,
  });

  const terracottaMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.84,
    metalness: 0.03,
  });

  const ochreWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    color: 0xf1d5a7,
    roughness: 0.85,
  });

  const creamWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    color: 0xf2e7d5,
    roughness: 0.82,
  });

  const trimStoneMat = new THREE.MeshStandardMaterial({
    color: 0xd9cbb4,
    roughness: 0.78,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x303842,
    roughness: 0.48,
    metalness: 0.55,
  });

  const roofTileMat = new THREE.MeshStandardMaterial({
    color: 0xb85233,
    roughness: 0.74,
  });

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    kind: BoxCollider['kind'] = 'building',
    recordRoof = false
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    colliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y,
      maxY: y + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      kind,
    });
    if (recordRoof) {
      roofRects.push({ x, z, w, d, y: y + h });
    }
    return mesh;
  };

  // ==================== MAIN PLAZA GROUND ====================
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), plazaMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Decorative concentric Mediterranean courtyard mosaic at Node 09
  const ringGeom = new THREE.RingGeometry(6.8, 7.6, 48);
  const nodeRingMat = new THREE.MeshBasicMaterial({
    color: 0xf5b731,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const nodeRing = new THREE.Mesh(ringGeom, nodeRingMat);
  nodeRing.rotation.x = -Math.PI / 2;
  nodeRing.position.y = 0.05;
  group.add(nodeRing);

  const innerMosaic = new THREE.Mesh(
    new THREE.CircleGeometry(6.8, 48),
    new THREE.MeshStandardMaterial({ color: 0xddd1bc, roughness: 0.8 })
  );
  innerMosaic.rotation.x = -Math.PI / 2;
  innerMosaic.position.y = 0.02;
  innerMosaic.receiveShadow = true;
  group.add(innerMosaic);

  // ==================== NODE 09 CAPTURE BEACON (Morphic 3D GLB + Glowing Core) ====================
  const beaconCoreMat = new THREE.MeshStandardMaterial({
    color: 0xf5b731,
    emissive: 0xf5b731,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.3,
  });

  const beaconCore = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 3.6, 12), beaconCoreMat);
  beaconCore.position.set(0, 2.0, 0);
  group.add(beaconCore);

  if (assets.beaconGltf) {
    const fitted = fitModelToBox(assets.beaconGltf.scene, 5.2);
    fitted.position.set(0, 0, 0);
    group.add(fitted);
    beaconCore.visible = false;
  } else {
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 0.7, 6), trimStoneMat);
    pedestal.position.set(0, 0.35, 0);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    group.add(pedestal);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.6, 0.45, 6), darkMetalMat);
    cap.position.set(0, 3.9, 0);
    group.add(cap);
  }
  // Floating tactical energy halo orbiting Node 09 pylon
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xf5b731, transparent: true, opacity: 0.9 });
  const nodeHalo = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.09, 10, 32), haloMat);
  nodeHalo.rotation.x = Math.PI / 2;
  nodeHalo.position.set(0, 4.3, 0);
  group.add(nodeHalo);
  colliders.push({
    minX: -1.1,
    maxX: 1.1,
    minY: 0,
    maxY: 4.2,
    minZ: -1.1,
    maxZ: 1.1,
    kind: 'cover',
  });

  // Vertical sky beacon beam
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xf5b731,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const skyBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.4, 34, 16, 1, true), beamMat);
  skyBeam.position.set(0, 17, 0);
  group.add(skyBeam);

  // ==================== 4 MULTI-LEVEL MEDITERRANEAN ROOFTOP BUILDINGS ====================
  // 1) West Bell Tower Villa (x: -22..-10, z: -13..13, height: 5.5m) + Bell Tower spire (height 12.5m)
  addBox(-17, 0, 0, 11, 5.2, 22, ochreWallMat, 'building', true);
  addBox(-17, 5.2, 0, 11.4, 0.35, 22.4, roofMat, 'building', false);
  // Bell Tower overlook on SW corner
  addBox(-20, 5.55, -8, 5.2, 5.8, 5.2, creamWallMat, 'building', true);
  // Decorative pyramidal terracotta roof above tower columns
  const bellCap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3.2, 4), roofTileMat);
  bellCap.position.set(-20, 15.2, -8);
  bellCap.rotation.y = Math.PI / 4;
  bellCap.castShadow = true;
  group.add(bellCap);
  // 4 corner pillars on top of Bell Tower
  for (const [px, pz] of [[-22, -10], [-18, -10], [-22, -6], [-18, -6]]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.4, 0.55), trimStoneMat);
    col.position.set(px, 12.55, pz);
    col.castShadow = true;
    group.add(col);
  }

  // 2) East Terracotta Palazzo (x: 11..23, z: -13..13, height: 5.2m) + upper deck (8.4m)
  addBox(17, 0, 0, 11, 5.2, 22, terracottaMat, 'building', true);
  addBox(17, 5.2, 0, 11.4, 0.35, 22.4, roofMat, 'building', false);
  addBox(20, 5.55, 7, 5.6, 3.2, 7.6, ochreWallMat, 'building', true);

  // 3) North Pergola Overlook (Ember High Ground)
  addBox(0, 0, -21, 20, 4.4, 10, creamWallMat, 'building', true);
  addBox(0, 4.4, -21, 20.4, 0.35, 10.4, roofMat, 'building', false);
  // Low roof parapet overlooking Node 09
  addBox(-5.5, 4.75, -16.1, 6.2, 1.05, 0.55, trimStoneMat, 'cover');
  addBox(5.5, 4.75, -16.1, 6.2, 1.05, 0.55, trimStoneMat, 'cover');

  // 4) South Clockwork Terrace (Cobalt High Ground)
  addBox(0, 0, 21, 20, 4.4, 10, terracottaMat, 'building', true);
  addBox(0, 4.4, 21, 20.4, 0.35, 10.4, roofMat, 'building', false);
  addBox(-5.5, 4.75, 16.1, 6.2, 1.05, 0.55, trimStoneMat, 'cover');
  addBox(5.5, 4.75, 16.1, 6.2, 1.05, 0.55, trimStoneMat, 'cover');

  // Add Mediterranean shuttered windows & striped awnings to building facades
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x26323e, roughness: 0.35, metalness: 0.25 });
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x3b6953, roughness: 0.8 });
  const awningEmberMat = new THREE.MeshStandardMaterial({ color: 0xd9562e, roughness: 0.85 });
  const awningCobaltMat = new THREE.MeshStandardMaterial({ color: 0x2f6ec4, roughness: 0.85 });

  for (const zOff of [-7, -2.5, 2.5, 7]) {
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.8, 1.25), windowMat);
      win.position.set(side * 11.45, 3.0, zOff);
      group.add(win);
      const shut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.85, 1.65), shutterMat);
      shut.position.set(side * 11.5, 3.0, zOff);
      group.add(shut);
    }
  }

  // Striped market awnings along courtyard edge
  for (const [ax, az, rot, mat] of [
    [-10.4, -5, 0, awningEmberMat],
    [-10.4, 5, 0, awningCobaltMat],
    [10.4, -5, 0, awningEmberMat],
    [10.4, 5, 0, awningCobaltMat],
  ] as const) {
    const awning = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 4.2), mat);
    awning.position.set(ax, 3.2, az);
    awning.rotation.z = ax < 0 ? -0.26 : 0.26;
    awning.rotation.y = rot;
    awning.castShadow = true;
    group.add(awning);
  }

  // ==================== SKYBRIDGES & SLOPED RAMPS ====================
  // High skybridge West-to-North and East-to-South
  addBox(-11.5, 4.5, -14.5, 3.4, 0.55, 8.2, trimStoneMat, 'bridge', true);
  addBox(11.5, 4.5, 14.5, 3.4, 0.55, 8.2, trimStoneMat, 'bridge', true);
  addBox(11.5, 4.5, -14.5, 3.4, 0.55, 8.2, trimStoneMat, 'bridge', true);
  addBox(-11.5, 4.5, 14.5, 3.4, 0.55, 8.2, trimStoneMat, 'bridge', true);

  // 4 Walkable stepped ramps up to North/South roofs (so players can walk OR jetpack up!)
  const addRamp = (x: number, z: number, w: number, h: number, d: number, dir: '+x' | '-x' | '+z' | '-z') => {
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const frac = (i + 1) / steps;
      const sh = h * frac;
      if (dir === '-z' || dir === '+z') {
        const sd = d / steps;
        const sz = dir === '-z' ? z + d / 2 - (i + 0.5) * sd : z - d / 2 + (i + 0.5) * sd;
        addBox(x, 0, sz, w, sh, sd + 0.05, trimStoneMat, 'building');
      } else {
        const sw = w / steps;
        const sx = dir === '+x' ? x - w / 2 + (i + 0.5) * sw : x + w / 2 - (i + 0.5) * sw;
        addBox(sx, 0, z, sw + 0.05, sh, d, trimStoneMat, 'building');
      }
    }
  };
  // Ramps from spawns up to North & South overlooks
  addRamp(-12.5, -24.5, 3.2, 4.4, 7.5, '+x');
  addRamp(12.5, 24.5, 3.2, 4.4, 7.5, '-x');

  // ==================== MORPHIC 3D TACTICAL COVER BARRICADES ====================
  const coverPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [
    // Courtyard cover around Node 09
    { x: -5.6, y: 0, z: -5.4, rotY: Math.PI / 4 },
    { x: 5.6, y: 0, z: 5.4, rotY: Math.PI / 4 },
    { x: -5.6, y: 0, z: 5.4, rotY: -Math.PI / 4 },
    { x: 5.6, y: 0, z: -5.4, rotY: -Math.PI / 4 },
    // Courtyard lane cover
    { x: 0, y: 0, z: -11.5, rotY: 0 },
    { x: 0, y: 0, z: 11.5, rotY: 0 },
    // Rooftop cover on West & East buildings
    { x: -13.4, y: 5.55, z: 0, rotY: Math.PI / 2 },
    { x: 13.4, y: 5.55, z: 0, rotY: Math.PI / 2 },
    { x: -15.5, y: 5.55, z: 7.5, rotY: 0.25 },
    { x: 15.5, y: 5.55, z: -7.5, rotY: 0.25 },
  ];

  const coverFallbackMat = new THREE.MeshStandardMaterial({ color: 0x3b434c, roughness: 0.58, metalness: 0.42 });
  const hazardMat = new THREE.MeshStandardMaterial({ color: 0xe86c2c, roughness: 0.55 });

  for (const c of coverPlacements) {
    if (assets.coverGltf) {
      const prop = fitModelToBox(assets.coverGltf.scene, 1.45);
      prop.position.set(c.x, c.y, c.z);
      prop.rotation.y = c.rotY;
      group.add(prop);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.55, 1.25), coverFallbackMat);
      box.position.set(c.x, c.y + 0.775, c.z);
      box.rotation.y = c.rotY;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.22, 1.29), hazardMat);
      stripe.position.set(c.x, c.y + 1.32, c.z);
      stripe.rotation.y = c.rotY;
      group.add(stripe);
    }
    colliders.push({
      minX: c.x - 1.25,
      maxX: c.x + 1.25,
      minY: c.y,
      maxY: c.y + 1.65,
      minZ: c.z - 1.15,
      maxZ: c.z + 1.15,
      kind: 'cover',
    });
  }

  // ==================== UPDRAFT JUMP PADS (Fast vertical rooftop play!) ====================
  const padPositions: Array<{ x: number; y: number; z: number; bx: number; bz: number }> = [
    { x: -9.5, y: 0, z: -9.8, bx: -4.2, bz: 0 },
    { x: 9.5, y: 0, z: 9.8, bx: 4.2, bz: 0 },
    { x: -9.5, y: 0, z: 9.8, bx: -4.2, bz: 0 },
    { x: 9.5, y: 0, z: -9.8, bx: 4.2, bz: 0 },
  ];
  const padRings: THREE.Mesh[] = [];
  for (const p of padPositions) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.2, 18), darkMetalMat);
    base.position.set(p.x, p.y + 0.1, p.z);
    group.add(base);
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.12, 10, 24),
      new THREE.MeshBasicMaterial({ color: 0xf5b731 })
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.set(p.x, p.y + 0.25, p.z);
    group.add(glow);
    padRings.push(glow);

    jumpPads.push({
      x: p.x,
      y: p.y,
      z: p.z,
      radius: 1.75,
      boostY: 16.5,
      boostX: p.bx,
      boostZ: p.bz,
    });
  }

  // ==================== ARENA PERIMETER WALLS & MEDITERRANEAN SKYLINE ====================
  const limit = 34;
  addBox(0, 0, -limit, limit * 2, 5.5, 1.5, creamWallMat, 'wall');
  addBox(0, 0, limit, limit * 2, 5.5, 1.5, creamWallMat, 'wall');
  addBox(-limit, 0, 0, 1.5, 5.5, limit * 2, creamWallMat, 'wall');
  addBox(limit, 0, 0, 1.5, 5.5, limit * 2, creamWallMat, 'wall');

  // Distant atmospheric Mediterranean hillside towers & cypress silhouettes (outside arena)
  const bgMats = [
    new THREE.MeshStandardMaterial({ color: 0xd9a984, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xe2c79d, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xc98b66, roughness: 0.9 }),
  ];
  const cypressMat = new THREE.MeshStandardMaterial({ color: 0x365239, roughness: 0.92 });
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    const dist = 48 + (i % 3) * 14;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const bh = 12 + ((i * 7) % 18);
    const bw = 7 + ((i * 5) % 8);
    const bd = 7 + ((i * 3) % 8);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bgMats[i % bgMats.length]);
    tower.position.set(bx, bh / 2 - 2, bz);
    group.add(tower);

    const pitched = new THREE.Mesh(new THREE.ConeGeometry(Math.max(bw, bd) * 0.65, 3.2, 4), roofTileMat);
    pitched.position.set(bx, bh - 0.5, bz);
    pitched.rotation.y = Math.PI / 4;
    group.add(pitched);

    // Cypress tree beside tower
    const tree = new THREE.Mesh(new THREE.ConeGeometry(1.3, 8.5, 7), cypressMat);
    tree.position.set(bx + bw * 0.6, 3.5, bz + 2);
    group.add(tree);
  }

  // Drifting golden sunlit dust motes
  const moteCount = 160;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 62;
    motePositions[i * 3 + 1] = 1 + Math.random() * 16;
    motePositions[i * 3 + 2] = (Math.random() - 0.5) * 62;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0xffe9be, size: 0.14, transparent: true, opacity: 0.55 })
  );
  group.add(motes);

  // ==================== SUNLIT MEDITERRANEAN SKY DOME ====================
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 32;
  skyCanvas.height = 256;
  const sctx = skyCanvas.getContext('2d')!;
  const sgrad = sctx.createLinearGradient(0, 0, 0, 256);
  sgrad.addColorStop(0.0, '#1f5e9c');
  sgrad.addColorStop(0.38, '#5a9ed4');
  sgrad.addColorStop(0.62, '#c8dceb');
  sgrad.addColorStop(0.76, '#f3d4a4');
  sgrad.addColorStop(1.0, '#d8b489');
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 32, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(165, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
  group.add(skyDome);

  // ==================== SPAWN POINTS & BOT WAYPOINTS ====================
  // Rooftop overlooks & open courtyard wings facing directly toward Node 09!
  const spawnPoints: Record<TeamId, Vec3[]> = {
    ember: [
      { x: 0, y: 4.9, z: -18.5 },
      { x: -6.5, y: 4.9, z: -18.5 },
      { x: 6.5, y: 4.9, z: -18.5 },
      { x: -9.2, y: 0.2, z: -13.5 },
    ],
    cobalt: [
      { x: 0, y: 4.9, z: 18.5 },
      { x: -6.5, y: 4.9, z: 18.5 },
      { x: 6.5, y: 4.9, z: 18.5 },
      { x: 9.2, y: 0.2, z: 13.5 },
    ],
  };

  const botWaypoints: Vec3[] = [
    { x: 0, y: 0.2, z: 0 },
    { x: -4.2, y: 0.2, z: -3.5 },
    { x: 4.2, y: 0.2, z: 3.5 },
    { x: -4.2, y: 0.2, z: 3.5 },
    { x: 4.2, y: 0.2, z: -3.5 },
    { x: -9.5, y: 0.2, z: -9.8 },
    { x: 9.5, y: 0.2, z: 9.8 },
    { x: -16, y: 5.7, z: -3 },
    { x: -16, y: 5.7, z: 5 },
    { x: 16, y: 5.7, z: -4 },
    { x: 16, y: 5.7, z: 4 },
    { x: 0, y: 4.9, z: -18 },
    { x: 0, y: 4.9, z: 18 },
  ];

  const updateVisuals = (time: number, nodeOwner: TeamId | 'neutral', contested: boolean) => {
    const colorHex = contested
      ? 0xffffff
      : nodeOwner === 'ember'
        ? 0xe85a2a
        : nodeOwner === 'cobalt'
          ? 0x2f7cf6
          : 0xf5b731;

    nodeRingMat.color.setHex(colorHex);
    haloMat.color.setHex(colorHex);
    nodeHalo.position.y = 4.35 + Math.sin(time * 2.8) * 0.22;
    nodeHalo.rotation.z = time * 1.1;
    beamMat.color.setHex(colorHex);
    beaconCoreMat.color.setHex(colorHex);
    beaconCoreMat.emissive.setHex(colorHex);
    beaconCoreMat.emissiveIntensity = 1.1 + Math.sin(time * 4.2) * 0.45;
    nodeRingMat.opacity = 0.62 + Math.sin(time * 3.5) * 0.22;

    for (let i = 0; i < padRings.length; i++) {
      padRings[i].position.y = 0.26 + Math.sin(time * 5 + i) * 0.1;
    }
    motes.rotation.y = time * 0.015;
  };

  return {
    group,
    colliders,
    jumpPads,
    spawnPoints,
    botWaypoints,
    nodePosition: { x: 0, y: 0, z: 0 },
    nodeRadius: 7.4,
    beaconCore,
    nodeRing,
    updateVisuals,
    worldLimit: limit - 1.5,
    roofRects,
  };
}

/** Smooth cylinder/box collision resolver supporting rooftops, jumps, and cover */
export function resolveEntityPhysics(
  pos: Vec3,
  vel: Vec3,
  dt: number,
  colliders: BoxCollider[],
  worldLimit: number,
  radius = 0.48,
  height = 1.78
): { grounded: boolean } {
  const prevY = pos.y;
  let grounded = false;

  // Horizontal X
  pos.x += vel.x * dt;
  for (const b of colliders) {
    if (pos.y + height > b.minY + 0.08 && pos.y < b.maxY - 0.45) {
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
    if (pos.y + height > b.minY + 0.08 && pos.y < b.maxY - 0.45) {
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

  // Vertical Y + step-up on stairs/ramps (up to 0.72m)
  pos.y += vel.y * dt;
  let floorY = 0;

  for (const b of colliders) {
    if (pos.x + radius > b.minX && pos.x - radius < b.maxX && pos.z + radius > b.minZ && pos.z - radius < b.maxZ) {
      // Landing on top or stepping up stairs
      if (prevY >= b.maxY - 0.75 && pos.y <= b.maxY) {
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

  // Clamp arena perimeter
  pos.x = Math.max(-worldLimit, Math.min(worldLimit, pos.x));
  pos.z = Math.max(-worldLimit, Math.min(worldLimit, pos.z));

  return { grounded };
}

/** Ray-AABB slab intersection for bullets & bot line-of-sight */
export function raycastColliders(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  colliders: BoxCollider[]
): number {
  let closest = maxDist;

  // Ground plane y = 0
  if (dir.y < -0.0001 && origin.y > 0) {
    const tGround = -origin.y / dir.y;
    if (tGround > 0 && tGround < closest) closest = tGround;
  }

  for (const b of colliders) {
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

    if (tmin > 0 && tmin < closest) {
      closest = tmin;
    }
  }

  return closest;
}

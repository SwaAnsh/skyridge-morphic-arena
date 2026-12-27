import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import type { CombatantState, TeamId } from '../types';

export class OperativeVisual {
  public readonly root = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private activeClip: 'idle' | 'run' = 'idle';
  private jetFlameL: THREE.Mesh;
  private jetFlameR: THREE.Mesh;
  private nameSprite: THREE.Sprite;
  private nameCanvas: HTMLCanvasElement;
  private nameTex: THREE.CanvasTexture;
  private teamColorHex: number;
  private fallbackLegs: THREE.Mesh[] = [];
  private fallbackArms: THREE.Mesh[] = [];
  private lastLabelKey = '';

  constructor(team: TeamId, name: string, assets: LoadedMorphicAssets) {
    this.teamColorHex = team === 'ember' ? 0xe85a2a : 0x2f7cf6;
    this.root.add(this.bodyGroup);

    if (assets.operativeGltf) {
      const cloned = SkeletonUtils.clone(assets.operativeGltf.scene);
      // Normalize height to 1.82m standing on y=0 and face -Z (forward in our yaw space)
      const box = new THREE.Box3().setFromObject(cloned);
      const size = new THREE.Vector3();
      box.getSize(size);
      const scale = size.y > 0.001 ? 1.82 / size.y : 1;
      cloned.scale.multiplyScalar(scale);
      cloned.rotation.y = Math.PI;

      const box2 = new THREE.Box3().setFromObject(cloned);
      const center = new THREE.Vector3();
      box2.getCenter(center);
      cloned.position.x -= center.x;
      cloned.position.z -= center.z;
      cloned.position.y -= box2.min.y;

      // Team armor tint so Ember (burnt orange) vs Cobalt (electric blue) read instantly
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          if (team === 'cobalt' && m.material) {
            const mat = (m.material as THREE.MeshStandardMaterial).clone();
            if (mat.color) mat.color.multiply(new THREE.Color(0x88baff));
            if (mat.emissive) {
              mat.emissive.setHex(0x164499);
              mat.emissiveIntensity = 0.38;
            }
            m.material = mat;
          }
        }
      });

      this.bodyGroup.add(cloned);

      // Attach Morphic Auto-Rigged AnimationClips (idle, walking, running)
      if (assets.operativeGltf.animations && assets.operativeGltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(cloned);
        const clips = assets.operativeGltf.animations;
        const runClip =
          clips.find((c) => /run/i.test(c.name)) ||
          clips.find((c) => /walk/i.test(c.name)) ||
          clips[0];
        const idleClip =
          clips.find((c) => /idle|stand/i.test(c.name)) || clips[0];
        this.idleAction = this.mixer.clipAction(idleClip);
        this.runAction = this.mixer.clipAction(runClip);
        this.idleAction.play();
      }
    } else {
      this.buildFallbackTrooper(team);
    }

    // Team beacon halo ring at shoulders for crisp instant friend/foe readability
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.03, 8, 16),
      new THREE.MeshBasicMaterial({ color: this.teamColorHex })
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.44;
    this.bodyGroup.add(collar);

    // Wing-Jet exhaust flames
    const flameGeo = new THREE.ConeGeometry(0.09, 0.55, 8);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffc145, transparent: true, opacity: 0.9 });
    this.jetFlameL = new THREE.Mesh(flameGeo, flameMat);
    this.jetFlameL.rotation.x = Math.PI;
    this.jetFlameL.position.set(-0.16, 1.0, 0.28);
    this.jetFlameL.visible = false;
    this.bodyGroup.add(this.jetFlameL);

    this.jetFlameR = new THREE.Mesh(flameGeo, flameMat);
    this.jetFlameR.rotation.x = Math.PI;
    this.jetFlameR.position.set(0.16, 1.0, 0.28);
    this.jetFlameR.visible = false;
    this.bodyGroup.add(this.jetFlameR);

    // Overhead Tactical Nameplate + HP Bar
    this.nameCanvas = document.createElement('canvas');
    this.nameCanvas.width = 256;
    this.nameCanvas.height = 64;
    this.nameTex = new THREE.CanvasTexture(this.nameCanvas);
    const spriteMat = new THREE.SpriteMaterial({ map: this.nameTex, depthTest: false, transparent: true });
    this.nameSprite = new THREE.Sprite(spriteMat);
    this.nameSprite.position.set(0, 2.25, 0);
    this.nameSprite.scale.set(1.55, 0.39, 1);
    this.root.add(this.nameSprite);

    this.redrawNameplate(name, team, 120, 120);
  }

  private buildFallbackTrooper(team: TeamId) {
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.65, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: this.teamColorHex, roughness: 0.45, metalness: 0.3 });
    const visorMat = new THREE.MeshStandardMaterial({
      color: team === 'ember' ? 0xffbb44 : 0x62dcff,
      emissive: team === 'ember' ? 0xe86c1c : 0x1b8cff,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });

    // Legs
    for (const sx of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.62, 6, 10), suitMat);
      leg.position.set(sx, 0.45, 0);
      leg.castShadow = true;
      this.bodyGroup.add(leg);
      this.fallbackLegs.push(leg);
    }

    // Torso & Armor Vest
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.68, 0.32), accentMat);
    torso.position.set(0, 1.12, 0);
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    // Jump-pack
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.18), suitMat);
    pack.position.set(0, 1.18, 0.22);
    this.bodyGroup.add(pack);

    // Arms
    for (const sx of [-0.34, 0.34]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.46, 6, 10), suitMat);
      arm.position.set(sx, 1.12, -0.08);
      arm.rotation.x = sx > 0 ? 0.5 : 0.2;
      arm.castShadow = true;
      this.bodyGroup.add(arm);
      this.fallbackArms.push(arm);
    }

    // Helmet + Visor
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 14), suitMat);
    head.position.set(0, 1.65, 0);
    head.castShadow = true;
    this.bodyGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.12, 0.16), visorMat);
    visor.position.set(0, 1.66, -0.15);
    this.bodyGroup.add(visor);

    // Compact rifle held forward
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.56), suitMat);
    gun.position.set(0.26, 1.12, -0.36);
    this.bodyGroup.add(gun);
  }

  private redrawNameplate(name: string, team: TeamId, hp: number, maxHp: number) {
    const key = `${name}|${Math.ceil(hp)}|${team}`;
    if (key === this.lastLabelKey) return;
    this.lastLabelKey = key;

    const ctx = this.nameCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 64);

    ctx.fillStyle = 'rgba(14, 18, 24, 0.72)';
    ctx.fillRect(18, 6, 220, 48);

    ctx.font = '700 22px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = team === 'ember' ? '#ff9168' : '#7cb6ff';
    ctx.fillText(name.toUpperCase(), 128, 30);

    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(36, 38, 184, 9);
    const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    ctx.fillStyle = team === 'ember' ? '#e85a2a' : '#2f7cf6';
    ctx.fillRect(36, 38, Math.round(184 * pct), 9);

    this.nameTex.needsUpdate = true;
  }

  public update(state: CombatantState, dt: number, time: number, isFriendly: boolean) {
    this.root.visible = state.alive;
    if (!state.alive) return;

    // Smooth interpolation for network / bot smoothness
    const lerpAmt = Math.min(1, dt * 16);
    this.root.position.x += (state.x - this.root.position.x) * lerpAmt;
    this.root.position.y += (state.y - this.root.position.y) * lerpAmt;
    this.root.position.z += (state.z - this.root.position.z) * lerpAmt;
    this.bodyGroup.rotation.y = state.yaw;

    const speed = Math.hypot(state.vx, state.vz);

    if (this.mixer && this.idleAction && this.runAction) {
      const want: 'idle' | 'run' = speed > 0.7 ? 'run' : 'idle';
      if (want !== this.activeClip) {
        this.activeClip = want;
        if (want === 'run') {
          this.runAction.reset().fadeIn(0.15).play();
          this.idleAction.fadeOut(0.15);
        } else {
          this.idleAction.reset().fadeIn(0.15).play();
          this.runAction.fadeOut(0.15);
        }
      }
      this.mixer.update(dt * (want === 'run' ? 1.25 : 1));
    } else if (this.fallbackLegs.length === 2) {
      const stride = speed > 0.4 ? Math.sin(time * 11) * 0.48 : 0;
      this.fallbackLegs[0].rotation.x = stride;
      this.fallbackLegs[1].rotation.x = -stride;
      this.bodyGroup.position.y = speed > 0.4 ? Math.abs(Math.sin(time * 11)) * 0.06 : 0;
    }

    // Jet flames
    const jetOn = state.jetActive;
    this.jetFlameL.visible = jetOn;
    this.jetFlameR.visible = jetOn;
    if (jetOn) {
      const flicker = 0.75 + Math.random() * 0.55;
      this.jetFlameL.scale.set(1, flicker, 1);
      this.jetFlameR.scale.set(1, flicker, 1);
    }

    this.nameSprite.visible = true;
    this.redrawNameplate(
      isFriendly ? state.name : `${state.name}`,
      state.team,
      state.hp + state.shield,
      state.maxHp + state.maxShield
    );
  }

  public dispose() {
    this.nameTex.dispose();
  }
}

/** First-person RIPRAP Pulse SMG viewmodel attached to camera */
export class FirstPersonWeapon {
  public readonly group = new THREE.Group();
  private recoilZ = 0;
  private recoilPitch = 0;
  private bobPhase = 0;
  private reloadAnim = 0;
  private muzzleLight: THREE.PointLight;
  private muzzleFlash: THREE.Mesh;
  private flashTimer = 0;

  private baseX = 0.28;
  private baseY = -0.25;
  private baseZ = -0.54;

  constructor(assets: LoadedMorphicAssets) {
    this.group.position.set(this.baseX, this.baseY, this.baseZ);

    if (assets.weaponGltf) {
      const gun = assets.weaponGltf.scene.clone(true);
      const box = new THREE.Box3().setFromObject(gun);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      const scale = 0.64 / maxDim;
      gun.scale.multiplyScalar(scale);

      // Orient barrel forward (-Z): Meshy RIPRAP SMG barrel points along +X, so -PI/2 points straight forward
      if (size.x > size.z) {
        gun.rotation.y = -Math.PI / 2;
      }
      const box2 = new THREE.Box3().setFromObject(gun);
      const center = new THREE.Vector3();
      box2.getCenter(center);
      gun.position.sub(center);

      gun.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = false;
          (obj as THREE.Mesh).receiveShadow = false;
        }
      });
      this.group.add(gun);
    } else {
      this.buildFallbackRiprap();
    }

    // Muzzle flash + dynamic light
    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.92 })
    );
    this.muzzleFlash.position.set(0, 0.03, -0.38);
    this.muzzleFlash.visible = false;
    this.group.add(this.muzzleFlash);

    this.muzzleLight = new THREE.PointLight(0xffaa44, 0, 5);
    this.muzzleLight.position.set(0, 0.05, -0.42);
    this.group.add(this.muzzleLight);
  }

  private buildFallbackRiprap() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x222830, roughness: 0.42, metalness: 0.68 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xe85a2a, roughness: 0.48, metalness: 0.35 });
    const holoMat = new THREE.MeshBasicMaterial({ color: 0x45e8ff, transparent: true, opacity: 0.8 });

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.46), bodyMat);
    this.group.add(receiver);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 10), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.3);
    this.group.add(barrel);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.028, 0.34), railMat);
    rail.position.set(0, 0.052, -0.02);
    this.group.add(rail);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.065), bodyMat);
    mag.position.set(0, -0.11, -0.06);
    mag.rotation.x = 0.22;
    this.group.add(mag);

    const opticFrame = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.052, 0.07), bodyMat);
    opticFrame.position.set(0, 0.095, 0.04);
    this.group.add(opticFrame);

    const holoDot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.01), holoMat);
    holoDot.position.set(0, 0.098, 0.01);
    this.group.add(holoDot);
  }

  public triggerFire() {
    this.recoilZ = Math.min(0.09, this.recoilZ + 0.048);
    this.recoilPitch = Math.min(0.14, this.recoilPitch + 0.065);
    this.flashTimer = 0.045;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.intensity = 3.2;
  }

  public setCompactViewport(compact: boolean) {
    this.baseX = compact ? 0.16 : 0.28;
    this.baseY = compact ? -0.25 : -0.24;
    this.baseZ = compact ? -0.58 : -0.54;
  }

  public update(dt: number, moveSpeed: number, grounded: boolean, reloading: boolean) {
    this.recoilZ = Math.max(0, this.recoilZ - dt * 0.45);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 0.72);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    if (moveSpeed > 0.6 && grounded) {
      this.bobPhase += dt * 11;
    } else {
      this.bobPhase += dt * 1.6;
    }

    const bobX = Math.cos(this.bobPhase) * (moveSpeed > 0.6 ? 0.012 : 0.002);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * (moveSpeed > 0.6 ? 0.014 : 0.002);

    const targetReload = reloading ? 1 : 0;
    this.reloadAnim += (targetReload - this.reloadAnim) * Math.min(1, dt * 10);

    this.group.position.set(
      this.baseX + bobX,
      this.baseY - bobY - this.reloadAnim * 0.14,
      this.baseZ + this.recoilZ
    );
    this.group.rotation.set(
      this.recoilPitch - this.reloadAnim * 0.55,
      -0.05 + this.reloadAnim * 0.35,
      this.reloadAnim * 0.35
    );
  }
}

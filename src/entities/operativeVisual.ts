import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import type { CombatantState, TeamId, WeaponId } from '../types';

export class OperativeVisual {
  public readonly root = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private activeClip: 'idle' | 'walk' | 'run' = 'idle';
  private enemyHalo: THREE.Mesh;
  private nameSprite: THREE.Sprite;
  private nameCanvas: HTMLCanvasElement;
  private nameTex: THREE.CanvasTexture;
  private lastLabelKey = '';
  private fallbackLegs: THREE.Mesh[] = [];
  private isEnemyTintApplied = false;

  constructor(team: TeamId, name: string, assets: LoadedMorphicAssets, isEnemy: boolean) {
    this.root.add(this.bodyGroup);

    if (assets.operativeGltf) {
      const cloned = SkeletonUtils.clone(assets.operativeGltf.scene);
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

      this.isEnemyTintApplied = isEnemy;
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          if (m.material) {
            const mat = (m.material as THREE.MeshStandardMaterial).clone();
            if (isEnemy) {
              // Signature Valorant crimson enemy outline glow for razor-sharp corner spotting!
              if (mat.emissive) {
                mat.emissive.setHex(0x8a101b);
                mat.emissiveIntensity = 0.42;
              }
            } else if (team === 'cobalt') {
              if (mat.color) mat.color.multiply(new THREE.Color(0x90d6ff));
              if (mat.emissive) {
                mat.emissive.setHex(0x0c4a6e);
                mat.emissiveIntensity = 0.32;
              }
            }
            m.material = mat;
          }
        }
      });

      this.bodyGroup.add(cloned);

      if (assets.operativeGltf.animations && assets.operativeGltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(cloned);
        const clips = assets.operativeGltf.animations;
        const idleClip = clips.find((c) => /idle/i.test(c.name)) || clips[0];
        const walkClip = clips.find((c) => /walk/i.test(c.name)) || clips[0];
        const runClip = clips.find((c) => /run/i.test(c.name)) || walkClip;
        this.idleAction = this.mixer.clipAction(idleClip);
        this.walkAction = this.mixer.clipAction(walkClip);
        this.runAction = this.mixer.clipAction(runClip);
        this.idleAction.play();
      }
    } else {
      this.buildFallbackTrooper(team, isEnemy);
    }

    // Clean subtle tactical ground ring beneath agent boots (never blocks torso/visor!)
    this.enemyHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.52, 24),
      new THREE.MeshBasicMaterial({
        color: isEnemy ? 0xff3347 : 0x2fd4c6,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    this.enemyHalo.rotation.x = -Math.PI / 2;
    this.enemyHalo.position.y = 0.04;
    this.bodyGroup.add(this.enemyHalo);

    // Overhead Tactical Callsign + Armor/HP Bar
    this.nameCanvas = document.createElement('canvas');
    this.nameCanvas.width = 256;
    this.nameCanvas.height = 64;
    this.nameTex = new THREE.CanvasTexture(this.nameCanvas);
    const spriteMat = new THREE.SpriteMaterial({ map: this.nameTex, depthTest: false, transparent: true });
    this.nameSprite = new THREE.Sprite(spriteMat);
    this.nameSprite.position.set(0, 2.22, 0);
    this.nameSprite.scale.set(1.5, 0.38, 1);
    this.root.add(this.nameSprite);

    this.redrawNameplate(name, isEnemy, 150, 150);
  }

  public matchesEnemyState(isEnemy: boolean): boolean {
    return this.isEnemyTintApplied === isEnemy;
  }

  private buildFallbackTrooper(team: TeamId, isEnemy: boolean) {
    const bodyCol = isEnemy ? 0x3b2229 : team === 'cobalt' ? 0x213544 : 0x352c27;
    const accentCol = isEnemy ? 0xff4655 : 0x2fd4c6;
    const suitMat = new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.55, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentCol,
      emissive: accentCol,
      emissiveIntensity: isEnemy ? 0.35 : 0.2,
    });

    for (const sx of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.62, 6, 10), suitMat);
      leg.position.set(sx, 0.45, 0);
      leg.castShadow = true;
      this.bodyGroup.add(leg);
      this.fallbackLegs.push(leg);
    }
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.68, 0.32), accentMat);
    torso.position.set(0, 1.12, 0);
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 14), suitMat);
    head.position.set(0, 1.65, 0);
    head.castShadow = true;
    this.bodyGroup.add(head);
  }

  private redrawNameplate(name: string, isEnemy: boolean, totalHp: number, maxTotal: number) {
    const key = `${name}|${Math.ceil(totalHp)}|${isEnemy ? 'E' : 'F'}`;
    if (key === this.lastLabelKey) return;
    this.lastLabelKey = key;

    const ctx = this.nameCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 64);

    ctx.fillStyle = isEnemy ? 'rgba(32, 12, 16, 0.78)' : 'rgba(12, 26, 30, 0.76)';
    ctx.fillRect(20, 6, 216, 48);

    ctx.font = '700 22px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isEnemy ? '#ff5e6c' : '#58f0e2';
    ctx.fillText(name.toUpperCase(), 128, 30);

    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(38, 38, 180, 9);
    const pct = Math.max(0, Math.min(1, totalHp / Math.max(1, maxTotal)));
    ctx.fillStyle = isEnemy ? '#ff4655' : '#2fd4c6';
    ctx.fillRect(38, 38, Math.round(180 * pct), 9);

    this.nameTex.needsUpdate = true;
  }

  public update(state: CombatantState, dt: number, time: number, isEnemy: boolean) {
    this.root.visible = state.alive;
    if (!state.alive) return;

    const lerpAmt = Math.min(1, dt * 18);
    this.root.position.x += (state.x - this.root.position.x) * lerpAmt;
    this.root.position.y += (state.y - this.root.position.y) * lerpAmt;
    this.root.position.z += (state.z - this.root.position.z) * lerpAmt;
    this.bodyGroup.rotation.y = state.yaw;
    this.bodyGroup.scale.y = state.crouching ? 0.78 : 1.0;

    const speed = Math.hypot(state.vx, state.vz);
    if (this.mixer && this.idleAction && this.walkAction && this.runAction) {
      const want: 'idle' | 'walk' | 'run' = speed > 4.2 ? 'run' : speed > 0.6 ? 'walk' : 'idle';
      if (want !== this.activeClip) {
        const prev =
          this.activeClip === 'run'
            ? this.runAction
            : this.activeClip === 'walk'
              ? this.walkAction
              : this.idleAction;
        const next = want === 'run' ? this.runAction : want === 'walk' ? this.walkAction : this.idleAction;
        next.reset().fadeIn(0.14).play();
        prev.fadeOut(0.14);
        this.activeClip = want;
      }
      this.mixer.update(dt * (want === 'run' ? 1.2 : 1.0));
    } else if (this.fallbackLegs.length === 2) {
      const stride = speed > 0.4 ? Math.sin(time * 11) * 0.48 : 0;
      this.fallbackLegs[0].rotation.x = stride;
      this.fallbackLegs[1].rotation.x = -stride;
    }

    this.redrawNameplate(state.name, isEnemy, state.hp + state.armor, state.maxHp + state.maxArmor);
  }

  public dispose() {
    this.nameTex.dispose();
  }
}

/** First-person swappable Valorant weapon viewmodel (Vandal-9, Riprap SMG, Operator-X) */
export class FirstPersonWeapon {
  public readonly group = new THREE.Group();
  private models: Record<WeaponId, THREE.Group>;
  private activeWeapon: WeaponId = 'vandal';
  private recoilZ = 0;
  private recoilPitch = 0;
  private bobPhase = 0;
  private reloadAnim = 0;
  private adsBlend = 0;
  private muzzleLight: THREE.PointLight;
  private muzzleFlash: THREE.Mesh;
  private flashTimer = 0;
  private baseX = 0.27;
  private baseY = -0.24;
  private baseZ = -0.54;

  constructor(assets: LoadedMorphicAssets) {
    this.group.position.set(this.baseX, this.baseY, this.baseZ);

    const makeWeaponFromGltf = (gltf: { scene: THREE.Group } | null, len: number, tintHex?: number) => {
      const holder = new THREE.Group();
      if (gltf) {
        const gun = gltf.scene.clone(true);
        const box = new THREE.Box3().setFromObject(gun);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z, 0.01);
        gun.scale.multiplyScalar(len / maxDim);
        if (size.x > size.z) gun.rotation.y = -Math.PI / 2;
        const box2 = new THREE.Box3().setFromObject(gun);
        const center = new THREE.Vector3();
        box2.getCenter(center);
        gun.position.sub(center);

        gun.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = false;
            m.receiveShadow = false;
            if (tintHex && m.material) {
              const mat = (m.material as THREE.MeshStandardMaterial).clone();
              if (mat.color) mat.color.multiply(new THREE.Color(tintHex));
              m.material = mat;
            }
          }
        });
        holder.add(gun);
      } else {
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.11, len),
          new THREE.MeshStandardMaterial({ color: tintHex || 0x222831, roughness: 0.4, metalness: 0.65 })
        );
        holder.add(body);
        const accent = new THREE.Mesh(
          new THREE.BoxGeometry(0.085, 0.025, len * 0.65),
          new THREE.MeshStandardMaterial({ color: 0xff4655, roughness: 0.45 })
        );
        accent.position.y = 0.05;
        holder.add(accent);
      }
      return holder;
    };

    const vandalModel = makeWeaponFromGltf(assets.weaponGltf, 0.74);
    const spectreModel = makeWeaponFromGltf(assets.weaponGltf, 0.56, 0x9bd7ff);
    const operatorModel = makeWeaponFromGltf(assets.operatorGltf || assets.weaponGltf, 0.94, 0xffd2c4);

    this.models = {
      vandal: vandalModel,
      spectre: spectreModel,
      operator: operatorModel,
    };

    for (const key of Object.keys(this.models) as WeaponId[]) {
      this.models[key].visible = key === this.activeWeapon;
      this.group.add(this.models[key]);
    }

    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.07, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd26a, transparent: true, opacity: 0.95 })
    );
    this.muzzleFlash.position.set(0, 0.03, -0.44);
    this.muzzleFlash.visible = false;
    this.group.add(this.muzzleFlash);

    this.muzzleLight = new THREE.PointLight(0xffaa44, 0, 5.5);
    this.muzzleLight.position.set(0, 0.05, -0.46);
    this.group.add(this.muzzleLight);
  }

  public setWeapon(id: WeaponId) {
    this.activeWeapon = id;
    for (const key of Object.keys(this.models) as WeaponId[]) {
      this.models[key].visible = key === id;
    }
  }

  public setCompactViewport(compact: boolean) {
    this.baseX = compact ? 0.16 : 0.27;
    this.baseY = compact ? -0.25 : -0.24;
    this.baseZ = compact ? -0.58 : -0.54;
  }

  public triggerFire(kick: number) {
    this.recoilZ = Math.min(0.14, this.recoilZ + kick);
    this.recoilPitch = Math.min(0.18, this.recoilPitch + kick * 1.4);
    this.flashTimer = 0.045;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.intensity = 3.5;
  }

  public update(
    dt: number,
    moveSpeed: number,
    grounded: boolean,
    reloading: boolean,
    ads: boolean,
    scopedHide: boolean
  ) {
    this.group.visible = !scopedHide;
    this.recoilZ = Math.max(0, this.recoilZ - dt * 0.48);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 0.75);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    this.bobPhase += dt * (moveSpeed > 0.6 && grounded ? 10.5 : 1.5);
    const bobAmp = ads ? 0.0025 : moveSpeed > 0.6 ? 0.011 : 0.002;
    const bobX = Math.cos(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp;

    const targetReload = reloading ? 1 : 0;
    this.reloadAnim += (targetReload - this.reloadAnim) * Math.min(1, dt * 10);
    const targetAds = ads ? 1 : 0;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 14);

    const x = this.baseX * (1 - this.adsBlend) + 0.04 * this.adsBlend + bobX;
    const y = this.baseY * (1 - this.adsBlend) + -0.17 * this.adsBlend - bobY - this.reloadAnim * 0.16;
    const z = this.baseZ * (1 - this.adsBlend) + -0.44 * this.adsBlend + this.recoilZ;

    this.group.position.set(x, y, z);
    this.group.rotation.set(
      this.recoilPitch - this.reloadAnim * 0.55,
      -0.04 * (1 - this.adsBlend) + this.reloadAnim * 0.35,
      this.reloadAnim * 0.35
    );
  }
}

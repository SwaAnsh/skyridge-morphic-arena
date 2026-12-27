import * as THREE from 'three';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import { BotManager } from '../ai/botController';
import { SoundEngine } from '../audio/soundEngine';
import { FirstPersonWeapon, OperativeVisual } from '../entities/operativeVisual';
import { MultiplayerClient, type PeerInfo } from '../net/multiplayer';
import type { CombatantState, GameMode, MatchState, TeamId } from '../types';
import { HudController } from '../ui/hud';
import {
  buildRooftopArena,
  raycastColliders,
  resolveEntityPhysics,
  type ArenaData,
} from '../world/arenaBuilder';

interface TracerVisual {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

const MATCH_SECONDS = 180;
const SCORE_LIMIT = 100;
const MAX_AMMO = 36;

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private arena: ArenaData;
  private assets: LoadedMorphicAssets;
  private sound = new SoundEngine();
  private hud: HudController;
  private net: MultiplayerClient;
  private botManager = new BotManager();
  private weapon: FirstPersonWeapon;

  private mode: GameMode = '3v3';
  private roomCode = 'NODE09';
  private preferredTeam: TeamId | 'auto' = 'auto';
  private inMatch = false;
  private pointerLocked = false;
  private isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);

  private local: CombatantState;
  private remotePeers = new Map<string, CombatantState>();
  private bots = new Map<string, CombatantState>();
  private visuals = new Map<string, OperativeVisual>();
  private tracers: TracerVisual[] = [];

  private match: MatchState = {
    mode: '3v3',
    emberScore: 0,
    cobaltScore: 0,
    scoreLimit: SCORE_LIMIT,
    timeRemaining: MATCH_SECONDS,
    node: { progress: 0, owner: 'neutral', contested: false, emberInZone: 0, cobaltInZone: 0 },
    winner: null,
    startedAt: Date.now(),
  };

  // Input & combat states
  private keys = new Set<string>();
  private mouseDown = false;
  private touchMove = { x: 0, y: 0 };
  private touchFiring = false;
  private touchJet = false;
  private grounded = true;
  private jetFuel = 1.0;
  private dashCooldown = 0;
  private ammo = MAX_AMMO;
  private reloading = false;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private spread = 6;
  private lastDamageTakenAt = 0;
  private lastKillerName = '';
  private lastNetStateSentAt = 0;
  private lastHostSyncAt = 0;
  private lastJetSfxAt = 0;
  private prevNodeOwner: TeamId | 'neutral' = 'neutral';

  private clock = new THREE.Clock();
  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement, assets: LoadedMorphicAssets) {
    this.canvas = canvas;
    this.assets = assets;
    this.sound.configure(assets.gunshotUrl, assets.bgmUrl);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd7e4ef);
    this.scene.fog = new THREE.FogExp2(0xe4d5be, 0.0115);

    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.1, 220);
    this.scene.add(this.camera);

    // Golden-hour Mediterranean lighting
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x8d6e53, 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe6bd, 2.35);
    sun.position.set(34, 48, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 125;
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 42;
    sun.shadow.camera.bottom = -42;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const fillLight = new THREE.DirectionalLight(0x9bc4f2, 0.55);
    fillLight.position.set(-28, 20, -24);
    this.scene.add(fillLight);

    // Build sunlit rooftop arena with Morphic 3D models & textures
    this.arena = buildRooftopArena(assets);
    this.scene.add(this.arena.group);

    // First-person RIPRAP SMG viewmodel
    this.weapon = new FirstPersonWeapon(assets);
    this.weapon.group.visible = false;
    this.weapon.setCompactViewport(window.innerWidth < window.innerHeight);
    this.camera.fov = window.innerWidth < window.innerHeight ? 84 : 74;
    this.camera.updateProjectionMatrix();
    this.camera.add(this.weapon.group);

    // Multiplayer client
    this.net = new MultiplayerClient({
      onStatusChange: (status, detail) => this.updateNetStatusUI(status, detail),
      onPeersChange: (peers, isHost) => this.handlePeersChange(peers, isHost),
      onRemotePlayerState: (st) => this.remotePeers.set(st.id, { ...st, lastUpdated: Date.now() }),
      onHostSync: (pkt) => this.handleHostSync(pkt.match, pkt.bots),
      onShoot: (ev) => this.handleRemoteShoot(ev.ox, ev.oy, ev.oz, ev.tx, ev.ty, ev.tz, ev.team),
      onHit: (ev) => this.handleIncomingHit(ev.attackerId, ev.attackerName, ev.attackerTeam, ev.targetId, ev.damage, ev.headshot),
      onKill: (ev) => this.handleKillBroadcast(ev.killerName, ev.killerTeam, ev.victimId, ev.victimName, ev.victimTeam, ev.headshot),
      onRematch: (ev) => this.resetMatchState(ev.mode),
    });

    this.local = this.createLocalState('SKIRR', 'ember');

    this.hud = new HudController({
      onCopyInvite: () => this.copyInviteLink(),
      onOpenMenu: () => this.openLobbyMenu(),
      onResumeLock: () => this.requestPointerLock(),
      onRematch: () => {
        this.resetMatchState(this.mode);
        this.net.sendRematch(this.mode);
      },
      onBackLobby: () => this.openLobbyMenu(),
    });
    this.hud.renderAssetList(assets.manifest);

    this.setupInputs();
    this.setupLobbyBindings();

    // Seed initial bots so live background arena is active immediately
    this.botManager.ensureRoster(this.bots, { ember: 0, cobalt: 0 }, 3, this.arena);

    window.addEventListener('resize', () => this.handleResize());
    this.loop();
  }

  private createLocalState(name: string, team: TeamId): CombatantState {
    const sp = this.arena.spawnPoints[team][0];
    return {
      id: this.net.peerId,
      name,
      team,
      isBot: false,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: team === 'ember' ? Math.PI : 0,
      pitch: 0,
      hp: 120,
      maxHp: 120,
      shield: 40,
      maxShield: 40,
      alive: true,
      respawnAt: 0,
      jetActive: false,
      kills: 0,
      deaths: 0,
      lastUpdated: Date.now(),
    };
  }

  private setupLobbyBindings() {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    this.roomCode = (urlRoom || 'NODE09').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10) || 'NODE09';

    const roomInput = document.getElementById('room-code') as HTMLInputElement;
    const nameInput = document.getElementById('player-name') as HTMLInputElement;
    const modeBtns = document.querySelectorAll<HTMLButtonElement>('#mode-selector .seg-btn');
    const teamBtns = document.querySelectorAll<HTMLButtonElement>('#team-selector .seg-btn');
    const deployBtn = document.getElementById('deploy-btn')!;
    const copyBtn = document.getElementById('copy-link-btn')!;
    const openAssetsBtn = document.getElementById('open-assets-btn')!;
    const closeAssetsBtn = document.getElementById('close-assets-btn')!;
    const assetsModal = document.getElementById('assets-modal')!;
    const musicBtn = document.getElementById('toggle-music-btn')!;

    roomInput.value = this.roomCode;
    const urlMode = params.get('mode');
    if (urlMode === '1v1' || urlMode === '3v3') {
      this.mode = urlMode;
      modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === this.mode));
    }

    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mode = (btn.dataset.mode as GameMode) || '3v3';
        modeBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.match.mode = this.mode;
        this.net.updateIdentity(this.local.name, this.local.team, this.mode);
      });
    });

    teamBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.preferredTeam = (btn.dataset.team as TeamId | 'auto') || 'auto';
        teamBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    roomInput.addEventListener('change', () => {
      const next = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'NODE09';
      roomInput.value = next;
      if (next !== this.roomCode) {
        this.roomCode = next;
        this.syncUrlParams();
        this.net.connect(this.roomCode, this.local.name, this.local.team, this.mode);
      }
    });

    copyBtn.addEventListener('click', () => this.copyInviteLink());

    openAssetsBtn.addEventListener('click', () => assetsModal.classList.remove('hidden'));
    closeAssetsBtn.addEventListener('click', () => assetsModal.classList.add('hidden'));
    assetsModal.addEventListener('click', (e) => {
      if (e.target === assetsModal) assetsModal.classList.add('hidden');
    });

    musicBtn.addEventListener('click', () => {
      this.sound.unlock();
      const next = !this.sound.isEnabled();
      this.sound.setEnabled(next);
      musicBtn.textContent = next ? 'Sound: On' : 'Sound: Off';
    });

    deployBtn.addEventListener('click', () => {
      const callsign = nameInput.value.trim().slice(0, 14) || 'SKIRR';
      const nextRoom = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'NODE09';
      if (nextRoom !== this.roomCode) {
        this.roomCode = nextRoom;
        this.net.connect(this.roomCode, callsign, this.local.team, this.mode);
      }
      this.deployIntoMatch(callsign);
    });

    // Connect immediately on page load so live peer counts show in Lobby
    this.syncUrlParams();
    this.net.connect(this.roomCode, this.local.name, this.local.team, this.mode);
  }

  private syncUrlParams() {
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomCode);
    url.searchParams.set('mode', this.mode);
    window.history.replaceState({}, '', url.toString());
  }

  private copyInviteLink() {
    this.syncUrlParams();
    const link = window.location.href;
    navigator.clipboard?.writeText(link).catch(() => {});
    const btn = document.getElementById('copy-link-btn');
    if (btn) {
      btn.textContent = 'Copied!';
      window.setTimeout(() => (btn.textContent = 'Copy link'), 1600);
    }
    this.hud.showBanner(`INVITE COPIED · ROOM ${this.roomCode}`, '#3ad17c');
  }

  private updateNetStatusUI(status: 'connecting' | 'live' | 'offline', detail: string) {
    const dot = document.getElementById('net-dot');
    const txt = document.getElementById('net-status-text');
    if (dot) dot.className = `net-dot ${status}`;
    if (txt) txt.textContent = detail;
  }

  private handlePeersChange(peers: PeerInfo[], _isHost: boolean) {
    const pill = document.getElementById('peer-count-pill');
    const activeIds = new Set(peers.map((p) => p.peerId));
    for (const id of Array.from(this.remotePeers.keys())) {
      if (!activeIds.has(id)) {
        this.remotePeers.delete(id);
      }
    }
    if (pill) {
      const n = peers.length;
      pill.textContent = n === 1 ? '1 online · bots fill rest' : `${n} players live · bots fill rest`;
    }
  }

  private handleHostSync(remoteMatch: MatchState, remoteBots: CombatantState[]) {
    this.match = remoteMatch;
    this.mode = remoteMatch.mode;
    const seen = new Set<string>();
    for (const b of remoteBots) {
      seen.add(b.id);
      this.bots.set(b.id, b);
    }
    for (const id of Array.from(this.bots.keys())) {
      if (!seen.has(id)) this.bots.delete(id);
    }
    if (this.match.winner && this.inMatch) {
      this.hud.showVictory(this.match, this.getAllCombatants());
    } else {
      this.hud.hideVictory();
    }
  }

  private chooseTeam(): TeamId {
    if (this.preferredTeam !== 'auto') return this.preferredTeam;
    let ember = 0;
    let cobalt = 0;
    for (const p of this.net.getPeers()) {
      if (p.peerId === this.net.peerId) continue;
      if (p.team === 'ember') ember++;
      else cobalt++;
    }
    return ember <= cobalt ? 'ember' : 'cobalt';
  }

  private deployIntoMatch(callsign: string) {
    this.sound.unlock();
    const team = this.chooseTeam();
    this.local = this.createLocalState(callsign, team);
    this.respawnLocal();
    this.inMatch = true;
    this.match.mode = this.mode;
    this.syncUrlParams();
    this.net.updateIdentity(callsign, team, this.mode);

    document.getElementById('lobby-overlay')?.classList.add('hidden');
    this.hud.hideVictory();
    this.hud.setVisible(true, this.isTouchDevice);
    this.hud.setRoomTag(this.roomCode);
    this.hud.setHeroIdentity(
      callsign,
      team,
      team === 'ember' ? this.assets.portraitEmberUrl : this.assets.portraitCobaltUrl
    );
    this.weapon.group.visible = true;

    if (!this.isTouchDevice) {
      this.requestPointerLock();
    }
    this.hud.showBanner(`DEPLOYED · CAPTURE NODE 09`, team === 'ember' ? '#e85a2a' : '#2f7cf6');
  }

  private openLobbyMenu() {
    this.inMatch = false;
    this.weapon.group.visible = false;
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.hud.setVisible(false, false);
    this.hud.hideVictory();
    document.getElementById('lobby-overlay')?.classList.remove('hidden');
  }

  private resetMatchState(mode: GameMode) {
    this.mode = mode;
    this.match = {
      mode,
      emberScore: 0,
      cobaltScore: 0,
      scoreLimit: SCORE_LIMIT,
      timeRemaining: MATCH_SECONDS,
      node: { progress: 0, owner: 'neutral', contested: false, emberInZone: 0, cobaltInZone: 0 },
      winner: null,
      startedAt: Date.now(),
    };
    this.local.kills = 0;
    this.local.deaths = 0;
    for (const b of this.bots.values()) {
      b.kills = 0;
      b.deaths = 0;
    }
    this.respawnLocal();
    this.hud.hideVictory();
    if (!this.isTouchDevice && this.inMatch) {
      this.requestPointerLock();
    }
  }

  private respawnLocal() {
    const spawns = this.arena.spawnPoints[this.local.team];
    const sp = spawns[Math.floor(Math.random() * spawns.length)];
    this.local.x = sp.x + (Math.random() - 0.5) * 1.6;
    this.local.y = sp.y;
    this.local.z = sp.z + (Math.random() - 0.5) * 1.6;
    this.local.vx = 0;
    this.local.vy = 0;
    this.local.vz = 0;
    this.local.yaw = this.local.team === 'ember' ? Math.PI : 0;
    this.local.pitch = 0;
    this.local.hp = this.local.maxHp;
    this.local.shield = this.local.maxShield;
    this.local.alive = true;
    this.ammo = MAX_AMMO;
    this.reloading = false;
    this.jetFuel = 1;
    this.hud.setRespawnState(false, '', 0);
  }

  private requestPointerLock() {
    if (this.isTouchDevice) return;
    try {
      const maybePromise = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore pointer lock rejection in restricted/headless contexts
    }
  }

  private setupInputs() {
    window.addEventListener('keydown', (e) => {
      if (!this.inMatch) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.triggerDash();
      if (e.code === 'Space' && this.grounded && this.local.alive) {
        this.local.vy = 8.4;
        this.grounded = false;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.inMatch && !this.isTouchDevice && !this.match.winner) {
        this.hud.setResumePrompt(!this.pointerLocked);
      } else {
        this.hud.setResumePrompt(false);
      }
      if (!this.pointerLocked) this.mouseDown = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.inMatch || !this.pointerLocked || !this.local.alive) return;
      const sens = 0.0022;
      this.local.yaw -= e.movementX * sens;
      this.local.pitch = Math.max(-1.32, Math.min(1.32, this.local.pitch - e.movementY * sens));
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.inMatch || e.button !== 0) return;
      if (!this.isTouchDevice && !this.pointerLocked) return;
      this.sound.unlock();
      this.mouseDown = true;
    });

    window.addEventListener('mouseup', () => {
      this.mouseDown = false;
    });

    // ==================== MOBILE DUAL-STICK TOUCH CONTROLS ====================
    const moveZone = document.getElementById('touch-move-zone')!;
    const knob = document.getElementById('touch-stick-knob')!;
    const lookZone = document.getElementById('touch-look-zone')!;
    const fireBtn = document.getElementById('touch-fire-btn')!;
    const jetBtn = document.getElementById('touch-jet-btn')!;
    const dashBtn = document.getElementById('touch-dash-btn')!;
    const reloadBtn = document.getElementById('touch-reload-btn')!;

    let moveTouchId: number | null = null;
    let moveOrigin = { x: 0, y: 0 };

    moveZone.addEventListener(
      'touchstart',
      (e) => {
        if (moveTouchId !== null) return;
        const t = e.changedTouches[0];
        moveTouchId = t.identifier;
        moveOrigin = { x: t.clientX, y: t.clientY };
        this.sound.unlock();
      },
      { passive: true }
    );

    moveZone.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === moveTouchId) {
            const dx = t.clientX - moveOrigin.x;
            const dy = t.clientY - moveOrigin.y;
            const maxR = 44;
            const d = Math.hypot(dx, dy);
            const clamped = Math.min(maxR, d);
            const nx = d > 1 ? (dx / d) * (clamped / maxR) : 0;
            const ny = d > 1 ? (dy / d) * (clamped / maxR) : 0;
            this.touchMove.x = nx;
            this.touchMove.y = ny;
            knob.style.transform = `translate(${nx * 36}px, ${ny * 36}px)`;
          }
        }
      },
      { passive: true }
    );

    const endMove = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === moveTouchId) {
          moveTouchId = null;
          this.touchMove.x = 0;
          this.touchMove.y = 0;
          knob.style.transform = 'translate(0, 0)';
        }
      }
    };
    moveZone.addEventListener('touchend', endMove, { passive: true });
    moveZone.addEventListener('touchcancel', endMove, { passive: true });

    // Look drag
    let lookTouchId: number | null = null;
    let lastLook = { x: 0, y: 0 };
    lookZone.addEventListener(
      'touchstart',
      (e) => {
        if (lookTouchId !== null) return;
        const t = e.changedTouches[0];
        lookTouchId = t.identifier;
        lastLook = { x: t.clientX, y: t.clientY };
      },
      { passive: true }
    );
    lookZone.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === lookTouchId && this.local.alive) {
            const dx = t.clientX - lastLook.x;
            const dy = t.clientY - lastLook.y;
            lastLook = { x: t.clientX, y: t.clientY };
            this.local.yaw -= dx * 0.0055;
            this.local.pitch = Math.max(-1.25, Math.min(1.25, this.local.pitch - dy * 0.0045));
          }
        }
      },
      { passive: true }
    );
    const endLook = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === lookTouchId) lookTouchId = null;
      }
    };
    lookZone.addEventListener('touchend', endLook, { passive: true });
    lookZone.addEventListener('touchcancel', endLook, { passive: true });

    // Touch action buttons
    fireBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.sound.unlock();
      this.touchFiring = true;
    });
    fireBtn.addEventListener('touchend', () => (this.touchFiring = false));
    fireBtn.addEventListener('touchcancel', () => (this.touchFiring = false));

    jetBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.touchJet = true;
      if (this.grounded && this.local.alive) {
        this.local.vy = 8.4;
        this.grounded = false;
      }
    });
    jetBtn.addEventListener('touchend', () => (this.touchJet = false));
    jetBtn.addEventListener('touchcancel', () => (this.touchJet = false));

    dashBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.triggerDash();
    });
    reloadBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.startReload();
    });
  }

  private startReload() {
    if (this.reloading || this.ammo >= MAX_AMMO || !this.local.alive) return;
    this.reloading = true;
    this.reloadTimer = 1.25;
    this.sound.playReload();
  }

  private triggerDash() {
    if (this.dashCooldown > 0 || !this.local.alive) return;
    this.dashCooldown = 3.2;
    const forwardX = -Math.sin(this.local.yaw);
    const forwardZ = -Math.cos(this.local.yaw);
    const rightX = Math.cos(this.local.yaw);
    const rightZ = -Math.sin(this.local.yaw);

    let ix = this.touchMove.x;
    let iz = this.touchMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (Math.hypot(ix, iz) < 0.1) iz = -1;

    const len = Math.max(0.01, Math.hypot(ix, iz));
    const dx = (forwardX * (-iz / len) + rightX * (ix / len)) * 18.5;
    const dz = (forwardZ * (-iz / len) + rightZ * (ix / len)) * 18.5;
    this.local.vx = dx;
    this.local.vz = dz;
    this.local.vy = Math.max(this.local.vy, 3.8);
    this.sound.playDash();
  }

  private getAllCombatants(): CombatantState[] {
    const arr: CombatantState[] = [];
    if (this.inMatch) arr.push(this.local);
    for (const p of this.remotePeers.values()) arr.push(p);
    for (const b of this.bots.values()) arr.push(b);
    return arr;
  }

  private fireLocalWeapon() {
    if (this.reloading || this.ammo <= 0 || this.fireCooldown > 0 || !this.local.alive) return;
    this.ammo -= 1;
    this.fireCooldown = 0.098;
    this.spread = Math.min(18, this.spread + 1.8);
    this.weapon.triggerFire();
    this.sound.playGunshot(0);

    const origin = new THREE.Vector3(this.local.x, this.local.y + 1.56, this.local.z);
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(
      new THREE.Euler(this.local.pitch, this.local.yaw, 0, 'YXZ')
    );

    // Subtle mobile aim-assist cone for smooth phone shooting
    if (this.isTouchDevice) {
      let bestDir: THREE.Vector3 | null = null;
      let bestDot = 0.992;
      for (const c of this.getAllCombatants()) {
        if (!c.alive || c.team === this.local.team) continue;
        const toTarget = new THREE.Vector3(c.x, c.y + 1.25, c.z).sub(origin).normalize();
        const dot = dir.dot(toTarget);
        if (dot > bestDot) {
          bestDot = dot;
          bestDir = toTarget;
        }
      }
      if (bestDir) dir.lerp(bestDir, 0.55).normalize();
    }

    // Slight recoil dispersion
    const jitter = 0.008;
    dir.x += (Math.random() - 0.5) * jitter;
    dir.y += (Math.random() - 0.5) * jitter;
    dir.z += (Math.random() - 0.5) * jitter;
    dir.normalize();

    const wallDist = raycastColliders(origin, dir, 90, this.arena.colliders);

    // Check enemy cylinder/head hitboxes
    let hitTarget: CombatantState | null = null;
    let hitDist = wallDist;
    let headshot = false;

    for (const c of this.getAllCombatants()) {
      if (!c.alive || c.id === this.local.id || c.team === this.local.team) continue;
      const toC = new THREE.Vector3(c.x - origin.x, 0, c.z - origin.z);
      const t = (c.x - origin.x) * dir.x + (c.y + 1.1 - origin.y) * dir.y + (c.z - origin.z) * dir.z;
      if (t <= 0.3 || t >= hitDist) continue;
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      const horizDist = Math.hypot(px - c.x, pz - c.z);

      if (py >= c.y + 1.38 && py <= c.y + 1.98 && horizDist <= 0.42) {
        hitDist = t;
        hitTarget = c;
        headshot = true;
      } else if (py >= c.y + 0.05 && py <= c.y + 1.48 && horizDist <= 0.62 && toC.length() < 90) {
        hitDist = t;
        hitTarget = c;
        headshot = false;
      }
    }

    const endPoint = origin.clone().addScaledVector(dir, hitDist);
    const muzzleWorld = new THREE.Vector3(0.24, -0.18, -0.82).applyMatrix4(this.camera.matrixWorld);
    this.spawnTracer(muzzleWorld, endPoint, this.local.team);
    this.net.sendShoot({
      shooterId: this.local.id,
      team: this.local.team,
      ox: muzzleWorld.x,
      oy: muzzleWorld.y,
      oz: muzzleWorld.z,
      tx: endPoint.x,
      ty: endPoint.y,
      tz: endPoint.z,
    });

    if (hitTarget) {
      const damage = headshot ? 32 : 20;
      const willKill = hitTarget.hp + hitTarget.shield <= damage;
      this.hud.flashHitmarker(willKill);
      this.sound.playHitmarker(willKill, headshot);

      if (hitTarget.isBot) {
        this.applyDamageToEntity(hitTarget, damage, this.local.id, this.local.name, this.local.team, headshot);
      } else {
        this.net.sendHit({
          attackerId: this.local.id,
          attackerName: this.local.name,
          attackerTeam: this.local.team,
          targetId: hitTarget.id,
          damage,
          headshot,
        });
      }
    }

    if (this.ammo === 0) {
      this.startReload();
    }
  }

  private applyDamageToEntity(
    target: CombatantState,
    damage: number,
    attackerId: string,
    attackerName: string,
    attackerTeam: TeamId,
    headshot: boolean
  ) {
    if (!target.alive) return;
    let rem = damage;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, rem);
      target.shield -= absorbed;
      rem -= absorbed;
    }
    target.hp -= rem;

    if (target.id === this.local.id) {
      this.lastDamageTakenAt = this.elapsed;
      this.hud.flashDamage();
    }

    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      target.deaths += 1;
      target.respawnAt = Date.now() + 3000;
      if (target.id === this.local.id) {
        this.lastKillerName = attackerName;
        this.hud.setRespawnState(true, attackerName, 3.0);
      }

      if (attackerId === this.local.id) {
        this.local.kills += 1;
        this.hud.showBanner(
          headshot ? `HEADSHOT ELIMINATION · +5` : `ELIMINATED ${target.name} · +5`,
          attackerTeam === 'ember' ? '#e85a2a' : '#2f7cf6'
        );
      } else {
        const botAttacker = this.bots.get(attackerId);
        if (botAttacker) botAttacker.kills += 1;
      }

      if (this.net.isHost() && !this.match.winner) {
        if (attackerTeam === 'ember') this.match.emberScore += 5;
        else this.match.cobaltScore += 5;
      }

      this.hud.pushKillfeed(attackerName, attackerTeam, target.name, target.team, headshot);
      this.net.sendKill({
        killerId: attackerId,
        killerName: attackerName,
        killerTeam: attackerTeam,
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        headshot,
      });
    }
  }

  private handleIncomingHit(
    attackerId: string,
    attackerName: string,
    attackerTeam: TeamId,
    targetId: string,
    damage: number,
    headshot: boolean
  ) {
    if (targetId === this.local.id && this.inMatch) {
      this.applyDamageToEntity(this.local, damage, attackerId, attackerName, attackerTeam, headshot);
    } else if (this.net.isHost()) {
      const bot = this.bots.get(targetId);
      if (bot) {
        this.applyDamageToEntity(bot, damage, attackerId, attackerName, attackerTeam, headshot);
      }
    }
  }

  private handleKillBroadcast(
    killerName: string,
    killerTeam: TeamId,
    victimId: string,
    victimName: string,
    victimTeam: TeamId,
    headshot: boolean
  ) {
    this.hud.pushKillfeed(killerName, killerTeam, victimName, victimTeam, headshot);
    if (this.net.isHost() && !this.match.winner && victimId !== this.local.id && !this.bots.has(victimId)) {
      if (killerTeam === 'ember') this.match.emberScore += 5;
      else this.match.cobaltScore += 5;
    }
  }

  private handleRemoteShoot(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    team: TeamId
  ) {
    const start = new THREE.Vector3(ox, oy, oz);
    const end = new THREE.Vector3(tx, ty, tz);
    this.spawnTracer(start, end, team);
    const dist = start.distanceTo(new THREE.Vector3(this.local.x, this.local.y + 1.5, this.local.z));
    this.sound.playGunshot(dist);
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3, team: TeamId) {
    const delta = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.2, delta.length());
    const geo = new THREE.CylinderGeometry(0.022, 0.022, len, 5);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: team === 'ember' ? 0xffa04a : 0x62d6ff,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).addScaledVector(delta, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.09, maxLife: 0.09 });
  }

  private updateLocalPlayer(dt: number) {
    if (!this.local.alive) {
      const rem = (this.local.respawnAt - Date.now()) / 1000;
      this.hud.setRespawnState(true, this.lastKillerName, rem);
      if (rem <= 0) {
        this.respawnLocal();
      }
      return;
    }

    // Shield regen after 4s out of combat
    if (this.elapsed - this.lastDamageTakenAt > 4.0 && this.local.shield < this.local.maxShield) {
      this.local.shield = Math.min(this.local.maxShield, this.local.shield + dt * 12);
    }

    // Cooldowns
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.spread = Math.max(6, this.spread - dt * 24);

    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo = MAX_AMMO;
      }
    }

    // Movement input
    let ix = this.touchMove.x;
    let iz = this.touchMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;

    const mag = Math.hypot(ix, iz);
    if (mag > 1) {
      ix /= mag;
      iz /= mag;
    }

    const forwardX = -Math.sin(this.local.yaw);
    const forwardZ = -Math.cos(this.local.yaw);
    const rightX = Math.cos(this.local.yaw);
    const rightZ = -Math.sin(this.local.yaw);

    const speed = 8.4;
    const targetVx = (forwardX * -iz + rightX * ix) * speed;
    const targetVz = (forwardZ * -iz + rightZ * ix) * speed;
    const accel = this.grounded ? 14 : 6;
    this.local.vx += (targetVx - this.local.vx) * Math.min(1, dt * accel);
    this.local.vz += (targetVz - this.local.vz) * Math.min(1, dt * accel);

    // Wing-Jets vertical thrust
    const wantsJet = (this.keys.has('Space') || this.touchJet) && !this.grounded && this.jetFuel > 0.04;
    if (wantsJet) {
      this.local.vy = Math.min(10.5, this.local.vy + 30 * dt);
      this.jetFuel = Math.max(0, this.jetFuel - dt * 0.56);
      this.local.jetActive = true;
      if (this.elapsed - this.lastJetSfxAt > 0.14) {
        this.lastJetSfxAt = this.elapsed;
        this.sound.playJetBurst();
      }
    } else {
      this.local.vy -= 21 * dt;
      this.local.jetActive = false;
      const regen = this.grounded ? 0.55 : 0.18;
      this.jetFuel = Math.min(1, this.jetFuel + dt * regen);
    }

    // Jump pads
    for (const pad of this.arena.jumpPads) {
      if (Math.hypot(this.local.x - pad.x, this.local.z - pad.z) < pad.radius && Math.abs(this.local.y - pad.y) < 1.2) {
        this.local.vy = pad.boostY;
        this.local.vx += pad.boostX;
        this.local.vz += pad.boostZ;
        this.grounded = false;
        this.sound.playJumpPad();
      }
    }

    const pos = { x: this.local.x, y: this.local.y, z: this.local.z };
    const vel = { x: this.local.vx, y: this.local.vy, z: this.local.vz };
    const res = resolveEntityPhysics(pos, vel, dt, this.arena.colliders, this.arena.worldLimit);
    this.local.x = pos.x;
    this.local.y = pos.y;
    this.local.z = pos.z;
    this.local.vx = vel.x;
    this.local.vy = vel.y;
    this.local.vz = vel.z;
    this.grounded = res.grounded;

    // Camera sync (reset roll to 0 after lobby lookAt!)
    this.camera.position.set(this.local.x, this.local.y + 1.58, this.local.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.local.pitch, this.local.yaw, 0, 'YXZ');

    // Firing
    if ((this.mouseDown || this.touchFiring) && !this.match.winner) {
      this.fireLocalWeapon();
    }

    this.weapon.update(dt, Math.hypot(this.local.vx, this.local.vz), this.grounded, this.reloading);

    // Network broadcast at 20Hz
    if (this.elapsed - this.lastNetStateSentAt >= 0.05) {
      this.lastNetStateSentAt = this.elapsed;
      this.local.lastUpdated = Date.now();
      this.net.sendPlayerState(this.local);
    }
  }

  private updateHostSimulation(dt: number) {
    if (!this.net.isHost()) return;

    const teamSize = this.match.mode === '1v1' ? 1 : 3;
    const humanCounts: Record<TeamId, number> = { ember: 0, cobalt: 0 };
    if (this.inMatch) humanCounts[this.local.team] += 1;
    for (const p of this.remotePeers.values()) humanCounts[p.team] += 1;

    this.botManager.ensureRoster(this.bots, humanCounts, teamSize, this.arena);

    const all = this.getAllCombatants();
    this.botManager.updateBots(this.bots, all, this.arena, dt, this.elapsed, (bot, origin, hitPoint, target, dmg, hs) => {
      this.spawnTracer(origin, hitPoint, bot.team);
      this.net.sendShoot({
        shooterId: bot.id,
        team: bot.team,
        ox: origin.x,
        oy: origin.y,
        oz: origin.z,
        tx: hitPoint.x,
        ty: hitPoint.y,
        tz: hitPoint.z,
      });
      const dist = origin.distanceTo(new THREE.Vector3(this.local.x, this.local.y + 1.5, this.local.z));
      if (this.inMatch) this.sound.playGunshot(dist);

      if (target && dmg > 0) {
        if (target.id === this.local.id || target.isBot) {
          this.applyDamageToEntity(target, dmg, bot.id, bot.name, bot.team, hs);
        } else {
          this.net.sendHit({
            attackerId: bot.id,
            attackerName: bot.name,
            attackerTeam: bot.team,
            targetId: target.id,
            damage: dmg,
            headshot: hs,
          });
        }
      }
    });

    // Authoritative match clock & Node 09 capture
    if (!this.match.winner && this.inMatch) {
      this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);

      let emberIn = 0;
      let cobaltIn = 0;
      for (const c of all) {
        if (!c.alive || c.y > 4.2) continue;
        if (Math.hypot(c.x, c.z) <= this.arena.nodeRadius) {
          if (c.team === 'ember') emberIn++;
          else cobaltIn++;
        }
      }
      this.match.node.emberInZone = emberIn;
      this.match.node.cobaltInZone = cobaltIn;
      this.match.node.contested = emberIn > 0 && cobaltIn > 0;

      if (!this.match.node.contested) {
        if (emberIn > 0) {
          this.match.node.progress = Math.min(100, this.match.node.progress + dt * (18 + emberIn * 6));
        } else if (cobaltIn > 0) {
          this.match.node.progress = Math.max(-100, this.match.node.progress - dt * (18 + cobaltIn * 6));
        }
      }

      if (this.match.node.progress >= 65) this.match.node.owner = 'ember';
      else if (this.match.node.progress <= -65) this.match.node.owner = 'cobalt';
      else if (Math.abs(this.match.node.progress) < 20) this.match.node.owner = 'neutral';

      if (this.match.node.owner !== this.prevNodeOwner) {
        this.prevNodeOwner = this.match.node.owner;
        if (this.match.node.owner !== 'neutral') {
          this.sound.playNodeCaptured();
          this.hud.showBanner(
            `NODE 09 CAPTURED BY ${this.match.node.owner.toUpperCase()}`,
            this.match.node.owner === 'ember' ? '#e85a2a' : '#2f7cf6'
          );
        }
      }

      if (this.match.node.owner === 'ember') this.match.emberScore += dt * 3.2;
      else if (this.match.node.owner === 'cobalt') this.match.cobaltScore += dt * 3.2;

      if (this.match.emberScore >= this.match.scoreLimit) {
        this.match.emberScore = this.match.scoreLimit;
        this.match.winner = 'ember';
      } else if (this.match.cobaltScore >= this.match.scoreLimit) {
        this.match.cobaltScore = this.match.scoreLimit;
        this.match.winner = 'cobalt';
      } else if (this.match.timeRemaining <= 0) {
        this.match.winner =
          this.match.emberScore > this.match.cobaltScore
            ? 'ember'
            : this.match.cobaltScore > this.match.emberScore
              ? 'cobalt'
              : 'draw';
      }

      if (this.match.winner) {
        if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
        this.hud.showVictory(this.match, this.getAllCombatants());
      }
    }

    // Broadcast host sync at 14Hz
    if (this.elapsed - this.lastHostSyncAt >= 0.07) {
      this.lastHostSyncAt = this.elapsed;
      this.net.sendHostSync(this.match, Array.from(this.bots.values()));
    }
  }

  private syncVisuals(dt: number) {
    const activeIds = new Set<string>();
    const all = this.getAllCombatants();

    for (const c of all) {
      if (this.inMatch && c.id === this.local.id) continue;
      activeIds.add(c.id);
      let vis = this.visuals.get(c.id);
      if (!vis) {
        vis = new OperativeVisual(c.team, c.name, this.assets);
        vis.root.position.set(c.x, c.y, c.z);
        this.scene.add(vis.root);
        this.visuals.set(c.id, vis);
      }
      vis.update(c, dt, this.elapsed, c.team === this.local.team);
    }

    for (const [id, vis] of Array.from(this.visuals.entries())) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(id);
      }
    }

    // Fade out tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mesh.geometry.dispose();
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.mesh.material as THREE.MeshBasicMaterial).opacity = tr.life / tr.maxLife;
      }
    }
  }

  private handleResize() {
    const portrait = window.innerWidth < window.innerHeight;
    this.camera.fov = portrait ? 84 : 74;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.weapon.setCompactViewport(portrait);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private loop = () => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this.updateHostSimulation(dt);

    if (this.inMatch) {
      this.updateLocalPlayer(dt);
      this.hud.update(
        dt,
        this.local,
        this.getAllCombatants(),
        this.match,
        this.arena,
        this.jetFuel,
        Math.max(0, 1 - this.dashCooldown / 3.2),
        this.ammo,
        MAX_AMMO,
        this.reloading,
        this.spread
      );
    } else {
      // Smooth heroic orbiting camera over sunlit rooftop arena while in Lobby
      const ang = this.elapsed * 0.16;
      this.camera.position.set(Math.cos(ang) * 28, 16.5 + Math.sin(this.elapsed * 0.3) * 1.4, Math.sin(ang) * 28);
      this.camera.lookAt(0, 3.2, 0);
    }

    this.arena.updateVisuals(this.elapsed, this.match.node.owner, this.match.node.contested);
    this.syncVisuals(dt);
    this.renderer.render(this.scene, this.camera);
  };
}

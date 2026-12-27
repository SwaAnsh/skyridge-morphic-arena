import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { LoadedMorphicAssets } from '../assets/assetLoader';
import { BotManager } from '../ai/botController';
import { SoundEngine } from '../audio/soundEngine';
import { FirstPersonWeapon, OperativeVisual } from '../entities/operativeVisual';
import { MultiplayerClient, type PeerInfo } from '../net/multiplayer';
import { createPostFxPipeline, type PostFxPipeline } from '../render/postfx';
import {
  WEAPONS,
  type BoxCollider,
  type CombatantState,
  type GameMode,
  type MatchState,
  type SmokeCloudState,
  type TeamId,
  type WeaponId,
} from '../types';
import { HudController } from '../ui/hud';
import {
  buildValorantArena,
  raycastColliders,
  resolveEntityPhysics,
  type ArenaData,
} from '../world/arenaBuilder';

interface TracerVisual {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface SparkVisual {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

const BUY_PHASE_MS = 3500;
const LIVE_ROUND_MS = 90000;
const SPIKE_FUSE_MS = 35000;
const ROUND_END_MS = 3200;
const ROUNDS_TO_WIN = 5;

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private postFx: PostFxPipeline;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private arena: ArenaData;
  private assets: LoadedMorphicAssets;
  private sound = new SoundEngine();
  private hud: HudController;
  private net: MultiplayerClient;
  private botManager = new BotManager();
  private weapon: FirstPersonWeapon;
  private bulletHoles: THREE.Mesh[] = [];

  private mode: GameMode = '3v3';
  private roomCode = '';
  private selectedTeam: TeamId = 'ember';
  private inMatch = false;
  private pointerLocked = false;
  private isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);

  private local: CombatantState;
  private remotePeers = new Map<string, CombatantState>();
  private bots = new Map<string, CombatantState>();
  private visuals = new Map<string, OperativeVisual>();
  private smokeMeshes = new Map<string, THREE.Mesh>();
  private tracers: TracerVisual[] = [];
  private sparks: SparkVisual[] = [];

  private match: MatchState = {
    mode: '3v3',
    round: 1,
    roundsToWin: ROUNDS_TO_WIN,
    phase: 'buy',
    phaseEndsAt: Date.now() + BUY_PHASE_MS,
    emberRounds: 0,
    cobaltRounds: 0,
    lastRoundWinner: null,
    lastRoundReason: '',
    spike: { planted: false, site: null, x: 0, y: 0, z: 0, detonateAt: 0, defusingBy: null, defuseProgress: 0 },
    smokes: [],
    winner: null,
  };

  // Inputs & Weapons
  private keys = new Set<string>();
  private mouseDown = false;
  private rightMouseDown = false;
  private touchMove = { x: 0, y: 0 };
  private touchFiring = false;
  private touchAds = false;
  private touchSpikeHold = false;
  private grounded = true;

  private activeWeapon: WeaponId = 'vandal';
  private ammoByWeapon: Record<WeaponId, number> = {
    vandal: WEAPONS.vandal.magSize,
    spectre: WEAPONS.spectre.magSize,
    operator: WEAPONS.operator.magSize,
  };
  private reloading = false;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private spread = 4;
  private currentFov = 74;

  // Abilities
  private smokeCharges = 2;
  private updraftCd = 0;
  private dashCd = 0;

  // Spike Plant/Defuse Hold progress
  private spikeActionProgress = 0;
  private killsThisRound = 0;
  private lastKillerName = '';
  private lastRoundObserved = 0;
  private lastPhaseObserved = '';
  private lastSpikeBeepAt = 0;
  private lastNetStateSentAt = 0;
  private lastHostSyncAt = 0;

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
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xe4d2b4, 0.0068);

    // Real 360° Morphic Golden-Hour Mediterranean Skybox HDRI for sky + metallic/stone IBL reflections!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    if (assets.skyboxTexture) {
      this.scene.background = assets.skyboxTexture;
      this.scene.backgroundIntensity = 1.05;
      this.scene.environment = pmrem.fromEquirectangular(assets.skyboxTexture).texture;
      this.scene.environmentIntensity = 0.85;
    } else {
      this.scene.background = new THREE.Color(0xcde0f0);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.65;
    }
    pmrem.dispose();

    const portrait = window.innerWidth < window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(portrait ? 84 : 74, window.innerWidth / window.innerHeight, 0.1, 260);
    this.scene.add(this.camera);

    // Warm Golden-Hour Mediterranean Directional Sun + Sky/Terracotta Bounce Light
    const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x9c724d, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe1b0, 2.85);
    sun.position.set(34, 48, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 140;
    sun.shadow.camera.left = -40;
    sun.shadow.camera.right = 40;
    sun.shadow.camera.top = 40;
    sun.shadow.camera.bottom = -40;
    sun.shadow.bias = -0.00045;
    this.scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0x7ab4ec, 0.48);
    rimLight.position.set(-32, 22, -26);
    this.scene.add(rimLight);

    this.postFx = createPostFxPipeline(this.renderer, this.scene, this.camera, this.isTouchDevice);

    this.arena = buildValorantArena(assets);
    this.scene.add(this.arena.group);

    this.weapon = new FirstPersonWeapon(assets);
    this.weapon.group.visible = false;
    this.weapon.setCompactViewport(portrait);
    this.camera.add(this.weapon.group);

    this.net = new MultiplayerClient({
      onStatusChange: (status, detail) => this.updateNetStatusUI(status, detail),
      onPeersChange: (peers, isHost) => this.handlePeersChange(peers, isHost),
      onRemotePlayerState: (st) => this.remotePeers.set(st.id, { ...st, lastUpdated: Date.now() }),
      onHostSync: (pkt) => this.handleHostSync(pkt.match, pkt.bots),
      onShoot: (ev) => this.handleRemoteShoot(ev.ox, ev.oy, ev.oz, ev.tx, ev.ty, ev.tz, ev.team, ev.weapon),
      onHit: (ev) => this.handleIncomingHit(ev.attackerId, ev.attackerName, ev.attackerTeam, ev.targetId, ev.damage, ev.headshot, ev.weapon),
      onKill: (ev) => this.handleKillBroadcast(ev.killerName, ev.killerTeam, ev.victimName, ev.victimTeam, ev.headshot, ev.weapon),
      onSmoke: (ev) => this.addSmoke(ev.smoke),
      onSpike: (ev) => this.handleSpikeEvent(ev.action, ev.site, ev.x, ev.y, ev.z, ev.byName),
      onRematch: (ev) => this.startFreshMatch(ev.mode),
    });

    this.local = this.createLocalState('SKIRR', 'ember');

    this.hud = new HudController({
      onCopyInvite: () => this.copyInviteLink(),
      onOpenMenu: () => this.openLobbyMenu(),
      onResumeLock: () => this.requestPointerLock(),
      onRematch: () => {
        this.startFreshMatch(this.mode);
        this.net.sendRematch(this.mode);
      },
      onBackLobby: () => this.openLobbyMenu(),
      onSelectWeapon: (w) => this.selectWeapon(w),
      onTriggerAbility: (ab) => {
        if (ab === 'smoke') this.triggerSmoke();
        else if (ab === 'updraft') this.triggerUpdraft();
        else if (ab === 'dash') this.triggerDash();
      },
    });
    this.hud.renderAssetList(assets.manifest);

    this.setupInputs();
    this.setupLobbyBindings();

    // Start live preview skirmish in background immediately!
    this.match.phase = 'live';
    this.match.phaseEndsAt = Date.now() + LIVE_ROUND_MS;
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
      weapon: this.activeWeapon,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: team === 'ember' ? Math.PI : 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      armor: 50,
      maxArmor: 50,
      alive: true,
      crouching: false,
      jetActive: false,
      kills: 0,
      deaths: 0,
      lastUpdated: Date.now(),
    };
  }

  private setupLobbyBindings() {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    // Generate a FRESH unique room code unless joining via invite link — prevents stale-peer collisions!
    const randomRoom = `VAL${Math.floor(100 + Math.random() * 899)}`;
    this.roomCode = (urlRoom || randomRoom).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);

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
        this.net.updateIdentity(this.local.name, this.selectedTeam, this.mode);
      });
    });

    teamBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTeam = (btn.dataset.team as TeamId) || 'ember';
        teamBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    roomInput.addEventListener('change', () => {
      const next = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || randomRoom;
      roomInput.value = next;
      if (next !== this.roomCode) {
        this.roomCode = next;
        this.syncUrlParams();
        this.net.connect(this.roomCode, this.local.name, this.selectedTeam, this.mode);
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
      const nextRoom = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || this.roomCode;
      if (nextRoom !== this.roomCode) {
        this.roomCode = nextRoom;
        this.net.connect(this.roomCode, callsign, this.selectedTeam, this.mode);
      }
      this.deployIntoMatch(callsign);
    });

    this.syncUrlParams();
    this.net.connect(this.roomCode, this.local.name, this.selectedTeam, this.mode);
  }

  private syncUrlParams() {
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomCode);
    url.searchParams.set('mode', this.mode);
    window.history.replaceState({}, '', url.toString());
  }

  private copyInviteLink() {
    this.syncUrlParams();
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    const btn = document.getElementById('copy-link-btn');
    if (btn) {
      btn.textContent = 'Copied!';
      window.setTimeout(() => (btn.textContent = 'Copy invite'), 1600);
    }
    this.hud.showBanner(`INVITE COPIED · ROOM ${this.roomCode}`, '#2fd4c6');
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
      if (!activeIds.has(id)) this.remotePeers.delete(id);
    }
    if (pill) {
      const n = peers.length;
      pill.textContent = n === 1 ? '1 online · bots ready' : `${n} players live · bots fill rest`;
    }
  }

  private handleHostSync(remoteMatch: MatchState, remoteBots: CombatantState[]) {
    const prevRound = this.match.round;
    const prevPhase = this.match.phase;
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

    if (this.inMatch && (remoteMatch.round !== prevRound || (remoteMatch.phase === 'buy' && prevPhase !== 'buy'))) {
      this.respawnLocalForRound();
    }
    if (this.match.winner && this.inMatch) {
      this.hud.showVictory(this.match, this.getAllCombatants());
    } else {
      this.hud.hideVictory();
    }
  }

  private deployIntoMatch(callsign: string) {
    this.sound.unlock();
    this.sound.setBgmDuck(true);
    this.local = this.createLocalState(callsign, this.selectedTeam);
    this.inMatch = true;
    this.syncUrlParams();
    this.net.updateIdentity(callsign, this.selectedTeam, this.mode);

    document.getElementById('lobby-overlay')?.classList.add('hidden');
    this.hud.hideVictory();
    this.hud.setVisible(true, this.isTouchDevice);
    this.hud.setRoomTag(this.roomCode);
    this.hud.setHeroIdentity(
      callsign,
      this.selectedTeam,
      this.selectedTeam === 'ember' ? this.assets.portraitEmberUrl : this.assets.portraitCobaltUrl
    );
    this.selectWeapon('vandal');
    this.weapon.setTeamAccent(this.selectedTeam);
    this.weapon.group.visible = true;

    if (this.net.isHost()) {
      this.startFreshMatch(this.mode);
    } else {
      this.respawnLocalForRound();
    }

    if (!this.isTouchDevice) {
      this.requestPointerLock();
    }
  }

  private startFreshMatch(mode: GameMode) {
    this.mode = mode;
    this.local.kills = 0;
    this.local.deaths = 0;
    this.match = {
      mode,
      round: 1,
      roundsToWin: ROUNDS_TO_WIN,
      phase: 'buy',
      phaseEndsAt: Date.now() + BUY_PHASE_MS,
      emberRounds: 0,
      cobaltRounds: 0,
      lastRoundWinner: null,
      lastRoundReason: '',
      spike: { planted: false, site: null, x: 0, y: 0, z: 0, detonateAt: 0, defusingBy: null, defuseProgress: 0 },
      smokes: [],
      winner: null,
    };
    this.clearAllSmokes();
    this.bots.clear();
    const teamSize = mode === '1v1' ? 1 : 3;
    const humanCounts: Record<TeamId, number> = { ember: 0, cobalt: 0 };
    if (this.inMatch) humanCounts[this.local.team] += 1;
    for (const p of this.remotePeers.values()) humanCounts[p.team] += 1;
    this.botManager.ensureRoster(this.bots, humanCounts, teamSize, this.arena);
    this.botManager.resetForNewRound(this.bots, this.arena);
    this.respawnLocalForRound();
    this.hud.hideVictory();
    this.hud.showBanner('ROUND 1 · PICK WEAPON (1/2/3) — BARRIERS DROP IN 3s', '#2fd4c6');
    this.sound.playRoundHorn(false);
    if (!this.isTouchDevice && this.inMatch) this.requestPointerLock();
  }

  private startNextRound() {
    this.match.round += 1;
    this.match.phase = 'buy';
    this.match.phaseEndsAt = Date.now() + BUY_PHASE_MS;
    this.match.spike = {
      planted: false,
      site: null,
      x: 0,
      y: 0,
      z: 0,
      detonateAt: 0,
      defusingBy: null,
      defuseProgress: 0,
    };
    this.match.smokes = [];
    this.clearAllSmokes();
    this.botManager.resetForNewRound(this.bots, this.arena);
    this.respawnLocalForRound();
    this.hud.showBanner(`ROUND ${this.match.round} · BUY PHASE`, '#2fd4c6');
    this.sound.playRoundHorn(false);
  }

  private respawnLocalForRound() {
    const spawns = this.arena.spawnPoints[this.local.team];
    const sp = spawns[0];
    this.local.x = sp.x;
    this.local.y = sp.y;
    this.local.z = sp.z;
    this.local.vx = 0;
    this.local.vy = 0;
    this.local.vz = 0;
    this.local.yaw = this.local.team === 'ember' ? Math.PI : 0;
    this.local.pitch = 0;
    this.local.hp = this.local.maxHp;
    this.local.armor = this.local.maxArmor;
    this.local.alive = true;
    this.local.crouching = false;
    this.ammoByWeapon = {
      vandal: WEAPONS.vandal.magSize,
      spectre: WEAPONS.spectre.magSize,
      operator: WEAPONS.operator.magSize,
    };
    this.reloading = false;
    this.smokeCharges = 2;
    this.updraftCd = 0;
    this.dashCd = 0;
    this.killsThisRound = 0;
    this.spikeActionProgress = 0;
    this.hud.setSpectatorState(false, '');
    this.hud.setScoped(false);
  }

  private selectWeapon(w: WeaponId) {
    this.activeWeapon = w;
    this.local.weapon = w;
    this.reloading = false;
    this.weapon.setWeapon(w);
    this.hud.setActiveWeaponUI(w);
  }

  private openLobbyMenu() {
    this.inMatch = false;
    this.sound.setBgmDuck(false);
    this.weapon.group.visible = false;
    this.hud.setScoped(false);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    this.hud.setVisible(false, false);
    this.hud.hideVictory();
    document.getElementById('lobby-overlay')?.classList.remove('hidden');
  }

  private requestPointerLock() {
    if (this.isTouchDevice) return;
    try {
      const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore in restricted/headless contexts
    }
  }

  private setupInputs() {
    window.addEventListener('contextmenu', (e) => {
      if (this.inMatch) e.preventDefault();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.inMatch) return;
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.selectWeapon('vandal');
      if (e.code === 'Digit2') this.selectWeapon('spectre');
      if (e.code === 'Digit3') this.selectWeapon('operator');
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'KeyE') this.triggerDash();
      if (e.code === 'KeyQ') this.triggerUpdraft();
      if (e.code === 'KeyC') this.triggerSmoke();
      if (e.code === 'Space' && this.grounded && this.local.alive) {
        this.local.vy = 7.9;
        this.grounded = false;
      }
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.inMatch && !this.isTouchDevice && !this.match.winner) {
        this.hud.setResumePrompt(!this.pointerLocked);
      } else {
        this.hud.setResumePrompt(false);
      }
      if (!this.pointerLocked) {
        this.mouseDown = false;
        this.rightMouseDown = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.inMatch || !this.pointerLocked || !this.local.alive) return;
      const scoped = this.rightMouseDown && WEAPONS[this.activeWeapon].scoped;
      const sens = scoped ? 0.00095 : this.rightMouseDown ? 0.0016 : 0.0022;
      this.local.yaw -= e.movementX * sens;
      this.local.pitch = Math.max(-1.32, Math.min(1.32, this.local.pitch - e.movementY * sens));
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.inMatch) return;
      if (!this.isTouchDevice && !this.pointerLocked) return;
      this.sound.unlock();
      if (e.button === 0) {
        this.mouseDown = true;
        if (!WEAPONS[this.activeWeapon].auto) this.fireLocalWeapon();
      } else if (e.button === 2) {
        this.rightMouseDown = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightMouseDown = false;
    });

    // ==================== MOBILE DUAL-STICK TOUCH CONTROLS ====================
    const moveZone = document.getElementById('touch-move-zone')!;
    const knob = document.getElementById('touch-stick-knob')!;
    const lookZone = document.getElementById('touch-look-zone')!;
    const fireBtn = document.getElementById('touch-fire-btn')!;
    const adsBtn = document.getElementById('touch-ads-btn')!;
    const dashBtn = document.getElementById('touch-dash-btn')!;
    const smokeBtn = document.getElementById('touch-smoke-btn')!;
    const reloadBtn = document.getElementById('touch-reload-btn')!;
    const spikeBtn = document.getElementById('touch-spike-btn')!;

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
            this.touchMove.x = d > 1 ? (dx / d) * (clamped / maxR) : 0;
            this.touchMove.y = d > 1 ? (dy / d) * (clamped / maxR) : 0;
            knob.style.transform = `translate(${this.touchMove.x * 36}px, ${this.touchMove.y * 36}px)`;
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
            const sens = this.touchAds ? 0.0028 : 0.0052;
            this.local.yaw -= dx * sens;
            this.local.pitch = Math.max(-1.25, Math.min(1.25, this.local.pitch - dy * sens * 0.85));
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

    fireBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.sound.unlock();
      this.touchFiring = true;
      if (!WEAPONS[this.activeWeapon].auto) this.fireLocalWeapon();
    });
    fireBtn.addEventListener('touchend', () => (this.touchFiring = false));
    fireBtn.addEventListener('touchcancel', () => (this.touchFiring = false));

    adsBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.touchAds = !this.touchAds;
    });
    dashBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.triggerDash();
    });
    smokeBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.triggerSmoke();
    });
    reloadBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.startReload();
    });
    spikeBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.touchSpikeHold = true;
    });
    spikeBtn.addEventListener('touchend', () => (this.touchSpikeHold = false));
    spikeBtn.addEventListener('touchcancel', () => (this.touchSpikeHold = false));
  }

  private getActiveColliders(): BoxCollider[] {
    return this.match.phase === 'buy'
      ? [...this.arena.colliders, ...this.arena.buyBarrierColliders]
      : this.arena.colliders;
  }

  private startReload() {
    const spec = WEAPONS[this.activeWeapon];
    if (this.reloading || this.ammoByWeapon[this.activeWeapon] >= spec.magSize || !this.local.alive) return;
    this.reloading = true;
    this.reloadTimer = spec.reloadTime;
    this.sound.playReload();
  }

  private triggerDash() {
    if (this.dashCd > 0 || !this.local.alive) return;
    this.dashCd = 6.0;
    const fx = -Math.sin(this.local.yaw);
    const fz = -Math.cos(this.local.yaw);
    const rx = Math.cos(this.local.yaw);
    const rz = -Math.sin(this.local.yaw);

    let ix = this.touchMove.x;
    let iz = this.touchMove.y;
    if (this.keys.has('KeyW')) iz -= 1;
    if (this.keys.has('KeyS')) iz += 1;
    if (this.keys.has('KeyD')) ix += 1;
    if (this.keys.has('KeyA')) ix -= 1;
    if (Math.hypot(ix, iz) < 0.1) iz = -1;
    const len = Math.max(0.01, Math.hypot(ix, iz));
    this.local.vx = (fx * (-iz / len) + rx * (ix / len)) * 18.5;
    this.local.vz = (fz * (-iz / len) + rz * (ix / len)) * 18.5;
    this.local.vy = Math.max(this.local.vy, 3.0);
    this.sound.playDash();
  }

  private triggerUpdraft() {
    if (this.updraftCd > 0 || !this.local.alive) return;
    this.updraftCd = 7.5;
    this.local.vy = 13.8;
    this.grounded = false;
    this.sound.playUpdraft();
  }

  private triggerSmoke() {
    if (this.smokeCharges <= 0 || !this.local.alive || this.match.phase !== 'live') return;
    this.smokeCharges -= 1;
    const origin = new THREE.Vector3(this.local.x, this.local.y + 1.52, this.local.z);
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.local.pitch, this.local.yaw, 0, 'YXZ'));
    const dist = Math.min(18, raycastColliders(origin, dir, 18, this.getActiveColliders()) - 1.2);
    const pt = origin.clone().addScaledVector(dir, Math.max(3, dist));
    const smoke: SmokeCloudState = {
      id: `smk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      x: pt.x,
      y: Math.max(0, pt.y - 1.2),
      z: pt.z,
      radius: 3.4,
      expiresAt: Date.now() + 14000,
      team: this.local.team,
    };
    this.addSmoke(smoke);
    this.net.sendSmoke({ smoke });
    this.sound.playSmokeDeploy();
  }

  private addSmoke(smoke: SmokeCloudState) {
    if (this.match.smokes.some((s) => s.id === smoke.id)) return;
    this.match.smokes.push(smoke);
    const mat = new THREE.MeshStandardMaterial({
      color: smoke.team === 'ember' ? 0x624d5c : 0x456b7d,
      roughness: 0.95,
      transparent: true,
      opacity: 0.92,
    });
    const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(smoke.radius, 2), mat);
    sphere.position.set(smoke.x, smoke.y + 1.8, smoke.z);
    this.scene.add(sphere);
    this.smokeMeshes.set(smoke.id, sphere);
  }

  private clearAllSmokes() {
    for (const m of this.smokeMeshes.values()) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.smokeMeshes.clear();
  }

  private getAllCombatants(): CombatantState[] {
    const arr: CombatantState[] = [];
    if (this.inMatch) arr.push(this.local);
    for (const p of this.remotePeers.values()) arr.push(p);
    for (const b of this.bots.values()) arr.push(b);
    return arr;
  }

  private fireLocalWeapon() {
    const spec = WEAPONS[this.activeWeapon];
    if (
      this.reloading ||
      this.ammoByWeapon[this.activeWeapon] <= 0 ||
      this.fireCooldown > 0 ||
      !this.local.alive ||
      this.match.phase === 'round_end' ||
      this.match.winner
    ) {
      return;
    }

    this.ammoByWeapon[this.activeWeapon] -= 1;
    this.fireCooldown = spec.fireRate;
    const ads = this.rightMouseDown || this.touchAds;
    this.spread = Math.min(20, this.spread + (ads ? 1.4 : 2.6));
    this.weapon.triggerFire(spec.recoilKick);
    this.sound.playGunshot(this.activeWeapon, 0);

    // Subtle crisp vertical recoil pitch kick (classic Valorant rifle feel!)
    this.local.pitch = Math.min(1.32, this.local.pitch + spec.recoilKick * (ads ? 0.12 : 0.18));

    const eyeY = this.local.crouching ? 1.24 : 1.56;
    const origin = new THREE.Vector3(this.local.x, this.local.y + eyeY, this.local.z);
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(
      new THREE.Euler(this.local.pitch, this.local.yaw, 0, 'YXZ')
    );

    // Mobile gentle aim-assist
    if (this.isTouchDevice) {
      let bestDir: THREE.Vector3 | null = null;
      let bestDot = 0.99;
      for (const c of this.getAllCombatants()) {
        if (!c.alive || c.team === this.local.team) continue;
        const toT = new THREE.Vector3(c.x, c.y + 1.35, c.z).sub(origin).normalize();
        const dot = dir.dot(toT);
        if (dot > bestDot) {
          bestDot = dot;
          bestDir = toT;
        }
      }
      if (bestDir) dir.lerp(bestDir, 0.55).normalize();
    }

    // Running vs standing accuracy (Valorant core mechanic: stand still or crouch for laser accuracy!)
    const moveSpeed = Math.hypot(this.local.vx, this.local.vz);
    const movePenalty = moveSpeed > 1.8 && !this.local.crouching ? 0.022 : 0;
    const jitter = (ads ? spec.spreadAds : spec.spreadHip) + movePenalty;
    dir.x += (Math.random() - 0.5) * jitter;
    dir.y += (Math.random() - 0.5) * jitter;
    dir.z += (Math.random() - 0.5) * jitter;
    dir.normalize();

    const activeColliders = this.getActiveColliders();
    const wallDist = raycastColliders(origin, dir, 110, activeColliders);

    let hitTarget: CombatantState | null = null;
    let hitDist = wallDist;
    let headshot = false;

    for (const c of this.getAllCombatants()) {
      if (!c.alive || c.id === this.local.id || c.team === this.local.team) continue;
      const t = (c.x - origin.x) * dir.x + (c.y + 1.15 - origin.y) * dir.y + (c.z - origin.z) * dir.z;
      if (t <= 0.25 || t >= hitDist) continue;
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      const hDist = Math.hypot(px - c.x, pz - c.z);
      const topH = c.crouching ? 1.52 : 1.94;
      const headBot = c.crouching ? 1.05 : 1.38;

      if (py >= c.y + headBot && py <= c.y + topH && hDist <= 0.42) {
        hitDist = t;
        hitTarget = c;
        headshot = true;
      } else if (py >= c.y + 0.05 && py <= c.y + headBot + 0.08 && hDist <= 0.6) {
        hitDist = t;
        hitTarget = c;
        headshot = false;
      }
    }

    const endPoint = origin.clone().addScaledVector(dir, hitDist);
    const muzzleWorld = new THREE.Vector3(0.22, -0.16, -0.82).applyMatrix4(this.camera.matrixWorld);
    this.spawnTracer(muzzleWorld, endPoint, this.local.team, this.activeWeapon);
    this.spawnSparks(endPoint, hitTarget ? 0xff4655 : 0xffe4a0, hitTarget ? 9 : 5);
    if (!hitTarget && hitDist < 80) {
      this.spawnBulletMark(endPoint);
    }

    this.net.sendShoot({
      shooterId: this.local.id,
      team: this.local.team,
      weapon: this.activeWeapon,
      ox: muzzleWorld.x,
      oy: muzzleWorld.y,
      oz: muzzleWorld.z,
      tx: endPoint.x,
      ty: endPoint.y,
      tz: endPoint.z,
    });

    if (hitTarget) {
      const damage = headshot ? spec.damageHead : spec.damageBody;
      const willKill = hitTarget.hp + hitTarget.armor <= damage;
      if (willKill) this.killsThisRound += 1;

      this.hud.flashHitmarker(willKill);
      this.sound.playHit(headshot, willKill ? this.killsThisRound : 0);

      // Project 3D hit point onto screen for crisp floating damage numbers!
      const proj = endPoint.clone().project(this.camera);
      if (proj.z < 1) {
        const sx = (proj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-proj.y * 0.5 + 0.5) * window.innerHeight;
        this.hud.spawnDamageNumber(sx, sy, damage, headshot);
      }

      if (hitTarget.isBot) {
        this.botManager.alertBotDamaged(hitTarget.id, this.local.x, this.local.z, this.bots);
        this.applyDamage(hitTarget, damage, this.local.id, this.local.name, this.local.team, headshot, this.activeWeapon);
      } else {
        this.net.sendHit({
          attackerId: this.local.id,
          attackerName: this.local.name,
          attackerTeam: this.local.team,
          targetId: hitTarget.id,
          damage,
          headshot,
          weapon: this.activeWeapon,
        });
      }
    }

    if (this.ammoByWeapon[this.activeWeapon] === 0) {
      this.startReload();
    }
  }

  private applyDamage(
    target: CombatantState,
    damage: number,
    attackerId: string,
    attackerName: string,
    attackerTeam: TeamId,
    headshot: boolean,
    weapon: WeaponId
  ) {
    if (!target.alive) return;
    // Valorant armor absorbs 66% of incoming damage until depleted
    let rem = damage;
    if (target.armor > 0) {
      const absorb = Math.min(target.armor, Math.round(rem * 0.66));
      target.armor -= absorb;
      rem -= absorb;
    }
    target.hp -= rem;

    if (target.id === this.local.id) {
      this.hud.flashDamage();
    }

    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      target.deaths += 1;

      if (target.id === this.local.id) {
        this.lastKillerName = attackerName;
        this.hud.setSpectatorState(true, attackerName);
        this.hud.setScoped(false);
      }

      if (attackerId === this.local.id) {
        this.local.kills += 1;
        this.hud.showKillEmblem(this.killsThisRound, target.name, headshot);
      } else {
        const botAtk = this.bots.get(attackerId);
        if (botAtk) botAtk.kills += 1;
      }

      this.hud.pushKillfeed(attackerName, attackerTeam, target.name, target.team, headshot, weapon);
      this.net.sendKill({
        killerId: attackerId,
        killerName: attackerName,
        killerTeam: attackerTeam,
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        headshot,
        weapon,
      });
    }
  }

  private handleIncomingHit(
    attackerId: string,
    attackerName: string,
    attackerTeam: TeamId,
    targetId: string,
    damage: number,
    headshot: boolean,
    weapon: WeaponId
  ) {
    if (targetId === this.local.id && this.inMatch) {
      this.applyDamage(this.local, damage, attackerId, attackerName, attackerTeam, headshot, weapon);
    } else if (this.net.isHost()) {
      const bot = this.bots.get(targetId);
      if (bot) this.applyDamage(bot, damage, attackerId, attackerName, attackerTeam, headshot, weapon);
    }
  }

  private handleKillBroadcast(
    killerName: string,
    killerTeam: TeamId,
    victimName: string,
    victimTeam: TeamId,
    headshot: boolean,
    weapon: WeaponId
  ) {
    this.hud.pushKillfeed(killerName, killerTeam, victimName, victimTeam, headshot, weapon);
  }

  private handleSpikeEvent(
    action: 'plant' | 'defuse_complete',
    site: 'A' | 'B',
    x: number,
    y: number,
    z: number,
    byName: string
  ) {
    if (action === 'plant') {
      this.match.spike = {
        planted: true,
        site,
        x,
        y,
        z,
        detonateAt: Date.now() + SPIKE_FUSE_MS,
        defusingBy: null,
        defuseProgress: 0,
      };
      this.hud.showBanner(`SPIKE PLANTED AT SITE ${site} BY ${byName}`, '#ff4655');
      this.sound.playRoundHorn(false);
    } else if (action === 'defuse_complete' && this.net.isHost()) {
      this.finishRound('cobalt', `SPIKE DEFUSED BY ${byName}`);
    }
  }

  private handleRemoteShoot(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    team: TeamId,
    weapon: WeaponId
  ) {
    const start = new THREE.Vector3(ox, oy, oz);
    const end = new THREE.Vector3(tx, ty, tz);
    this.spawnTracer(start, end, team, weapon);
    this.spawnSparks(end, 0xffe099, 3);
    const dist = start.distanceTo(new THREE.Vector3(this.local.x, this.local.y + 1.5, this.local.z));
    if (this.inMatch) this.sound.playGunshot(weapon, dist);
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3, team: TeamId, weapon: WeaponId) {
    const delta = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.2, delta.length());
    const radius = weapon === 'operator' ? 0.042 : 0.022;
    const geo = new THREE.CylinderGeometry(radius, radius, len, 5);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: weapon === 'operator' ? 0xfff0aa : team === 'ember' ? 0xff7055 : 0x56f0e2,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).addScaledVector(delta, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    const life = weapon === 'operator' ? 0.24 : 0.1;
    this.tracers.push({ mesh, life, maxLife: life });
  }

  private spawnBulletMark(pos: THREE.Vector3) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0x161412 })
    );
    m.position.copy(pos);
    this.scene.add(m);
    this.bulletHoles.push(m);
    if (this.bulletHoles.length > 40) {
      const old = this.bulletHoles.shift()!;
      this.scene.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
  }

  private spawnSparks(pos: THREE.Vector3, colorHex: number, count: number) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, 0.06),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      m.position.copy(pos);
      this.scene.add(m);
      this.sparks.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 7, 1.5 + Math.random() * 4.5, (Math.random() - 0.5) * 7),
        life: 0.28 + Math.random() * 0.18,
      });
    }
  }

  private finishRound(winner: TeamId, reason: string) {
    if (this.match.phase === 'round_end' || this.match.winner) return;
    this.match.phase = 'round_end';
    this.match.phaseEndsAt = Date.now() + ROUND_END_MS;
    this.match.lastRoundWinner = winner;
    this.match.lastRoundReason = reason;
    if (winner === 'ember') this.match.emberRounds += 1;
    else this.match.cobaltRounds += 1;

    this.hud.showBanner(`${winner === 'ember' ? 'ATTACKERS' : 'DEFENDERS'} WIN · ${reason}`, winner === 'ember' ? '#ff4655' : '#2fd4c6');
    this.sound.playRoundHorn(winner === this.local.team);

    if (this.match.emberRounds >= this.match.roundsToWin) {
      this.match.winner = 'ember';
      this.match.phase = 'match_end';
    } else if (this.match.cobaltRounds >= this.match.roundsToWin) {
      this.match.winner = 'cobalt';
      this.match.phase = 'match_end';
    }

    if (this.match.winner) {
      if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
      this.hud.showVictory(this.match, this.getAllCombatants());
    }
  }

  private updateLocalPlayer(dt: number) {
    // Watch live rooftop overview if eliminated mid-round
    if (!this.local.alive) {
      const ang = this.elapsed * 0.25;
      this.camera.position.set(Math.cos(ang) * 24, 15.5, Math.sin(ang) * 24);
      this.camera.lookAt(0, 1.5, 0);
      this.weapon.group.visible = false;
      this.hud.setSpikePrompt(false, '', 0);
      return;
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.updraftCd = Math.max(0, this.updraftCd - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.spread = Math.max(3.5, this.spread - dt * 26);

    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammoByWeapon[this.activeWeapon] = WEAPONS[this.activeWeapon].magSize;
      }
    }

    // Crouch & Walk
    this.local.crouching = this.keys.has('ControlLeft') || this.keys.has('KeyC') === false && this.keys.has('ControlRight');
    const walking = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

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

    const fx = -Math.sin(this.local.yaw);
    const fz = -Math.cos(this.local.yaw);
    const rx = Math.cos(this.local.yaw);
    const rz = -Math.sin(this.local.yaw);

    const speed = this.local.crouching ? 3.8 : walking ? 4.4 : 7.4;
    const targetVx = (fx * -iz + rx * ix) * speed;
    const targetVz = (fz * -iz + rz * ix) * speed;
    const accel = this.grounded ? 15 : 6;
    this.local.vx += (targetVx - this.local.vx) * Math.min(1, dt * accel);
    this.local.vz += (targetVz - this.local.vz) * Math.min(1, dt * accel);
    this.local.vy -= 22 * dt;

    const pos = { x: this.local.x, y: this.local.y, z: this.local.z };
    const vel = { x: this.local.vx, y: this.local.vy, z: this.local.vz };
    const res = resolveEntityPhysics(
      pos,
      vel,
      dt,
      this.getActiveColliders(),
      this.arena.worldLimitX,
      this.arena.worldLimitZ
    );
    this.local.x = pos.x;
    this.local.y = pos.y;
    this.local.z = pos.z;
    this.local.vx = vel.x;
    this.local.vy = vel.y;
    this.local.vz = vel.z;
    this.grounded = res.grounded;

    // ADS / Sniper Scope FOV zoom
    const ads = this.rightMouseDown || this.touchAds;
    const spec = WEAPONS[this.activeWeapon];
    const baseFov = window.innerWidth < window.innerHeight ? 84 : 74;
    const targetFov = ads ? spec.adsFov : baseFov;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 16);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.1) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    const scoped = ads && spec.scoped;
    this.hud.setScoped(scoped);

    // Camera sync (strictly roll = 0!)
    const eyeY = this.local.crouching ? 1.24 : 1.56;
    this.camera.position.set(this.local.x, this.local.y + eyeY, this.local.z);
    this.camera.rotation.set(this.local.pitch, this.local.yaw, 0, 'YXZ');

    // Auto-fire
    if ((this.mouseDown || this.touchFiring) && spec.auto) {
      this.fireLocalWeapon();
    }

    this.weapon.update(dt, Math.hypot(this.local.vx, this.local.vz), this.grounded, this.reloading, ads, scoped);

    // Spike Plant / Defuse check (`F` key or mobile SPIKE button!)
    this.updateLocalSpikeInteraction(dt);

    // 20Hz state broadcast
    if (this.elapsed - this.lastNetStateSentAt >= 0.05) {
      this.lastNetStateSentAt = this.elapsed;
      this.local.lastUpdated = Date.now();
      this.net.sendPlayerState(this.local);
    }
  }

  private updateLocalSpikeInteraction(dt: number) {
    if (this.match.phase !== 'live') {
      this.spikeActionProgress = 0;
      this.hud.setSpikePrompt(false, '', 0);
      return;
    }

    const holding = this.keys.has('KeyF') || this.keys.has('Digit4') || this.touchSpikeHold;

    // Attacker Planting inside A or B site
    if (this.local.team === 'ember' && !this.match.spike.planted) {
      const inSite = this.arena.sites.find((s) => Math.hypot(this.local.x - s.x, this.local.z - s.z) < s.radius);
      if (inSite) {
        if (holding) {
          this.spikeActionProgress = Math.min(1, this.spikeActionProgress + dt / 2.6);
          if (this.spikeActionProgress >= 1) {
            this.spikeActionProgress = 0;
            this.handleSpikeEvent('plant', inSite.id, this.local.x, 0, this.local.z, this.local.name);
            this.net.sendSpike({
              action: 'plant',
              site: inSite.id,
              x: this.local.x,
              y: 0,
              z: this.local.z,
              byName: this.local.name,
              byTeam: this.local.team,
            });
          }
        } else {
          this.spikeActionProgress = 0;
        }
        this.hud.setSpikePrompt(true, `Hold [F] to Plant Spike (Site ${inSite.id})`, this.spikeActionProgress);
        return;
      }
    }

    // Defender Defusing planted Spike
    if (this.local.team === 'cobalt' && this.match.spike.planted) {
      const d = Math.hypot(this.local.x - this.match.spike.x, this.local.z - this.match.spike.z);
      if (d < 3.0) {
        if (holding) {
          this.spikeActionProgress = Math.min(1, this.spikeActionProgress + dt / 3.5);
          if (this.spikeActionProgress >= 1) {
            this.spikeActionProgress = 0;
            this.handleSpikeEvent('defuse_complete', this.match.spike.site || 'A', 0, 0, 0, this.local.name);
            this.net.sendSpike({
              action: 'defuse_complete',
              site: this.match.spike.site || 'A',
              x: 0,
              y: 0,
              z: 0,
              byName: this.local.name,
              byTeam: this.local.team,
            });
          }
        } else {
          this.spikeActionProgress = 0;
        }
        this.hud.setSpikePrompt(true, 'Hold [F] to Defuse Spike', this.spikeActionProgress);
        return;
      }
    }

    this.spikeActionProgress = 0;
    this.hud.setSpikePrompt(false, '', 0);
  }

  private updateHostSimulation(dt: number) {
    if (!this.net.isHost()) return;

    const nowMs = Date.now();
    const teamSize = this.match.mode === '1v1' ? 1 : 3;
    const humanCounts: Record<TeamId, number> = { ember: 0, cobalt: 0 };
    if (this.inMatch) humanCounts[this.local.team] += 1;
    for (const p of this.remotePeers.values()) humanCounts[p.team] += 1;

    this.botManager.ensureRoster(this.bots, humanCounts, teamSize, this.arena);

    // Expire smokes
    for (let i = this.match.smokes.length - 1; i >= 0; i--) {
      const s = this.match.smokes[i];
      if (nowMs >= s.expiresAt) {
        this.match.smokes.splice(i, 1);
        const m = this.smokeMeshes.get(s.id);
        if (m) {
          this.scene.remove(m);
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
          this.smokeMeshes.delete(s.id);
        }
      }
    }

    const activeColliders = this.getActiveColliders();
    const all = this.getAllCombatants();

    // Update bots (ALWAYS active in lobby preview AND live match!)
    this.botManager.updateBots(this.bots, all, this.arena, activeColliders, this.match, dt, this.elapsed, {
      onBotFire: (bot, origin, hitPoint, target, dmg, hs) => {
        this.visuals.get(bot.id)?.triggerMuzzleFlash();
        this.spawnTracer(origin, hitPoint, bot.team, bot.weapon);
        this.spawnSparks(hitPoint, target ? 0xff4655 : 0xffe4a0, 3);
        this.net.sendShoot({
          shooterId: bot.id,
          team: bot.team,
          weapon: bot.weapon,
          ox: origin.x,
          oy: origin.y,
          oz: origin.z,
          tx: hitPoint.x,
          ty: hitPoint.y,
          tz: hitPoint.z,
        });
        const dist = origin.distanceTo(new THREE.Vector3(this.local.x, this.local.y + 1.5, this.local.z));
        if (this.inMatch) this.sound.playGunshot(bot.weapon, dist);

        if (target && dmg > 0) {
          if (target.id === this.local.id || target.isBot) {
            if (target.isBot) this.botManager.alertBotDamaged(target.id, bot.x, bot.z, this.bots);
            this.applyDamage(target, dmg, bot.id, bot.name, bot.team, hs, bot.weapon);
          } else {
            this.net.sendHit({
              attackerId: bot.id,
              attackerName: bot.name,
              attackerTeam: bot.team,
              targetId: target.id,
              damage: dmg,
              headshot: hs,
              weapon: bot.weapon,
            });
          }
        }
      },
      onBotPlantSpike: (bot, site) => {
        if (!this.match.spike.planted && this.inMatch) {
          this.handleSpikeEvent('plant', site, bot.x, 0, bot.z, bot.name);
          this.net.sendSpike({ action: 'plant', site, x: bot.x, y: 0, z: bot.z, byName: bot.name, byTeam: bot.team });
        }
      },
      onBotDefuseSpike: (bot) => {
        if (this.match.spike.planted && this.inMatch) {
          this.handleSpikeEvent('defuse_complete', this.match.spike.site || 'A', 0, 0, 0, bot.name);
        }
      },
    });

    // If only previewing in Lobby, respawn fallen bots so background arena stays lively
    if (!this.inMatch) {
      for (const b of this.bots.values()) {
        if (!b.alive) {
          const sp = this.arena.spawnPoints[b.team][0];
          b.x = sp.x;
          b.y = sp.y;
          b.z = sp.z;
          b.hp = b.maxHp;
          b.armor = b.maxArmor;
          b.alive = true;
        }
      }
      return;
    }

    // Valorant Round Phase State Machine
    if (this.match.phase === 'buy' && nowMs >= this.match.phaseEndsAt) {
      this.match.phase = 'live';
      this.match.phaseEndsAt = nowMs + LIVE_ROUND_MS;
      this.hud.showBanner('BARRIERS DROPPED · FIGHT!', '#ff4655');
      this.sound.playRoundHorn(false);
    } else if (this.match.phase === 'live') {
      const emberAlive = all.filter((c) => c.team === 'ember' && c.alive).length;
      const cobaltAlive = all.filter((c) => c.team === 'cobalt' && c.alive).length;

      if (this.match.spike.planted) {
        const remSec = (this.match.spike.detonateAt - nowMs) / 1000;
        const beepInterval = remSec < 7 ? 0.25 : remSec < 15 ? 0.5 : 1.0;
        if (this.elapsed - this.lastSpikeBeepAt >= beepInterval) {
          this.lastSpikeBeepAt = this.elapsed;
          this.sound.playSpikeBeep(remSec < 7);
        }
        if (remSec <= 0) {
          this.finishRound('ember', 'SPIKE DETONATED');
        } else if (cobaltAlive === 0) {
          this.finishRound('ember', 'DEFENDERS ELIMINATED');
        }
      } else {
        if (cobaltAlive === 0) {
          this.finishRound('ember', 'DEFENDERS ELIMINATED');
        } else if (emberAlive === 0) {
          this.finishRound('cobalt', 'ATTACKERS ELIMINATED');
        } else if (nowMs >= this.match.phaseEndsAt) {
          this.finishRound('cobalt', 'TIME EXPIRED');
        }
      }
    } else if (this.match.phase === 'round_end' && nowMs >= this.match.phaseEndsAt && !this.match.winner) {
      this.startNextRound();
    }

    // 15Hz host sync broadcast
    if (this.elapsed - this.lastHostSyncAt >= 0.066) {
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
      const isEnemy = c.team !== this.local.team;
      let vis = this.visuals.get(c.id);
      if (!vis || !vis.matchesEnemyState(isEnemy)) {
        if (vis) {
          this.scene.remove(vis.root);
          vis.dispose();
        }
        vis = new OperativeVisual(c.team, c.name, this.assets, isEnemy);
        vis.root.position.set(c.x, c.y, c.z);
        this.scene.add(vis.root);
        this.visuals.set(c.id, vis);
      }
      vis.update(c, dt, this.elapsed, isEnemy);
    }

    for (const [id, vis] of Array.from(this.visuals.entries())) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(id);
      }
    }

    // Sync any newly arrived smokes from remote host
    for (const s of this.match.smokes) {
      if (!this.smokeMeshes.has(s.id)) this.addSmoke(s);
    }

    // Tracers & sparks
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

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      sp.vel.y -= 16 * dt;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      if (sp.life <= 0) {
        this.scene.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        (sp.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
      }
    }
  }

  private handleResize() {
    const portrait = window.innerWidth < window.innerHeight;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.weapon.setCompactViewport(portrait);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postFx.resize(window.innerWidth, window.innerHeight);
  }

  private loop = () => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this.updateHostSimulation(dt);

    if (this.inMatch) {
      if (this.match.round !== this.lastRoundObserved || this.match.phase !== this.lastPhaseObserved) {
        this.lastRoundObserved = this.match.round;
        this.lastPhaseObserved = this.match.phase;
      }
      this.updateLocalPlayer(dt);
      this.hud.update(
        dt,
        this.local,
        this.getAllCombatants(),
        this.match,
        this.arena,
        { smokeCharges: this.smokeCharges, updraftCd: this.updraftCd, dashCd: this.dashCd },
        this.ammoByWeapon[this.activeWeapon],
        this.reloading,
        this.spread
      );
    } else {
      const ang = this.elapsed * 0.16;
      this.camera.position.set(Math.cos(ang) * 26, 17.5, Math.sin(ang) * 26);
      this.camera.lookAt(0, 1.5, 0);
    }

    this.arena.updateVisuals(this.elapsed, this.match.phase === 'buy', this.match.spike);
    this.syncVisuals(dt);
    this.postFx.render();
  };
}

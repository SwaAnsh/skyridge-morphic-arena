import type { ArenaData } from '../world/arenaBuilder';
import type { CombatantState, MatchState, MorphicAssetEntry, TeamId } from '../types';

export interface HudCallbacks {
  onCopyInvite: () => void;
  onOpenMenu: () => void;
  onResumeLock: () => void;
  onRematch: () => void;
  onBackLobby: () => void;
}

export class HudController {
  private radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;
  private radarCtx = this.radarCanvas.getContext('2d')!;
  private radarDistEl = document.getElementById('radar-dist')!;
  private emberScoreEl = document.getElementById('ember-score')!;
  private cobaltScoreEl = document.getElementById('cobalt-score')!;
  private emberPipsEl = document.getElementById('ember-pips')!;
  private cobaltPipsEl = document.getElementById('cobalt-pips')!;
  private clockEl = document.getElementById('match-clock')!;
  private nodeLabelEl = document.getElementById('node-state-label')!;
  private nodeFillEl = document.getElementById('node-fill')!;
  private hudRoomTagEl = document.getElementById('hud-room-tag')!;
  private killfeedEl = document.getElementById('killfeed')!;
  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private damageVignetteEl = document.getElementById('damage-vignette')!;
  private eventBannerEl = document.getElementById('event-banner')!;
  private respawnOverlayEl = document.getElementById('respawn-overlay')!;
  private respawnKillerEl = document.getElementById('respawn-killer')!;
  private respawnTimerEl = document.getElementById('respawn-countdown')!;
  private bottomLeftEl = document.querySelector('.bottom-left-hud') as HTMLElement;
  private portraitImg = document.getElementById('hud-portrait') as HTMLImageElement;
  private hpEl = document.getElementById('hud-hp')!;
  private shieldEl = document.getElementById('hud-shield')!;
  private callsignEl = document.getElementById('hud-callsign')!;
  private hpBarEl = document.getElementById('hud-hp-bar')!;
  private shieldBarEl = document.getElementById('hud-shield-bar')!;
  private jetBarEl = document.getElementById('hud-jet-bar')!;
  private dashBarEl = document.getElementById('hud-dash-bar')!;
  private ammoEl = document.getElementById('hud-ammo')!;
  private ammoMaxEl = document.getElementById('hud-ammo-max')!;
  private reloadHintEl = document.getElementById('reload-hint')!;
  private resumePromptEl = document.getElementById('resume-prompt')!;
  private victoryOverlayEl = document.getElementById('victory-overlay')!;
  private victoryTitleEl = document.getElementById('victory-title')!;
  private victoryScorelineEl = document.getElementById('victory-scoreline')!;
  private victoryBoardEl = document.getElementById('victory-scoreboard')!;
  private hudLayerEl = document.getElementById('hud-layer')!;
  private touchControlsEl = document.getElementById('touch-controls')!;

  private hitTimer = 0;
  private vignetteTimer = 0;
  private bannerTimer = 0;

  constructor(callbacks: HudCallbacks) {
    document.getElementById('hud-copy-btn')?.addEventListener('click', callbacks.onCopyInvite);
    document.getElementById('hud-menu-btn')?.addEventListener('click', callbacks.onOpenMenu);
    document.getElementById('resume-lock-btn')?.addEventListener('click', callbacks.onResumeLock);
    document.getElementById('rematch-btn')?.addEventListener('click', callbacks.onRematch);
    document.getElementById('back-lobby-btn')?.addEventListener('click', callbacks.onBackLobby);
  }

  public setVisible(show: boolean, isTouch: boolean) {
    this.hudLayerEl.classList.toggle('hidden', !show);
    this.touchControlsEl.classList.toggle('hidden', !(show && isTouch));
  }

  public setResumePrompt(show: boolean) {
    this.resumePromptEl.classList.toggle('hidden', !show);
  }

  public setRoomTag(roomCode: string) {
    this.hudRoomTagEl.textContent = `ROOM · ${roomCode}`;
  }

  public setHeroIdentity(callsign: string, team: TeamId, portraitUrl: string) {
    this.callsignEl.textContent = callsign.toUpperCase();
    this.portraitImg.src = portraitUrl;
    this.bottomLeftEl.classList.toggle('cobalt', team === 'cobalt');
  }

  public renderAssetList(manifest: MorphicAssetEntry[]) {
    const list = document.getElementById('morphic-assets-list');
    const summary = document.getElementById('asset-load-status');
    if (!list) return;
    list.innerHTML = '';
    let loaded = 0;
    for (const a of manifest) {
      if (a.status === 'loaded') loaded++;
      const li = document.createElement('li');
      const left = document.createElement('div');
      left.innerHTML = `<div class="asset-role">${a.role}</div><div class="asset-meta">${a.morphicModel} · ${a.morphicAssetId}</div>`;
      const pill = document.createElement('span');
      pill.className = `asset-pill ${a.status === 'loaded' ? '' : 'fallback'}`;
      pill.textContent = a.status === 'loaded' ? 'Morphic live' : 'Fallback';
      li.append(left, pill);
      list.appendChild(li);
    }
    if (summary) {
      summary.textContent = `${loaded}/${manifest.length} live`;
    }
  }

  public flashHitmarker(kill: boolean) {
    this.hitmarkerEl.classList.add('show');
    this.hitmarkerEl.classList.toggle('kill', kill);
    this.hitTimer = kill ? 0.24 : 0.12;
  }

  public flashDamage() {
    this.damageVignetteEl.classList.add('hit');
    this.vignetteTimer = 0.22;
  }

  public showBanner(text: string, color = '#f5b731') {
    this.eventBannerEl.textContent = text;
    this.eventBannerEl.style.borderBottomColor = color;
    this.eventBannerEl.classList.add('show');
    this.bannerTimer = 2.4;
  }

  public pushKillfeed(killer: string, killerTeam: TeamId, victim: string, victimTeam: TeamId, headshot: boolean) {
    const item = document.createElement('div');
    item.className = 'kf-item';
    item.style.borderRightColor = killerTeam === 'ember' ? '#e85a2a' : '#2f7cf6';
    item.innerHTML = `<span class="kf-${killerTeam}">${killer}</span><span class="kf-sep">${headshot ? '✦ HS' : '▸'}</span><span class="kf-${victimTeam}">${victim}</span>`;
    this.killfeedEl.prepend(item);
    while (this.killfeedEl.children.length > 5) {
      this.killfeedEl.lastElementChild?.remove();
    }
    window.setTimeout(() => item.remove(), 5500);
  }

  public showVictory(match: MatchState, combatants: CombatantState[]) {
    if (!match.winner) {
      this.victoryOverlayEl.classList.add('hidden');
      return;
    }
    this.victoryOverlayEl.classList.remove('hidden');
    if (match.winner === 'draw') {
      this.victoryTitleEl.textContent = 'DRAW MATCH';
      this.victoryTitleEl.style.color = '#f5b731';
    } else if (match.winner === 'ember') {
      this.victoryTitleEl.textContent = 'EMBER VICTORY';
      this.victoryTitleEl.style.color = '#ff8257';
    } else {
      this.victoryTitleEl.textContent = 'COBALT VICTORY';
      this.victoryTitleEl.style.color = '#6ea8ff';
    }
    this.victoryScorelineEl.textContent = `${Math.floor(match.emberScore)} — ${Math.floor(match.cobaltScore)}`;

    const sorted = [...combatants].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this.victoryBoardEl.innerHTML = sorted
      .map(
        (c) =>
          `<div class="vs-row"><span style="color:${c.team === 'ember' ? '#ff9168' : '#7cb6ff'};font-weight:700">${c.name}${c.isBot ? ' (Bot)' : ''}</span><span>${c.kills} K · ${c.deaths} D</span></div>`
      )
      .join('');
  }

  public hideVictory() {
    this.victoryOverlayEl.classList.add('hidden');
  }

  public setRespawnState(dead: boolean, killerName: string, secondsLeft: number) {
    this.respawnOverlayEl.classList.toggle('hidden', !dead);
    if (dead) {
      this.respawnKillerEl.textContent = killerName ? `Eliminated by ${killerName}` : 'Eliminated';
      this.respawnTimerEl.textContent = `Redeploying in ${Math.max(0, secondsLeft).toFixed(1)}s`;
    }
  }

  public update(
    dt: number,
    local: CombatantState,
    allCombatants: CombatantState[],
    match: MatchState,
    arena: ArenaData,
    jetFuel: number,
    dashReadyFrac: number,
    ammo: number,
    maxAmmo: number,
    reloading: boolean,
    spreadPx: number
  ) {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarkerEl.classList.remove('show');
    }
    if (this.vignetteTimer > 0) {
      this.vignetteTimer -= dt;
      if (this.vignetteTimer <= 0) this.damageVignetteEl.classList.remove('hit');
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.eventBannerEl.classList.remove('show');
    }

    // Scoreboard & Clock
    this.emberScoreEl.textContent = String(Math.floor(match.emberScore));
    this.cobaltScoreEl.textContent = String(Math.floor(match.cobaltScore));
    const sec = Math.max(0, Math.ceil(match.timeRemaining));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    this.clockEl.textContent = `${mm}:${ss}`;

    // Alive pips
    const emberList = allCombatants.filter((c) => c.team === 'ember');
    const cobaltList = allCombatants.filter((c) => c.team === 'cobalt');
    this.emberPipsEl.innerHTML = emberList
      .map((c) => `<span class="pip ${c.alive ? 'alive' : ''}"></span>`)
      .join('');
    this.cobaltPipsEl.innerHTML = cobaltList
      .map((c) => `<span class="pip ${c.alive ? 'alive' : ''}"></span>`)
      .join('');

    // Node 09 capture meter
    const prog = match.node.progress;
    const absPct = Math.min(100, Math.abs(prog));
    this.nodeFillEl.style.width = `${absPct}%`;
    if (match.node.contested) {
      this.nodeLabelEl.textContent = 'NODE 09 · CONTESTED';
      this.nodeFillEl.style.backgroundColor = '#ffffff';
    } else if (match.node.owner === 'ember') {
      this.nodeLabelEl.textContent = 'NODE 09 · EMBER';
      this.nodeFillEl.style.backgroundColor = '#e85a2a';
    } else if (match.node.owner === 'cobalt') {
      this.nodeLabelEl.textContent = 'NODE 09 · COBALT';
      this.nodeFillEl.style.backgroundColor = '#2f7cf6';
    } else {
      this.nodeLabelEl.textContent =
        prog > 4 ? 'CAPTURING · EMBER' : prog < -4 ? 'CAPTURING · COBALT' : 'NODE 09 · NEUTRAL';
      this.nodeFillEl.style.backgroundColor = prog > 4 ? '#e85a2a' : prog < -4 ? '#2f7cf6' : '#f5b731';
    }

    // Vitals & abilities
    this.hpEl.textContent = String(Math.max(0, Math.ceil(local.hp)));
    this.shieldEl.textContent = `+${Math.max(0, Math.ceil(local.shield))}`;
    this.hpBarEl.style.width = `${Math.max(0, (local.hp / local.maxHp) * 75)}%`;
    this.shieldBarEl.style.width = `${Math.max(0, (local.shield / local.maxShield) * 25)}%`;
    this.jetBarEl.style.width = `${Math.round(jetFuel * 100)}%`;
    this.dashBarEl.style.width = `${Math.round(dashReadyFrac * 100)}%`;
    this.ammoEl.textContent = String(ammo);
    this.ammoMaxEl.textContent = String(maxAmmo);
    this.reloadHintEl.classList.toggle('hidden', !reloading);
    this.crosshairEl.style.setProperty('--spread', `${spreadPx.toFixed(1)}px`);

    // Distance to Node 09
    const distNode = Math.round(Math.hypot(local.x, local.z));
    this.radarDistEl.textContent = distNode <= 7 ? 'IN NODE 09' : `NODE 09 · ${distNode}M`;

    // Circular Rotating Tactical Radar
    this.drawRadar(local, allCombatants, arena, match);
  }

  private drawRadar(
    local: CombatantState,
    combatants: CombatantState[],
    arena: ArenaData,
    match: MatchState
  ) {
    const ctx = this.radarCtx;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 2.05;

    ctx.clearRect(0, 0, w, h);

    // Subtle concentric radar rings
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    for (const r of [24, 48, 68]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate map so player facing (-Z at yaw=0) points straight UP
    ctx.rotate(local.yaw);

    // Rooftop footprints
    ctx.fillStyle = 'rgba(217, 204, 184, 0.22)';
    for (const r of arena.roofRects) {
      const rx = (r.x - local.x) * scale;
      const rz = (r.z - local.z) * scale;
      ctx.fillRect(rx - (r.w * scale) / 2, rz - (r.d * scale) / 2, r.w * scale, r.d * scale);
    }

    // Node 09 circle
    const nx = (0 - local.x) * scale;
    const nz = (0 - local.z) * scale;
    ctx.strokeStyle =
      match.node.owner === 'ember'
        ? '#e85a2a'
        : match.node.owner === 'cobalt'
          ? '#2f7cf6'
          : '#f5b731';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(nx, nz, arena.nodeRadius * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Combatants
    for (const c of combatants) {
      if (!c.alive || c.id === local.id) continue;
      const dx = (c.x - local.x) * scale;
      const dz = (c.z - local.z) * scale;
      const d = Math.hypot(dx, dz);
      const maxR = 64;
      const px = d > maxR ? (dx / d) * maxR : dx;
      const py = d > maxR ? (dz / d) * maxR : dz;
      ctx.fillStyle = c.team === 'ember' ? '#ff6a3d' : '#4a98ff';
      ctx.beginPath();
      ctx.arc(px, py, c.team === local.team ? 3.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Local player arrow at center pointing UP
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 4.5, cy + 5);
    ctx.lineTo(cx + 4.5, cy + 5);
    ctx.closePath();
    ctx.fill();
  }
}

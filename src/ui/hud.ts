import type { ArenaData } from '../world/arenaBuilder';
import {
  WEAPONS,
  type CombatantState,
  type MatchState,
  type MorphicAssetEntry,
  type TeamId,
  type WeaponId,
} from '../types';

export interface HudCallbacks {
  onCopyInvite: () => void;
  onOpenMenu: () => void;
  onResumeLock: () => void;
  onRematch: () => void;
  onBackLobby: () => void;
  onSelectWeapon: (id: WeaponId) => void;
  onTriggerAbility: (ab: 'smoke' | 'updraft' | 'dash') => void;
}

export class HudController {
  private radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;
  private radarCtx = this.radarCanvas.getContext('2d')!;
  private zoneCalloutEl = document.getElementById('zone-callout')!;
  private emberScoreEl = document.getElementById('ember-score')!;
  private cobaltScoreEl = document.getElementById('cobalt-score')!;
  private emberPipsEl = document.getElementById('ember-pips')!;
  private cobaltPipsEl = document.getElementById('cobalt-pips')!;
  private clockEl = document.getElementById('match-clock')!;
  private phaseLabelEl = document.getElementById('round-phase-label')!;
  private hudRoomTagEl = document.getElementById('hud-room-tag')!;
  private killfeedEl = document.getElementById('killfeed')!;
  private damageNumsEl = document.getElementById('damage-numbers')!;
  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private sniperScopeEl = document.getElementById('sniper-scope')!;
  private spikePromptEl = document.getElementById('spike-prompt')!;
  private spikePromptTextEl = document.getElementById('spike-prompt-text')!;
  private spikeBarFillEl = document.getElementById('spike-bar-fill')!;
  private touchSpikeBtn = document.getElementById('touch-spike-btn')!;
  private damageVignetteEl = document.getElementById('damage-vignette')!;
  private eventBannerEl = document.getElementById('event-banner')!;
  private killEmblemEl = document.getElementById('kill-emblem')!;
  private keCountEl = document.getElementById('ke-count')!;
  private keLabelEl = document.getElementById('ke-label')!;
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
  private weaponNameEl = document.getElementById('hud-weapon-name')!;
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
  private cdSmokeEl = document.getElementById('cd-smoke')!;
  private cdUpdraftEl = document.getElementById('cd-updraft')!;
  private cdDashEl = document.getElementById('cd-dash')!;
  private abSmokeBtn = document.getElementById('ab-smoke')!;
  private abUpdraftBtn = document.getElementById('ab-updraft')!;
  private abDashBtn = document.getElementById('ab-dash')!;
  private wpnChips = document.querySelectorAll<HTMLButtonElement>('#weapon-switcher .wpn-chip');

  private hitTimer = 0;
  private vignetteTimer = 0;
  private bannerTimer = 0;
  private emblemTimer = 0;

  constructor(callbacks: HudCallbacks) {
    document.getElementById('hud-copy-btn')?.addEventListener('click', callbacks.onCopyInvite);
    document.getElementById('hud-menu-btn')?.addEventListener('click', callbacks.onOpenMenu);
    document.getElementById('resume-lock-btn')?.addEventListener('click', callbacks.onResumeLock);
    document.getElementById('rematch-btn')?.addEventListener('click', callbacks.onRematch);
    document.getElementById('back-lobby-btn')?.addEventListener('click', callbacks.onBackLobby);

    this.wpnChips.forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.dataset.wpn as WeaponId;
        if (w) callbacks.onSelectWeapon(w);
      });
    });

    this.abSmokeBtn.addEventListener('click', () => callbacks.onTriggerAbility('smoke'));
    this.abUpdraftBtn.addEventListener('click', () => callbacks.onTriggerAbility('updraft'));
    this.abDashBtn.addEventListener('click', () => callbacks.onTriggerAbility('dash'));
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

  public setActiveWeaponUI(weapon: WeaponId) {
    this.weaponNameEl.textContent = WEAPONS[weapon].name;
    this.ammoMaxEl.textContent = String(WEAPONS[weapon].magSize);
    this.wpnChips.forEach((b) => b.classList.toggle('active', b.dataset.wpn === weapon));
  }

  public setScoped(scoped: boolean) {
    this.sniperScopeEl.classList.toggle('hidden', !scoped);
    this.crosshairEl.classList.toggle('hidden', scoped);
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
    if (summary) summary.textContent = `${loaded}/${manifest.length} live`;
  }

  public flashHitmarker(kill: boolean) {
    this.hitmarkerEl.classList.add('show');
    this.hitmarkerEl.classList.toggle('kill', kill);
    this.hitTimer = kill ? 0.25 : 0.12;
  }

  public spawnDamageNumber(screenX: number, screenY: number, damage: number, headshot: boolean) {
    const el = document.createElement('div');
    el.className = `dmg-pop ${headshot ? 'hs' : ''}`;
    el.textContent = headshot ? `${damage} HS` : `-${damage}`;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.damageNumsEl.appendChild(el);
    window.setTimeout(() => el.remove(), 700);
  }

  public showKillEmblem(killsInRound: number, victimName: string, headshot: boolean) {
    this.keCountEl.textContent = killsInRound >= 3 ? 'ACE' : `${killsInRound}K`;
    this.keLabelEl.textContent = headshot ? `HEADSHOT · ${victimName}` : `ELIMINATED · ${victimName}`;
    this.killEmblemEl.classList.remove('hidden');
    this.emblemTimer = 2.1;
  }

  public flashDamage() {
    this.damageVignetteEl.classList.add('hit');
    this.vignetteTimer = 0.22;
  }

  public showBanner(text: string, color = '#ff4655') {
    this.eventBannerEl.textContent = text;
    this.eventBannerEl.style.borderLeftColor = color;
    this.eventBannerEl.style.borderRightColor = color;
    this.eventBannerEl.classList.add('show');
    this.bannerTimer = 2.6;
  }

  public pushKillfeed(
    killer: string,
    killerTeam: TeamId,
    victim: string,
    victimTeam: TeamId,
    headshot: boolean,
    weapon: WeaponId
  ) {
    const item = document.createElement('div');
    item.className = 'kf-item';
    item.style.borderRightColor = killerTeam === 'ember' ? '#ff4655' : '#2fd4c6';
    const wTag = weapon === 'operator' ? 'OP' : weapon === 'spectre' ? 'SMG' : 'VANDAL';
    item.innerHTML = `<span class="kf-${killerTeam}">${killer}</span><span class="kf-sep">[${wTag}${headshot ? ' ✦' : ''}]</span><span class="kf-${victimTeam}">${victim}</span>`;
    this.killfeedEl.prepend(item);
    while (this.killfeedEl.children.length > 5) this.killfeedEl.lastElementChild?.remove();
    window.setTimeout(() => item.remove(), 6000);
  }

  public setSpikePrompt(show: boolean, label: string, progress: number) {
    this.spikePromptEl.classList.toggle('hidden', !show);
    this.touchSpikeBtn.classList.toggle('hidden', !show);
    if (show) {
      this.spikePromptTextEl.textContent = label;
      this.spikeBarFillEl.style.width = `${Math.round(progress * 100)}%`;
    }
  }

  public setSpectatorState(dead: boolean, killerName: string) {
    this.respawnOverlayEl.classList.toggle('hidden', !dead);
    if (dead) {
      this.respawnKillerEl.textContent = killerName ? `ELIMINATED BY ${killerName}` : 'ELIMINATED';
      this.respawnTimerEl.textContent = 'Spectating live arena · Next round starts automatically';
    }
  }

  public showVictory(match: MatchState, combatants: CombatantState[]) {
    if (!match.winner) {
      this.victoryOverlayEl.classList.add('hidden');
      return;
    }
    this.victoryOverlayEl.classList.remove('hidden');
    this.victoryTitleEl.textContent = match.winner === 'ember' ? 'ATTACKERS WIN' : 'DEFENDERS WIN';
    this.victoryTitleEl.style.color = match.winner === 'ember' ? '#ff4655' : '#2fd4c6';
    this.victoryScorelineEl.textContent = `${match.emberRounds} — ${match.cobaltRounds}`;

    const sorted = [...combatants].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this.victoryBoardEl.innerHTML = sorted
      .map(
        (c) =>
          `<div class="vs-row"><span style="color:${c.team === 'ember' ? '#ff6e7a' : '#5ef2e4'};font-weight:700">${c.name}${c.isBot ? ' (Bot)' : ''}</span><span>${c.kills} K · ${c.deaths} D</span></div>`
      )
      .join('');
  }

  public hideVictory() {
    this.victoryOverlayEl.classList.add('hidden');
  }

  public update(
    dt: number,
    local: CombatantState,
    allCombatants: CombatantState[],
    match: MatchState,
    arena: ArenaData,
    abilities: { smokeCharges: number; updraftCd: number; dashCd: number },
    ammo: number,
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
    if (this.emblemTimer > 0) {
      this.emblemTimer -= dt;
      if (this.emblemTimer <= 0) this.killEmblemEl.classList.add('hidden');
    }

    // Scoreboard & Round Clock
    this.emberScoreEl.textContent = String(match.emberRounds);
    this.cobaltScoreEl.textContent = String(match.cobaltRounds);

    const nowMs = Date.now();
    const remMs = match.spike.planted ? match.spike.detonateAt - nowMs : match.phaseEndsAt - nowMs;
    const sec = Math.max(0, Math.ceil(remMs / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    this.clockEl.textContent = `${mm}:${ss}`;
    this.clockEl.classList.toggle('spike-alert', match.spike.planted);

    if (match.phase === 'buy') {
      this.phaseLabelEl.textContent = `ROUND ${match.round} · BUY PHASE`;
    } else if (match.spike.planted) {
      this.phaseLabelEl.textContent = `SPIKE PLANTED · SITE ${match.spike.site}`;
    } else if (match.phase === 'round_end') {
      this.phaseLabelEl.textContent = match.lastRoundReason || 'ROUND OVER';
    } else {
      this.phaseLabelEl.textContent = `ROUND ${match.round} · FIRST TO ${match.roundsToWin}`;
    }

    // Alive pips
    const emberList = allCombatants.filter((c) => c.team === 'ember');
    const cobaltList = allCombatants.filter((c) => c.team === 'cobalt');
    this.emberPipsEl.innerHTML = emberList.map((c) => `<span class="pip ${c.alive ? 'alive' : ''}"></span>`).join('');
    this.cobaltPipsEl.innerHTML = cobaltList.map((c) => `<span class="pip ${c.alive ? 'alive' : ''}"></span>`).join('');

    // Vitals
    this.hpEl.textContent = String(Math.max(0, Math.ceil(local.hp)));
    this.shieldEl.textContent = String(Math.max(0, Math.ceil(local.armor)));
    this.hpBarEl.style.width = `${Math.max(0, (local.hp / local.maxHp) * 67)}%`;
    this.shieldBarEl.style.width = `${Math.max(0, (local.armor / local.maxArmor) * 33)}%`;

    // Abilities
    this.cdSmokeEl.textContent = abilities.smokeCharges > 0 ? `${abilities.smokeCharges} CHG` : '0';
    this.abSmokeBtn.classList.toggle('cooldown', abilities.smokeCharges <= 0);
    this.cdUpdraftEl.textContent = abilities.updraftCd > 0 ? `${abilities.updraftCd.toFixed(1)}s` : 'RDY';
    this.abUpdraftBtn.classList.toggle('cooldown', abilities.updraftCd > 0);
    this.cdDashEl.textContent = abilities.dashCd > 0 ? `${abilities.dashCd.toFixed(1)}s` : 'RDY';
    this.abDashBtn.classList.toggle('cooldown', abilities.dashCd > 0);

    // Ammo & crosshair
    this.ammoEl.textContent = String(ammo);
    this.reloadHintEl.classList.toggle('hidden', !reloading);
    this.crosshairEl.style.setProperty('--spread', `${spreadPx.toFixed(1)}px`);

    // Zone callout
    this.zoneCalloutEl.textContent = this.describeZone(local.x, local.z);

    // Tactical top-down Valorant Minimap
    this.drawMinimap(local, allCombatants, arena, match);
  }

  private describeZone(x: number, z: number): string {
    if (z < -19) return 'ATTACKER SPAWN';
    if (z > 19) return 'DEFENDER SPAWN';
    if (x < -11) return z < -8 ? 'A MAIN' : 'A SITE';
    if (x > 11) return z < -8 ? 'B MAIN' : 'B SITE';
    return 'MID COURTYARD';
  }

  private drawMinimap(
    local: CombatantState,
    combatants: CombatantState[],
    arena: ArenaData,
    match: MatchState
  ) {
    const ctx = this.radarCtx;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Fixed Valorant top-down tactical map (North up, entire Ascent 3-lane arena visible!)
    const sx = w / 58;
    const sy = h / 66;
    const toPx = (wx: number, wz: number) => ({
      px: w / 2 + wx * sx,
      py: h / 2 + wz * sy,
    });

    // Floor footprint
    ctx.fillStyle = 'rgba(236, 232, 225, 0.08)';
    ctx.fillRect(6, 6, w - 12, h - 12);

    // Map walls & sites
    for (const r of arena.mapRects) {
      const p = toPx(r.x, r.z);
      if (r.kind === 'site') {
        ctx.fillStyle = 'rgba(245, 190, 55, 0.25)';
        ctx.fillRect(p.px - (r.w * sx) / 2, p.py - (r.d * sy) / 2, r.w * sx, r.d * sy);
      } else {
        ctx.fillStyle = 'rgba(236, 232, 225, 0.36)';
        ctx.fillRect(p.px - (r.w * sx) / 2, p.py - (r.d * sy) / 2, r.w * sx, r.d * sy);
      }
    }

    // Site A & B labels
    ctx.font = '700 13px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5be37';
    const aPos = toPx(-18.5, -1);
    const bPos = toPx(18.5, -1);
    ctx.fillText('A', aPos.px, aPos.py);
    ctx.fillText('B', bPos.px, bPos.py);

    // Smokes on minimap
    for (const sm of match.smokes) {
      const sp = toPx(sm.x, sm.z);
      ctx.fillStyle = 'rgba(130, 175, 195, 0.55)';
      ctx.beginPath();
      ctx.arc(sp.px, sp.py, sm.radius * sx, 0, Math.PI * 2);
      ctx.fill();
    }

    // Planted Spike pulse on minimap
    if (match.spike.planted) {
      const sp = toPx(match.spike.x, match.spike.z);
      ctx.strokeStyle = '#ff4655';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.px, sp.py, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // All alive combatants (teammates teal, enemies crimson!)
    for (const c of combatants) {
      if (!c.alive) continue;
      const p = toPx(c.x, c.z);
      if (c.id === local.id) {
        // Player view cone + white arrow
        ctx.save();
        ctx.translate(p.px, p.py);
        ctx.rotate(-c.yaw);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-9, -18);
        ctx.lineTo(9, -18);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const isEnemy = c.team !== local.team;
        ctx.fillStyle = isEnemy ? '#ff4655' : '#2fd4c6';
        ctx.beginPath();
        ctx.arc(p.px, p.py, isEnemy ? 4.3 : 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

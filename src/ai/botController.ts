import * as THREE from 'three';
import type { ArenaData } from '../world/arenaBuilder';
import { raycastColliders, resolveEntityPhysics } from '../world/arenaBuilder';
import type { CombatantState, TeamId, Vec3 } from '../types';

interface BotBrain {
  waypoint: Vec3;
  retargetAt: number;
  fireCooldown: number;
  strafeDir: number;
  strafeSwitchAt: number;
  jetCooldown: number;
  jetUntil: number;
}

const EMBER_BOT_NAMES = ['VEX-7', 'KILN', 'CINDER'];
const COBALT_BOT_NAMES = ['OSSIA', 'BRUNT', 'HALCYON'];

export class BotManager {
  private brains = new Map<string, BotBrain>();

  public ensureRoster(
    existingBots: Map<string, CombatantState>,
    humanCounts: Record<TeamId, number>,
    teamSize: number,
    arena: ArenaData
  ) {
    for (const team of ['ember', 'cobalt'] as TeamId[]) {
      const needed = Math.max(0, teamSize - humanCounts[team]);
      const teamBots = Array.from(existingBots.values()).filter((b) => b.team === team);

      // Remove excess bots if humans joined
      while (teamBots.length > needed) {
        const drop = teamBots.pop()!;
        existingBots.delete(drop.id);
        this.brains.delete(drop.id);
      }

      // Add bots to fill empty slots
      for (let i = teamBots.length; i < needed; i++) {
        const id = `bot_${team}_${i}`;
        if (existingBots.has(id)) continue;
        const spawns = arena.spawnPoints[team];
        const sp = spawns[i % spawns.length];
        const names = team === 'ember' ? EMBER_BOT_NAMES : COBALT_BOT_NAMES;
        existingBots.set(id, {
          id,
          name: names[i % names.length],
          team,
          isBot: true,
          x: sp.x + (Math.random() - 0.5) * 2,
          y: sp.y,
          z: sp.z + (Math.random() - 0.5) * 2,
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
        });
        this.brains.set(id, {
          waypoint: arena.botWaypoints[Math.floor(Math.random() * arena.botWaypoints.length)],
          retargetAt: 0,
          fireCooldown: 0.4 + Math.random() * 0.6,
          strafeDir: Math.random() > 0.5 ? 1 : -1,
          strafeSwitchAt: 0,
          jetCooldown: 2,
          jetUntil: 0,
        });
      }
    }
  }

  public updateBots(
    bots: Map<string, CombatantState>,
    allCombatants: CombatantState[],
    arena: ArenaData,
    dt: number,
    nowSec: number,
    onBotFire: (
      bot: CombatantState,
      origin: THREE.Vector3,
      hitPoint: THREE.Vector3,
      target: CombatantState | null,
      damage: number,
      headshot: boolean
    ) => void
  ) {
    const tmpOrigin = new THREE.Vector3();
    const tmpTarget = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();

    for (const bot of bots.values()) {
      if (!bot.alive) {
        if (Date.now() >= bot.respawnAt) {
          const spawns = arena.spawnPoints[bot.team];
          const sp = spawns[Math.floor(Math.random() * spawns.length)];
          bot.x = sp.x + (Math.random() - 0.5) * 2;
          bot.y = sp.y;
          bot.z = sp.z + (Math.random() - 0.5) * 2;
          bot.vx = 0;
          bot.vy = 0;
          bot.vz = 0;
          bot.hp = bot.maxHp;
          bot.shield = bot.maxShield;
          bot.alive = true;
          bot.jetActive = false;
        }
        continue;
      }

      let brain = this.brains.get(bot.id);
      if (!brain) {
        brain = {
          waypoint: arena.nodePosition,
          retargetAt: 0,
          fireCooldown: 0.5,
          strafeDir: 1,
          strafeSwitchAt: 0,
          jetCooldown: 2,
          jetUntil: 0,
        };
        this.brains.set(bot.id, brain);
      }

      // Passive shield recharge
      if (bot.shield < bot.maxShield) {
        bot.shield = Math.min(bot.maxShield, bot.shield + dt * 3.5);
      }

      // Find nearest visible enemy
      let nearestEnemy: CombatantState | null = null;
      let nearestDist = 42;

      tmpOrigin.set(bot.x, bot.y + 1.48, bot.z);
      for (const other of allCombatants) {
        if (!other.alive || other.team === bot.team) continue;
        tmpTarget.set(other.x, other.y + 1.25, other.z);
        const d = tmpOrigin.distanceTo(tmpTarget);
        if (d < nearestDist) {
          tmpDir.copy(tmpTarget).sub(tmpOrigin).normalize();
          const hitWall = raycastColliders(tmpOrigin, tmpDir, d, arena.colliders);
          if (hitWall >= d - 0.45) {
            nearestDist = d;
            nearestEnemy = other;
          }
        }
      }

      // Choose movement waypoint: bias heavily toward Node 09 + rooftop flanks
      const distToWp = Math.hypot(brain.waypoint.x - bot.x, brain.waypoint.z - bot.z);
      if (distToWp < 2.2 || nowSec > brain.retargetAt) {
        brain.retargetAt = nowSec + 3.5 + Math.random() * 3;
        if (Math.random() < 0.48) {
          const ang = Math.random() * Math.PI * 2;
          const r = 1.8 + Math.random() * 4.2;
          brain.waypoint = { x: Math.cos(ang) * r, y: 0.2, z: Math.sin(ang) * r };
        } else {
          brain.waypoint = arena.botWaypoints[Math.floor(Math.random() * arena.botWaypoints.length)];
        }
      }

      if (nowSec > brain.strafeSwitchAt) {
        brain.strafeDir = -brain.strafeDir;
        brain.strafeSwitchAt = nowSec + 1.1 + Math.random() * 1.4;
      }

      // Compute desired horizontal velocity
      let moveX = 0;
      let moveZ = 0;
      const moveSpeed = 6.2;

      if (nearestEnemy && nearestDist < 19) {
        // Combat strafe while holding spacing
        const dx = nearestEnemy.x - bot.x;
        const dz = nearestEnemy.z - bot.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const nx = dx / len;
        const nz = dz / len;
        // Perpendicular strafe
        moveX = -nz * brain.strafeDir * moveSpeed * 0.85;
        moveZ = nx * brain.strafeDir * moveSpeed * 0.85;
        if (nearestDist > 12) {
          moveX += nx * moveSpeed * 0.45;
          moveZ += nz * moveSpeed * 0.45;
        } else if (nearestDist < 5.5) {
          moveX -= nx * moveSpeed * 0.4;
          moveZ -= nz * moveSpeed * 0.4;
        }
        bot.yaw = Math.atan2(-dx, -dz);
      } else {
        const dx = brain.waypoint.x - bot.x;
        const dz = brain.waypoint.z - bot.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        moveX = (dx / len) * moveSpeed;
        moveZ = (dz / len) * moveSpeed;
        bot.yaw = Math.atan2(-dx, -dz);
      }

      bot.vx += (moveX - bot.vx) * Math.min(1, dt * 8);
      bot.vz += (moveZ - bot.vz) * Math.min(1, dt * 8);

      // Wing-jet hop when climbing toward a higher waypoint or evading
      if (brain.waypoint.y > bot.y + 1.5 && nowSec > brain.jetCooldown) {
        brain.jetUntil = nowSec + 0.65;
        brain.jetCooldown = nowSec + 4.0;
      }
      if (nowSec < brain.jetUntil) {
        bot.vy = Math.min(9.5, bot.vy + 29 * dt);
        bot.jetActive = true;
      } else {
        bot.vy -= 21 * dt;
        bot.jetActive = false;
      }

      // Check jump pads
      for (const pad of arena.jumpPads) {
        if (Math.hypot(bot.x - pad.x, bot.z - pad.z) < pad.radius && Math.abs(bot.y - pad.y) < 1.2) {
          bot.vy = pad.boostY;
          bot.vx += pad.boostX;
          bot.vz += pad.boostZ;
          bot.jetActive = true;
        }
      }

      const pos = { x: bot.x, y: bot.y, z: bot.z };
      const vel = { x: bot.vx, y: bot.vy, z: bot.vz };
      resolveEntityPhysics(pos, vel, dt, arena.colliders, arena.worldLimit);
      bot.x = pos.x;
      bot.y = pos.y;
      bot.z = pos.z;
      bot.vx = vel.x;
      bot.vy = vel.y;
      bot.vz = vel.z;
      bot.lastUpdated = Date.now();

      // Firing logic (fair tactical bursts!)
      brain.fireCooldown -= dt;
      if (nearestEnemy && brain.fireCooldown <= 0) {
        brain.fireCooldown = 0.24 + Math.random() * 0.22;
        const spread = 0.085;
        const aimPoint = new THREE.Vector3(
          nearestEnemy.x + (Math.random() - 0.5) * spread * nearestDist * 1.4,
          nearestEnemy.y + 1.18 + (Math.random() - 0.5) * spread * nearestDist,
          nearestEnemy.z + (Math.random() - 0.5) * spread * nearestDist * 1.4
        );
        const shotOrigin = new THREE.Vector3(bot.x, bot.y + 1.44, bot.z);
        const shotDir = aimPoint.clone().sub(shotOrigin).normalize();
        const wallDist = raycastColliders(shotOrigin, shotDir, 55, arena.colliders);
        const hitChance = nearestDist < 14 ? 0.44 : nearestDist < 24 ? 0.3 : 0.18;

        if (Math.random() < hitChance && wallDist >= nearestDist - 0.4) {
          const hs = Math.random() < 0.14;
          const dmg = hs ? 19 : 11;
          onBotFire(bot, shotOrigin, aimPoint, nearestEnemy, dmg, hs);
        } else {
          const missPoint = shotOrigin.clone().addScaledVector(shotDir, Math.min(wallDist, nearestDist + 3));
          onBotFire(bot, shotOrigin, missPoint, null, 0, false);
        }
      }
    }
  }
}

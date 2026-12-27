import * as THREE from 'three';
import type { ArenaData } from '../world/arenaBuilder';
import { raycastColliders, resolveEntityPhysics } from '../world/arenaBuilder';
import type {
  BoxCollider,
  CombatantState,
  MatchState,
  NavNode,
  SmokeCloudState,
  TeamId,
  WeaponId,
} from '../types';

interface BotBrain {
  path: string[];
  goalNodeId: string;
  replanAt: number;
  fireCooldown: number;
  burstLeft: number;
  strafeDir: number;
  strafeSwitchAt: number;
  lastCheckPos: { x: number; z: number };
  lastCheckAt: number;
  laneBias: 'A' | 'MID' | 'B';
  plantingUntil: number;
  defusingUntil: number;
}

const EMBER_NAMES = ['VEX', 'RAZE-9', 'KILN'];
const COBALT_NAMES = ['OSSIA', 'SOVA-7', 'BRUNT'];
const BOT_WEAPONS: WeaponId[] = ['vandal', 'spectre', 'vandal'];

function findNearestNode(x: number, z: number, nodes: NavNode[]): NavNode {
  let best = nodes[0];
  let bestD = Infinity;
  for (const n of nodes) {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/** BFS shortest path on the verified unobstructed NavGraph */
function computePath(startId: string, goalId: string, navMap: Map<string, NavNode>): string[] {
  if (startId === goalId) return [goalId];
  const queue: string[][] = [[startId]];
  const visited = new Set<string>([startId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const tail = cur[cur.length - 1];
    const node = navMap.get(tail);
    if (!node) continue;
    for (const nextId of node.neighbors) {
      if (visited.has(nextId)) continue;
      const nextPath = [...cur, nextId];
      if (nextId === goalId) return nextPath;
      visited.add(nextId);
      queue.push(nextPath);
    }
  }
  return [goalId];
}

function rayBlockedBySmoke(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  smokes: SmokeCloudState[]
): boolean {
  const seg = target.clone().sub(origin);
  const segLenSq = seg.lengthSq();
  if (segLenSq < 0.01) return false;
  for (const s of smokes) {
    const toC = new THREE.Vector3(s.x - origin.x, s.y + 1.2 - origin.y, s.z - origin.z);
    const t = Math.max(0, Math.min(1, toC.dot(seg) / segLenSq));
    const closest = origin.clone().addScaledVector(seg, t);
    const dist = closest.distanceTo(new THREE.Vector3(s.x, s.y + 1.2, s.z));
    if (dist < s.radius * 0.88) return true;
  }
  return false;
}

export class BotManager {
  private brains = new Map<string, BotBrain>();

  public ensureRoster(
    existingBots: Map<string, CombatantState>,
    humanCounts: Record<TeamId, number>,
    teamSize: number,
    arena: ArenaData
  ) {
    const lanes: Array<'A' | 'MID' | 'B'> = ['MID', 'A', 'B'];
    for (const team of ['ember', 'cobalt'] as TeamId[]) {
      const needed = Math.max(0, teamSize - humanCounts[team]);
      const teamBots = Array.from(existingBots.values()).filter((b) => b.team === team);

      while (teamBots.length > needed) {
        const drop = teamBots.pop()!;
        existingBots.delete(drop.id);
        this.brains.delete(drop.id);
      }

      for (let i = 0; i < needed; i++) {
        const id = `bot_${team}_${i}`;
        if (existingBots.has(id)) continue;
        const spawns = arena.spawnPoints[team];
        const sp = spawns[i % spawns.length];
        const names = team === 'ember' ? EMBER_NAMES : COBALT_NAMES;
        existingBots.set(id, {
          id,
          name: names[i % names.length],
          team,
          isBot: true,
          weapon: BOT_WEAPONS[i % BOT_WEAPONS.length],
          x: sp.x + (Math.random() - 0.5) * 1.4,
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
        });
        this.brains.set(id, {
          path: [],
          goalNodeId: team === 'ember' ? 'mid_n' : 'mid_s',
          replanAt: 0,
          fireCooldown: 0.35 + Math.random() * 0.35,
          burstLeft: 3,
          strafeDir: Math.random() > 0.5 ? 1 : -1,
          strafeSwitchAt: 0,
          lastCheckPos: { x: sp.x, z: sp.z },
          lastCheckAt: 0,
          laneBias: lanes[i % lanes.length],
          plantingUntil: 0,
          defusingUntil: 0,
        });
      }
    }
  }

  public resetForNewRound(bots: Map<string, CombatantState>, arena: ArenaData) {
    let ei = 0;
    let ci = 0;
    const lanes: Array<'A' | 'MID' | 'B'> = ['MID', 'A', 'B'];
    for (const bot of bots.values()) {
      const idx = bot.team === 'ember' ? ei++ : ci++;
      const spawns = arena.spawnPoints[bot.team];
      const sp = spawns[idx % spawns.length];
      bot.x = sp.x + (Math.random() - 0.5) * 1.4;
      bot.y = sp.y;
      bot.z = sp.z;
      bot.vx = 0;
      bot.vy = 0;
      bot.vz = 0;
      bot.yaw = bot.team === 'ember' ? Math.PI : 0;
      bot.pitch = 0;
      bot.hp = bot.maxHp;
      bot.armor = bot.maxArmor;
      bot.alive = true;
      bot.crouching = false;
      bot.jetActive = false;

      const lane = lanes[(idx + Math.floor(Math.random() * 3)) % 3];
      this.brains.set(bot.id, {
        path: [],
        goalNodeId:
          lane === 'A'
            ? bot.team === 'ember'
              ? 'a_site_e'
              : 'a_entry'
            : lane === 'B'
              ? bot.team === 'ember'
                ? 'b_site_w'
                : 'b_entry'
              : bot.team === 'ember'
                ? 'mid_nw'
                : 'mid_se',
        replanAt: 0,
        fireCooldown: 0.35,
        burstLeft: 3,
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        strafeSwitchAt: 0,
        lastCheckPos: { x: bot.x, z: bot.z },
        lastCheckAt: 0,
        laneBias: lane,
        plantingUntil: 0,
        defusingUntil: 0,
      });
    }
  }

  public alertBotDamaged(botId: string, attackerX: number, attackerZ: number, bots: Map<string, CombatantState>) {
    const bot = bots.get(botId);
    if (!bot || !bot.alive) return;
    // Snap facing toward incoming gunfire just like a real tactical player!
    bot.yaw = Math.atan2(-(attackerX - bot.x), -(attackerZ - bot.z));
  }

  public updateBots(
    bots: Map<string, CombatantState>,
    allCombatants: CombatantState[],
    arena: ArenaData,
    activeColliders: BoxCollider[],
    match: MatchState,
    dt: number,
    nowSec: number,
    callbacks: {
      onBotFire: (
        bot: CombatantState,
        origin: THREE.Vector3,
        hitPoint: THREE.Vector3,
        target: CombatantState | null,
        damage: number,
        headshot: boolean
      ) => void;
      onBotPlantSpike: (bot: CombatantState, site: 'A' | 'B') => void;
      onBotDefuseSpike: (bot: CombatantState) => void;
    }
  ) {
    const tmpOrigin = new THREE.Vector3();
    const tmpTarget = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();

    for (const bot of bots.values()) {
      if (!bot.alive) continue;

      let brain = this.brains.get(bot.id);
      if (!brain) {
        brain = {
          path: [],
          goalNodeId: 'mid_nw',
          replanAt: 0,
          fireCooldown: 0.4,
          burstLeft: 3,
          strafeDir: 1,
          strafeSwitchAt: 0,
          lastCheckPos: { x: bot.x, z: bot.z },
          lastCheckAt: nowSec,
          laneBias: 'MID',
          plantingUntil: 0,
          defusingUntil: 0,
        };
        this.brains.set(bot.id, brain);
      }

      // During Buy Phase: walk right up to the buy barrier in their assigned lane so they burst out immediately!
      if (match.phase === 'buy') {
        const targetX = brain.laneBias === 'A' ? -17.5 : brain.laneBias === 'B' ? 17.5 : 0;
        const targetZ = bot.team === 'ember' ? -20.2 : 20.2;
        const dx = targetX - bot.x;
        const dz = targetZ - bot.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.8) {
          bot.vx = (dx / d) * 5.2;
          bot.vz = (dz / d) * 5.2;
          bot.yaw = Math.atan2(-dx, -dz);
        } else {
          bot.vx = 0;
          bot.vz = 0;
          bot.yaw = bot.team === 'ember' ? Math.PI : 0;
        }
        bot.vy -= 22 * dt;
        const pos = { x: bot.x, y: bot.y, z: bot.z };
        const vel = { x: bot.vx, y: bot.vy, z: bot.vz };
        resolveEntityPhysics(pos, vel, dt, activeColliders, arena.worldLimitX, arena.worldLimitZ);
        bot.x = pos.x;
        bot.y = pos.y;
        bot.z = pos.z;
        bot.vx = vel.x;
        bot.vy = vel.y;
        bot.vz = vel.z;
        continue;
      }

      if (match.phase !== 'live') {
        bot.vx *= 0.8;
        bot.vz *= 0.8;
        continue;
      }

      // 1) Scan for visible enemies (respecting walls + active tactical smokes!)
      let visibleEnemy: CombatantState | null = null;
      let visibleDist = 48;
      tmpOrigin.set(bot.x, bot.y + 1.52, bot.z);

      for (const other of allCombatants) {
        if (!other.alive || other.team === bot.team) continue;
        tmpTarget.set(other.x, other.y + 1.25, other.z);
        const d = tmpOrigin.distanceTo(tmpTarget);
        if (d < visibleDist) {
          tmpDir.copy(tmpTarget).sub(tmpOrigin).normalize();
          const wallDist = raycastColliders(tmpOrigin, tmpDir, d, activeColliders);
          if (wallDist >= d - 0.5 && !rayBlockedBySmoke(tmpOrigin, tmpTarget, match.smokes)) {
            visibleDist = d;
            visibleEnemy = other;
          }
        }
      }

      // 2) Objective / Tactical Path Planning (BFS over guaranteed wall-free NavGraph)
      if (nowSec > brain.replanAt || brain.path.length === 0) {
        brain.replanAt = nowSec + 3.2 + Math.random() * 2.2;
        const startNode = findNearestNode(bot.x, bot.z, arena.navNodes);
        let goalId = brain.goalNodeId;

        if (match.spike.planted && match.spike.site) {
          // Both teams converge immediately on the planted Spike site!
          goalId = match.spike.site === 'A' ? 'a_site_e' : 'b_site_w';
        } else {
          // Pick aggressive tactical destinations: push sites, contest Mid, or hunt nearest alive enemy!
          const aliveEnemies = allCombatants.filter((c) => c.alive && c.team !== bot.team);
          if (aliveEnemies.length > 0 && Math.random() < 0.55) {
            const prey = aliveEnemies[Math.floor(Math.random() * aliveEnemies.length)];
            goalId = findNearestNode(prey.x, prey.z, arena.navNodes).id;
          } else if (bot.team === 'ember') {
            const goals = ['a_site_e', 'b_site_w', 'mid_sw', 'mid_se', 'a_link', 'b_link'];
            goalId = goals[Math.floor(Math.random() * goals.length)];
          } else {
            const goals = ['a_site_e', 'b_site_w', 'mid_nw', 'mid_ne', 'a_entry', 'b_entry'];
            goalId = goals[Math.floor(Math.random() * goals.length)];
          }
        }

        brain.goalNodeId = goalId;
        brain.path = computePath(startNode.id, goalId, arena.navMap);
      }

      // 3) Bot Spike Plant (Attacker on Site with no immediate duel) / Defuse (Defender at Spike)
      if (!match.spike.planted && bot.team === 'ember' && !visibleEnemy) {
        for (const site of arena.sites) {
          if (Math.hypot(bot.x - site.x, bot.z - site.z) < site.radius - 0.8) {
            if (brain.plantingUntil === 0) {
              brain.plantingUntil = nowSec + 2.4;
            } else if (nowSec >= brain.plantingUntil) {
              brain.plantingUntil = 0;
              callbacks.onBotPlantSpike(bot, site.id);
            }
            bot.vx *= 0.6;
            bot.vz *= 0.6;
            bot.crouching = true;
            break;
          }
        }
      } else {
        brain.plantingUntil = 0;
        bot.crouching = false;
      }

      if (match.spike.planted && bot.team === 'cobalt' && !visibleEnemy) {
        const dSpike = Math.hypot(bot.x - match.spike.x, bot.z - match.spike.z);
        if (dSpike < 2.6) {
          if (brain.defusingUntil === 0) {
            brain.defusingUntil = nowSec + 3.2;
          } else if (nowSec >= brain.defusingUntil) {
            brain.defusingUntil = 0;
            callbacks.onBotDefuseSpike(bot);
          }
          bot.vx *= 0.5;
          bot.vz *= 0.5;
          bot.crouching = true;
        } else {
          brain.defusingUntil = 0;
        }
      } else {
        brain.defusingUntil = 0;
      }

      // 4) Movement execution (Counter-strafe during gunfight OR brisk sprint along NavGraph!)
      if (nowSec > brain.strafeSwitchAt) {
        brain.strafeDir = -brain.strafeDir;
        brain.strafeSwitchAt = nowSec + 0.65 + Math.random() * 0.85;
      }

      const moveSpeed = 6.6;
      let targetVx = 0;
      let targetVz = 0;

      if (visibleEnemy) {
        const dx = visibleEnemy.x - bot.x;
        const dz = visibleEnemy.z - bot.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const nx = dx / len;
        const nz = dz / len;
        // Valorant counter-strafe duel movement
        targetVx = -nz * brain.strafeDir * 4.4;
        targetVz = nx * brain.strafeDir * 4.4;
        if (visibleDist > 16) {
          targetVx += nx * 3.2;
          targetVz += nz * 3.2;
        } else if (visibleDist < 5.5) {
          targetVx -= nx * 2.4;
          targetVz -= nz * 2.4;
        }
        bot.yaw = Math.atan2(-dx, -dz);
      } else if (brain.plantingUntil === 0 && brain.defusingUntil === 0) {
        // Advance cleanly along NavGraph
        while (brain.path.length > 0) {
          const wp = arena.navMap.get(brain.path[0]);
          if (!wp) {
            brain.path.shift();
            continue;
          }
          const dx = wp.x - bot.x;
          const dz = wp.z - bot.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.35) {
            brain.path.shift();
            continue;
          }
          targetVx = (dx / d) * moveSpeed;
          targetVz = (dz / d) * moveSpeed;
          bot.yaw = Math.atan2(-dx, -dz);
          break;
        }
      }

      // Stuck Watchdog: if bot didn't move meaningfully over 0.9s while trying to walk, reroute immediately!
      if (nowSec - brain.lastCheckAt > 0.9) {
        const moved = Math.hypot(bot.x - brain.lastCheckPos.x, bot.z - brain.lastCheckPos.z);
        brain.lastCheckPos = { x: bot.x, z: bot.z };
        brain.lastCheckAt = nowSec;
        if (!visibleEnemy && brain.plantingUntil === 0 && brain.defusingUntil === 0 && moved < 0.45) {
          const nearest = findNearestNode(bot.x, bot.z, arena.navNodes);
          const nextNeighbor =
            nearest.neighbors[Math.floor(Math.random() * nearest.neighbors.length)] || nearest.id;
          brain.path = [nearest.id, nextNeighbor];
          bot.vy = 6.2; // Little hop clear of any crate corner
        }
      }

      bot.vx += (targetVx - bot.vx) * Math.min(1, dt * 11);
      bot.vz += (targetVz - bot.vz) * Math.min(1, dt * 11);
      bot.vy -= 22 * dt;

      const pos = { x: bot.x, y: bot.y, z: bot.z };
      const vel = { x: bot.vx, y: bot.vy, z: bot.vz };
      resolveEntityPhysics(pos, vel, dt, activeColliders, arena.worldLimitX, arena.worldLimitZ);
      bot.x = pos.x;
      bot.y = pos.y;
      bot.z = pos.z;
      bot.vx = vel.x;
      bot.vy = vel.y;
      bot.vz = vel.z;
      bot.lastUpdated = Date.now();

      // 5) Crisp Valorant 3-round tactical bursts!
      brain.fireCooldown -= dt;
      if (visibleEnemy && brain.fireCooldown <= 0) {
        brain.burstLeft -= 1;
        if (brain.burstLeft <= 0) {
          brain.burstLeft = 3;
          brain.fireCooldown = 0.55 + Math.random() * 0.35; // Pause between bursts (fair & realistic!)
        } else {
          brain.fireCooldown = 0.14;
        }

        const shotOrigin = new THREE.Vector3(bot.x, bot.y + 1.48, bot.z);
        const aimSpread = visibleDist < 12 ? 0.055 : 0.08;
        const aimPoint = new THREE.Vector3(
          visibleEnemy.x + (Math.random() - 0.5) * aimSpread * visibleDist,
          visibleEnemy.y + 1.2 + (Math.random() - 0.5) * aimSpread * visibleDist * 0.7,
          visibleEnemy.z + (Math.random() - 0.5) * aimSpread * visibleDist
        );
        const shotDir = aimPoint.clone().sub(shotOrigin).normalize();
        const wallDist = raycastColliders(shotOrigin, shotDir, 60, activeColliders);
        const hitChance = visibleDist < 12 ? 0.42 : visibleDist < 24 ? 0.28 : 0.16;

        if (Math.random() < hitChance && wallDist >= visibleDist - 0.45) {
          const hs = Math.random() < 0.15;
          const dmg = hs ? 42 : 22;
          callbacks.onBotFire(bot, shotOrigin, aimPoint, visibleEnemy, dmg, hs);
        } else {
          const missPt = shotOrigin.clone().addScaledVector(shotDir, Math.min(wallDist, visibleDist + 2.5));
          callbacks.onBotFire(bot, shotOrigin, missPt, null, 0, false);
        }
      }
    }
  }
}

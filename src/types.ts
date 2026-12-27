export type TeamId = 'ember' | 'cobalt';
export type GameMode = '3v3' | '1v1';
export type WeaponId = 'vandal' | 'spectre' | 'operator';
export type RoundPhase = 'buy' | 'live' | 'round_end' | 'match_end';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  subtitle: string;
  damageBody: number;
  damageHead: number;
  fireRate: number; // seconds between shots
  magSize: number;
  reloadTime: number;
  spreadHip: number;
  spreadAds: number;
  adsFov: number;
  scoped: boolean;
  auto: boolean;
  recoilKick: number;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  vandal: {
    id: 'vandal',
    name: 'VANDAL-9',
    subtitle: 'Heavy Rifle · 1-Tap HS',
    damageBody: 40,
    damageHead: 160,
    fireRate: 0.115,
    magSize: 25,
    reloadTime: 1.5,
    spreadHip: 0.012,
    spreadAds: 0.0025,
    adsFov: 56,
    scoped: false,
    auto: true,
    recoilKick: 0.055,
  },
  spectre: {
    id: 'spectre',
    name: 'RIPRAP SMG',
    subtitle: 'Rapid Close-Quarters',
    damageBody: 26,
    damageHead: 78,
    fireRate: 0.075,
    magSize: 32,
    reloadTime: 1.25,
    spreadHip: 0.018,
    spreadAds: 0.007,
    adsFov: 60,
    scoped: false,
    auto: true,
    recoilKick: 0.032,
  },
  operator: {
    id: 'operator',
    name: 'OPERATOR-X',
    subtitle: 'Sniper · 1-Shot Body',
    damageBody: 150,
    damageHead: 255,
    fireRate: 1.15,
    magSize: 5,
    reloadTime: 2.1,
    spreadHip: 0.055,
    spreadAds: 0.0005,
    adsFov: 26,
    scoped: true,
    auto: false,
    recoilKick: 0.14,
  },
};

export interface CombatantState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
  weapon: WeaponId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  alive: boolean;
  crouching: boolean;
  jetActive: boolean;
  kills: number;
  deaths: number;
  lastUpdated: number;
}

export interface SpikeState {
  planted: boolean;
  site: 'A' | 'B' | null;
  x: number;
  y: number;
  z: number;
  detonateAt: number; // ms timestamp
  defusingBy: string | null;
  defuseProgress: number; // 0..1
}

export interface SmokeCloudState {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  expiresAt: number;
  team: TeamId;
}

export interface MatchState {
  mode: GameMode;
  round: number;
  roundsToWin: number;
  phase: RoundPhase;
  phaseEndsAt: number;
  emberRounds: number;
  cobaltRounds: number;
  lastRoundWinner: TeamId | null;
  lastRoundReason: string;
  spike: SpikeState;
  smokes: SmokeCloudState[];
  winner: TeamId | null;
}

export interface MorphicAssetEntry {
  key: string;
  role: string;
  morphicModel: string;
  morphicAssetId: string;
  path: string;
  kind: 'glb' | 'texture' | 'portrait' | 'audio';
  status: 'pending' | 'loaded' | 'fallback';
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'bridge' | 'cover' | 'wall' | 'barrier';
  blocksBullets?: boolean;
}

export interface NavNode {
  id: string;
  x: number;
  y: number;
  z: number;
  zone: 'ember_spawn' | 'cobalt_spawn' | 'a_main' | 'a_site' | 'mid' | 'b_main' | 'b_site' | 'heaven';
  neighbors: string[];
}

export interface SiteZone {
  id: 'A' | 'B';
  x: number;
  z: number;
  radius: number;
}

export interface NetShootEvent {
  type: 'shoot';
  shooterId: string;
  team: TeamId;
  weapon: WeaponId;
  ox: number;
  oy: number;
  oz: number;
  tx: number;
  ty: number;
  tz: number;
}

export interface NetHitEvent {
  type: 'hit';
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  targetId: string;
  damage: number;
  headshot: boolean;
  weapon: WeaponId;
}

export interface NetKillEvent {
  type: 'kill';
  killerId: string;
  killerName: string;
  killerTeam: TeamId;
  victimId: string;
  victimName: string;
  victimTeam: TeamId;
  headshot: boolean;
  weapon: WeaponId;
}

export interface NetSmokeEvent {
  type: 'smoke';
  smoke: SmokeCloudState;
}

export interface NetSpikeEvent {
  type: 'spike';
  action: 'plant' | 'defuse_complete';
  site: 'A' | 'B';
  x: number;
  y: number;
  z: number;
  byName: string;
  byTeam: TeamId;
}

export interface NetStatePacket {
  type: 'player_state';
  state: CombatantState;
}

export interface NetHostSyncPacket {
  type: 'host_sync';
  hostId: string;
  match: MatchState;
  bots: CombatantState[];
}

export interface NetPresencePacket {
  type: 'presence';
  peerId: string;
  name: string;
  team: TeamId;
  mode: GameMode;
  ts: number;
}

export interface NetRematchPacket {
  type: 'rematch';
  mode: GameMode;
  ts: number;
}

export type NetPacket =
  | NetShootEvent
  | NetHitEvent
  | NetKillEvent
  | NetSmokeEvent
  | NetSpikeEvent
  | NetStatePacket
  | NetHostSyncPacket
  | NetPresencePacket
  | NetRematchPacket;

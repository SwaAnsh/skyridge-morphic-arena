export type TeamId = 'ember' | 'cobalt';
export type GameMode = '3v3' | '1v1';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CombatantState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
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
  shield: number;
  maxShield: number;
  alive: boolean;
  respawnAt: number;
  jetActive: boolean;
  kills: number;
  deaths: number;
  lastUpdated: number;
}

export interface NodeState {
  /** -100 = full cobalt, 0 = neutral, +100 = full ember */
  progress: number;
  owner: TeamId | 'neutral';
  contested: boolean;
  emberInZone: number;
  cobaltInZone: number;
}

export interface MatchState {
  mode: GameMode;
  emberScore: number;
  cobaltScore: number;
  scoreLimit: number;
  timeRemaining: number;
  node: NodeState;
  winner: TeamId | 'draw' | null;
  startedAt: number;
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
  kind: 'building' | 'bridge' | 'cover' | 'wall' | 'ramp';
  rampDir?: '+x' | '-x' | '+z' | '-z';
}

export interface JumpPad {
  x: number;
  y: number;
  z: number;
  radius: number;
  boostY: number;
  boostX: number;
  boostZ: number;
}

export interface NetShootEvent {
  type: 'shoot';
  shooterId: string;
  team: TeamId;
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
  | NetStatePacket
  | NetHostSyncPacket
  | NetPresencePacket
  | NetRematchPacket;

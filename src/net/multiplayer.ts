import mqtt, { type MqttClient } from 'mqtt';
import type {
  CombatantState,
  GameMode,
  MatchState,
  NetHitEvent,
  NetHostSyncPacket,
  NetKillEvent,
  NetPacket,
  NetPresencePacket,
  NetRematchPacket,
  NetShootEvent,
  NetSmokeEvent,
  NetSpikeEvent,
  TeamId,
} from '../types';

export interface PeerInfo {
  peerId: string;
  name: string;
  team: TeamId;
  mode: GameMode;
  lastSeen: number;
}

export interface MultiplayerCallbacks {
  onStatusChange: (status: 'connecting' | 'live' | 'offline', detail: string) => void;
  onPeersChange: (peers: PeerInfo[], isHost: boolean) => void;
  onRemotePlayerState: (state: CombatantState) => void;
  onHostSync: (packet: NetHostSyncPacket) => void;
  onShoot: (ev: NetShootEvent) => void;
  onHit: (ev: NetHitEvent) => void;
  onKill: (ev: NetKillEvent) => void;
  onSmoke: (ev: NetSmokeEvent) => void;
  onSpike: (ev: NetSpikeEvent) => void;
  onRematch: (ev: NetRematchPacket) => void;
}

const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export class MultiplayerClient {
  public readonly peerId: string;
  private client: MqttClient | null = null;
  private roomCode = 'VAL100';
  private brokerIndex = 0;
  private peers = new Map<string, PeerInfo>();
  private callbacks: MultiplayerCallbacks;
  private presenceTimer: number | null = null;
  private localName = 'SKIRR';
  private localTeam: TeamId = 'ember';
  private localMode: GameMode = '3v3';
  private connected = false;
  private lastHostSyncAt = 0;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
    this.peerId = `p_${Math.random().toString(36).slice(2, 10)}`;
  }

  public connect(roomCode: string, name: string, team: TeamId, mode: GameMode) {
    this.disconnect();
    this.roomCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'VAL100';
    this.localName = name;
    this.localTeam = team;
    this.localMode = mode;
    this.lastHostSyncAt = 0;
    this.peers.clear();
    this.peers.set(this.peerId, {
      peerId: this.peerId,
      name,
      team,
      mode,
      lastSeen: Date.now(),
    });
    this.tryBroker(0);
  }

  public updateIdentity(name: string, team: TeamId, mode: GameMode) {
    this.localName = name;
    this.localTeam = team;
    this.localMode = mode;
    const self = this.peers.get(this.peerId);
    if (self) {
      self.name = name;
      self.team = team;
      self.mode = mode;
      self.lastSeen = Date.now();
    }
    this.sendPresence();
  }

  /** Authoritative host check WITH automatic heartbeat failover so bots NEVER freeze! */
  public isHost(): boolean {
    const ids = Array.from(this.peers.keys()).sort();
    if (ids.length <= 1 || ids[0] === this.peerId) return true;
    // Failover: if designated host hasn't synced in 2.2s, simulate locally so game never stalls
    if (this.lastHostSyncAt === 0 || Date.now() - this.lastHostSyncAt > 2200) {
      return true;
    }
    return false;
  }

  public getPeers(): PeerInfo[] {
    return Array.from(this.peers.values());
  }

  private topic(channel: string): string {
    return `morphic-val/v2/${this.roomCode}/${channel}`;
  }

  private tryBroker(idx: number) {
    this.brokerIndex = idx;
    const url = BROKERS[idx % BROKERS.length];
    this.callbacks.onStatusChange('connecting', `Connecting room ${this.roomCode}...`);

    const client = mqtt.connect(url, {
      clientId: `mval_${this.peerId}_${Date.now().toString(36)}`,
      connectTimeout: 6000,
      reconnectPeriod: 4000,
      clean: true,
    });
    this.client = client;

    client.on('connect', () => {
      this.connected = true;
      client.subscribe(this.topic('#'), { qos: 0 });
      this.callbacks.onStatusChange('live', `Live room ${this.roomCode}`);
      this.sendPresence();
      this.emitPeers();

      if (this.presenceTimer !== null) window.clearInterval(this.presenceTimer);
      this.presenceTimer = window.setInterval(() => {
        this.sendPresence();
        this.pruneStalePeers();
      }, 1500);
    });

    client.on('error', () => {
      if (!this.connected && this.brokerIndex + 1 < BROKERS.length) {
        client.end(true);
        this.tryBroker(this.brokerIndex + 1);
      } else {
        this.callbacks.onStatusChange('offline', 'Offline solo + bots active');
      }
    });

    client.on('offline', () => {
      this.connected = false;
      this.callbacks.onStatusChange('connecting', 'Reconnecting...');
    });

    client.on('message', (_topic, payload) => {
      try {
        const msg = JSON.parse(payload.toString()) as NetPacket & { sender?: string };
        if (msg.sender === this.peerId) return;

        switch (msg.type) {
          case 'presence': {
            this.peers.set(msg.peerId, {
              peerId: msg.peerId,
              name: msg.name,
              team: msg.team,
              mode: msg.mode,
              lastSeen: Date.now(),
            });
            this.emitPeers();
            break;
          }
          case 'player_state': {
            const st = msg.state;
            if (st.id === this.peerId) return;
            const existing = this.peers.get(st.id);
            if (!existing) {
              this.peers.set(st.id, {
                peerId: st.id,
                name: st.name,
                team: st.team,
                mode: this.localMode,
                lastSeen: Date.now(),
              });
              this.emitPeers();
            } else {
              existing.lastSeen = Date.now();
              existing.team = st.team;
              existing.name = st.name;
            }
            this.callbacks.onRemotePlayerState(st);
            break;
          }
          case 'host_sync': {
            if (msg.hostId !== this.peerId) {
              this.lastHostSyncAt = Date.now();
              this.callbacks.onHostSync(msg);
            }
            break;
          }
          case 'shoot':
            this.callbacks.onShoot(msg);
            break;
          case 'hit':
            this.callbacks.onHit(msg);
            break;
          case 'kill':
            this.callbacks.onKill(msg);
            break;
          case 'smoke':
            this.callbacks.onSmoke(msg);
            break;
          case 'spike':
            this.callbacks.onSpike(msg);
            break;
          case 'rematch':
            this.callbacks.onRematch(msg);
            break;
        }
      } catch {
        // Ignore malformed packets
      }
    });
  }

  private pruneStalePeers() {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of this.peers.entries()) {
      if (id === this.peerId) {
        p.lastSeen = now;
        continue;
      }
      if (now - p.lastSeen > 5500) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitPeers();
  }

  private emitPeers() {
    this.callbacks.onPeersChange(this.getPeers(), this.isHost());
  }

  private publish(channel: string, packet: NetPacket) {
    if (!this.client || !this.connected) return;
    this.client.publish(
      this.topic(channel),
      JSON.stringify({ ...packet, sender: this.peerId }),
      { qos: 0 }
    );
  }

  public sendPresence() {
    const pkt: NetPresencePacket = {
      type: 'presence',
      peerId: this.peerId,
      name: this.localName,
      team: this.localTeam,
      mode: this.localMode,
      ts: Date.now(),
    };
    this.publish('presence', pkt);
  }

  public sendPlayerState(state: CombatantState) {
    this.publish(`state/${this.peerId}`, { type: 'player_state', state });
  }

  public sendHostSync(match: MatchState, bots: CombatantState[]) {
    if (!this.isHost()) return;
    this.publish('host', {
      type: 'host_sync',
      hostId: this.peerId,
      match,
      bots,
    });
  }

  public sendShoot(ev: Omit<NetShootEvent, 'type'>) {
    this.publish('events', { type: 'shoot', ...ev });
  }

  public sendHit(ev: Omit<NetHitEvent, 'type'>) {
    this.publish('events', { type: 'hit', ...ev });
  }

  public sendKill(ev: Omit<NetKillEvent, 'type'>) {
    this.publish('events', { type: 'kill', ...ev });
  }

  public sendSmoke(ev: Omit<NetSmokeEvent, 'type'>) {
    this.publish('events', { type: 'smoke', ...ev });
  }

  public sendSpike(ev: Omit<NetSpikeEvent, 'type'>) {
    this.publish('events', { type: 'spike', ...ev });
  }

  public sendRematch(mode: GameMode) {
    const pkt: NetRematchPacket = { type: 'rematch', mode, ts: Date.now() };
    this.publish('events', pkt);
  }

  public disconnect() {
    if (this.presenceTimer !== null) {
      window.clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }
    this.connected = false;
    if (this.client) {
      this.client.end(true);
      this.client = null;
    }
  }
}

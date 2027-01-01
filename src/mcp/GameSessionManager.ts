/**
 * SCE MCP — Game Session Manager (Solo Headless & Live Couch Multiplayer)
 *
 * Zero PixiJS/DOM dependencies. Uses Node 22's built-in `WebSocket` global
 * to connect to `mp-relay.mjs` for live 2–4 player couch rooms.
 */

import {
  LockstepCoordinator,
  type MultiplayerMode,
  type NetMessage,
  type PingIntent,
  type PlayerSlotId,
  type ReplayCommand,
  type RoomStatePayload,
  computeStateChecksum,
} from '../core/MultiplayerNetcode';
import {
  CAMPAIGN_MISSIONS,
  type CampaignMissionId,
  createCampaignMatch,
  evaluateCampaignOutcome,
  evaluateCampaignProgress,
} from '../game/CampaignMissions';
import { type CommandOutcome, executeGameCommand } from '../game/CommandExecutor';
import {
  type CouchNation,
  type CouchSeatConfig,
  type SeatPlayerId,
  createCouchMatch,
  evaluateCouchMatchOutcome,
  normalizeCouchNation,
} from '../game/CouchMatchSetup';
import type { DifficultyLevel } from '../game/EnemyAI';
import { GameLoop } from '../game/GameLoop';
import { type GameSummaryMeta, buildGameSummary } from './GameStateView';

export const MAX_CONCURRENT_SESSIONS = 16;

interface ChatEntry {
  from: number;
  text: string;
  at: string;
}

interface PingEntry {
  from: number;
  x: number;
  y: number;
  intent?: PingIntent;
  label?: string;
}

export interface ManagedSession {
  gameId: string;
  mode: 'solo' | 'couch_mp';
  loop: GameLoop | null;
  playerId: SeatPlayerId;
  createdAt: string;
  // Multiplayer state
  roomCode?: string;
  room?: RoomStatePayload;
  ws?: WebSocket;
  lockstep?: LockstepCoordinator;
  ticker?: ReturnType<typeof setInterval>;
  lastFlushedTick: number;
  mpConnected: boolean;
  mpStarted: boolean;
  recentChat: ChatEntry[];
  recentPings: PingEntry[];
  lastMpError?: string;
  pendingWaiters: Array<{
    predicate: (msg: NetMessage) => boolean;
    resolve: (msg: NetMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>;
}

export interface SoloMatchOptions {
  nation?: string;
  mapSize?: number;
  opponents?: Array<{ nation?: string; difficulty?: DifficultyLevel; team?: number }>;
  seed?: number;
  campaignMissionId?: CampaignMissionId;
}

export interface CouchRoomCreateOptions {
  nation?: string;
  mode?: MultiplayerMode;
  mapSize?: number;
  theme?: string;
  relayUrl?: string;
  seats?: RoomStatePayload['seats'];
}

export interface CouchRoomJoinOptions {
  roomCode: string;
  nation?: string;
  relayUrl?: string;
}

function buildSeatsFromRoom(room: RoomStatePayload): CouchSeatConfig[] {
  if (room.seats && room.seats.length > 0) {
    return room.seats
      .filter((s) => s.kind !== 'empty')
      .map((s) => ({
        playerId: s.playerId,
        kind: s.kind === 'human' ? 'human' : 'ai',
        nation: normalizeCouchNation(s.nation),
        team: s.team,
        difficulty: s.difficulty ?? 'normal',
      }));
  }
  return room.peers.map((p) => ({
    playerId: p.playerId,
    kind: 'human',
    nation: normalizeCouchNation(p.nation),
    team: p.team ?? (room.mode === 'coop' ? 1 : p.playerId),
  }));
}

function sanitizeDifficulty(raw?: string): DifficultyLevel {
  if (raw === 'easy' || raw === 'hard') return raw;
  return 'normal';
}

function computeLoopChecksum(loop: GameLoop): string {
  return computeStateChecksum({
    ticks: loop.state.ticks,
    resources: loop.economy.resources,
    buildings: loop.economy.buildings.map((b) => ({
      index: b.index,
      x: b.x,
      y: b.y,
      hp: b.hp,
      constructionProgress: b.constructionProgress,
    })),
    units: loop.unitManager.units.map((u) => ({
      id: u.id,
      x: u.x,
      y: u.y,
      hp: u.hp,
      ownerId: u.ownerId,
    })),
  });
}

export class GameSessionManager {
  private sessions = new Map<string, ManagedSession>();
  private defaultGameId: string | null = null;
  private nextId = 1;
  private readonly defaultRelayUrl: string;
  private readonly maxSessions: number;

  constructor(options?: { relayUrl?: string; maxSessions?: number }) {
    this.defaultRelayUrl =
      options?.relayUrl ?? process.env.RELAY_URL ?? `ws://127.0.0.1:${process.env.RELAY_PORT || 8767}`;
    const rawMax = options?.maxSessions ?? Number(process.env.MCP_MAX_SESSIONS || MAX_CONCURRENT_SESSIONS);
    this.maxSessions =
      Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(128, Math.floor(rawMax)) : MAX_CONCURRENT_SESSIONS;
  }

  private configureHeadlessView(loop: GameLoop): void {
    loop.viewCuller.setCenter(Math.floor(loop.map.width / 2), Math.floor(loop.map.height / 2));
    loop.viewCuller.setRadius(Math.ceil(Math.hypot(loop.map.width, loop.map.height)));
  }

  private allocateGameId(prefix: string): string {
    return `${prefix}-${this.nextId++}`;
  }

  private ensureCapacity(): void {
    if (this.sessions.size < this.maxSessions) return;
    const oldestKey = this.sessions.keys().next().value;
    if (oldestKey) this.endMatch(oldestKey);
  }

  getSession(gameId?: string): ManagedSession {
    const id = gameId ?? this.defaultGameId;
    if (!id) {
      throw new Error('No active game session. Call new_match, create_couch_room, or join_couch_room first.');
    }
    const s = this.sessions.get(id);
    if (!s) {
      throw new Error(`Game session "${id}" not found.`);
    }
    this.defaultGameId = s.gameId;
    return s;
  }

  requireLoop(session: ManagedSession): GameLoop {
    if (!session.loop) {
      throw new Error(
        session.mode === 'couch_mp'
          ? `Couch room ${session.roomCode ?? ''} has not started yet. Call start_couch_match (if host) or wait for host to start.`
          : 'Game loop is not initialized.',
      );
    }
    return session.loop;
  }

  getSummaryMeta(session: ManagedSession): GameSummaryMeta {
    return {
      gameId: session.gameId,
      mode: session.mode,
      roomCode: session.roomCode,
      mpConnected: session.mpConnected,
      mpStarted: session.mpStarted,
      recentChat: session.recentChat,
      recentPings: session.recentPings,
    };
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  listMatches(): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (const s of this.sessions.values()) {
      out.push({
        gameId: s.gameId,
        mode: s.mode,
        playerId: s.playerId,
        isDefault: s.gameId === this.defaultGameId,
        createdAt: s.createdAt,
        tick: s.loop?.state.ticks ?? 0,
        roomCode: s.roomCode,
        mpConnected: s.mode === 'couch_mp' ? s.mpConnected : undefined,
        mpStarted: s.mode === 'couch_mp' ? s.mpStarted : undefined,
        outcome: s.loop
          ? s.loop.campaignState
            ? evaluateCampaignOutcome(s.loop, s.playerId)
            : evaluateCouchMatchOutcome(s.loop, s.playerId)
          : 'lobby',
      });
    }
    return out;
  }

  createSoloMatch(opts: SoloMatchOptions = {}): Record<string, unknown> {
    this.ensureCapacity();
    let loop: GameLoop;
    const nation: CouchNation = normalizeCouchNation(opts.nation);

    if (opts.campaignMissionId) {
      if (!(opts.campaignMissionId in CAMPAIGN_MISSIONS)) {
        throw new Error(
          `Unknown campaignMissionId "${opts.campaignMissionId}". Valid: ${Object.keys(CAMPAIGN_MISSIONS).join(', ')}`,
        );
      }
      loop = createCampaignMatch(opts.campaignMissionId);
    } else {
      const size = Number(opts.mapSize);
      const mapSize = Number.isFinite(size) && size >= 48 ? Math.min(208, Math.round(size)) : 72;
      const opponents =
        Array.isArray(opts.opponents) && opts.opponents.length > 0
          ? opts.opponents.slice(0, 3)
          : [{ nation: 'vikings', difficulty: 'normal' as DifficultyLevel, team: 2 }];

      const seats: CouchSeatConfig[] = [
        { playerId: 1, kind: 'human', nation, team: 1 },
      ];
      opponents.forEach((op, idx) => {
        const pid = (idx + 2) as SeatPlayerId;
        if (pid > 4) return;
        seats.push({
          playerId: pid,
          kind: 'ai',
          nation: normalizeCouchNation(op.nation ?? (['vikings', 'incas', 'egyptians'][idx] ?? 'vikings')),
          team: typeof op.team === 'number' ? op.team : 2,
          difficulty: sanitizeDifficulty(op.difficulty),
        });
      });

      loop = createCouchMatch({
        width: mapSize,
        height: mapSize,
        seats,
        localPlayerId: 1,
        seed: typeof opts.seed === 'number' ? opts.seed : undefined,
      });
    }

    this.configureHeadlessView(loop);

    const gameId = this.allocateGameId('solo');
    const session: ManagedSession = {
      gameId,
      mode: 'solo',
      loop,
      playerId: (loop.localPlayerId as SeatPlayerId) || 1,
      createdAt: new Date().toISOString(),
      lastFlushedTick: -1,
      mpConnected: false,
      mpStarted: false,
      recentChat: [],
      recentPings: [],
      pendingWaiters: [],
    };
    this.sessions.set(gameId, session);
    this.defaultGameId = gameId;

    return {
      gameId,
      summary: buildGameSummary(loop, session.playerId, this.getSummaryMeta(session)),
    };
  }

  advanceTicks(
    gameId: string | undefined,
    ticks = 25,
    opts: { stopOnAlert?: boolean; stopOnOutcome?: boolean; stopOnStageAdvance?: boolean } = {},
  ): Record<string, unknown> {
    const session = this.getSession(gameId);
    if (session.mode === 'couch_mp') {
      throw new Error('Cannot manually advance_ticks in live couch_mp mode; the lockstep timer advances automatically.');
    }
    const loop = this.requireLoop(session);
    const count = Math.max(1, Math.min(1000, Math.round(ticks)));
    const stopOnAlert = opts.stopOnAlert ?? true;
    const stopOnOutcome = opts.stopOnOutcome ?? true;
    const stopOnStageAdvance = opts.stopOnStageAdvance ?? Boolean(loop.campaignState);

    const prevAlertIds = new Set(loop.alertInbox.getAlerts().map((a) => a.id));
    const prevStageIndex = loop.campaignState?.stageIndex ?? -1;
    const prevEventCount = loop.campaignState?.triggeredEventIds?.length ?? 0;
    let ticksAdvanced = 0;
    let stoppedEarlyReason: string | null = null;
    let outcome = loop.campaignState
      ? evaluateCampaignOutcome(loop, session.playerId)
      : evaluateCouchMatchOutcome(loop, session.playerId);

    for (let i = 0; i < count; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      ticksAdvanced++;

      outcome = loop.campaignState
        ? evaluateCampaignOutcome(loop, session.playerId)
        : evaluateCouchMatchOutcome(loop, session.playerId);

      if (stopOnOutcome && outcome !== 'playing') {
        stoppedEarlyReason = `outcome:${outcome}`;
        break;
      }

      if (stopOnStageAdvance && loop.campaignState) {
        evaluateCampaignProgress(loop);
        if (loop.campaignState.stageIndex > prevStageIndex) {
          stoppedEarlyReason = 'campaign_stage_advanced';
          break;
        }
        if ((loop.campaignState.triggeredEventIds?.length ?? 0) > prevEventCount) {
          stoppedEarlyReason = 'campaign_story_event';
          break;
        }
      }

      if (stopOnAlert) {
        const hasNew = loop.alertInbox.getAlerts().some((a) => !prevAlertIds.has(a.id));
        if (hasNew) {
          stoppedEarlyReason = 'new_alert';
          break;
        }
      }
    }

    const newAlerts = loop.alertInbox
      .getAlerts()
      .filter((a) => !prevAlertIds.has(a.id))
      .map((a) => ({
        id: a.id,
        tick: a.tick,
        category: a.category,
        title: a.title,
        detail: a.detail,
        x: a.x,
        y: a.y,
      }));

    return {
      gameId: session.gameId,
      ticksAdvanced,
      currentTick: loop.state.ticks,
      gameTimeSec: Math.round(loop.state.gameTime * 10) / 10,
      stoppedEarlyReason,
      newAlerts,
      outcome,
      summary: buildGameSummary(loop, session.playerId, this.getSummaryMeta(session)),
    };
  }

  dispatchAction(
    gameId: string | undefined,
    cmd: Omit<ReplayCommand, 'tick'>,
  ): CommandOutcome {
    const session = this.getSession(gameId);
    const loop = this.requireLoop(session);
    const full: ReplayCommand = { ...cmd, tick: loop.state.ticks };

    if (session.mode === 'couch_mp' && session.lockstep) {
      session.lockstep.queueLocalCommand(full);
      return {
        ok: true,
        resultCode: 'queued_lockstep',
        data: {
          scheduledTick: loop.state.ticks + session.lockstep.inputDelayTicks,
          type: cmd.type,
        },
      };
    }

    return executeGameCommand(loop, session.playerId, full);
  }

  // ── Live Couch Multiplayer Bridge ───────────────────────────────────

  private connectRelayWebSocket(session: ManagedSession, url: string): Promise<WebSocket> {
    if (typeof WebSocket === 'undefined') {
      return Promise.reject(new Error('Global WebSocket is unavailable (requires Node 22+).'));
    }

    return new Promise((resolve, reject) => {
      let opened = false;
      const ws = new WebSocket(url);
      session.ws = ws;

      const openTimeout = setTimeout(() => {
        if (!opened) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error(`Timed out connecting to Couch relay at ${url}`));
        }
      }, 5000);

      ws.addEventListener('open', () => {
        opened = true;
        clearTimeout(openTimeout);
        session.mpConnected = true;
        resolve(ws);
      });

      ws.addEventListener('message', (event) => {
        const raw = typeof event.data === 'string' ? event.data : String(event.data);
        let msg: NetMessage;
        try {
          msg = JSON.parse(raw) as NetMessage;
        } catch {
          return;
        }
        this.handleRelayMessage(session, msg);
      });

      ws.addEventListener('error', () => {
        session.lastMpError = `WebSocket error connecting to ${url}`;
        if (!opened) {
          clearTimeout(openTimeout);
          reject(new Error(session.lastMpError));
        }
      });

      ws.addEventListener('close', () => {
        session.mpConnected = false;
        this.stopMpTicker(session);
        for (const w of session.pendingWaiters.splice(0)) {
          clearTimeout(w.timer);
          w.reject(new Error('Disconnected from Couch relay.'));
        }
      });
    });
  }

  private waitForMessage(
    session: ManagedSession,
    predicate: (msg: NetMessage) => boolean,
    timeoutMs = 5000,
  ): Promise<NetMessage> {
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          const idx = session.pendingWaiters.indexOf(waiter);
          if (idx >= 0) session.pendingWaiters.splice(idx, 1);
          reject(new Error('Timed out waiting for Couch relay response.'));
        }, timeoutMs),
      };
      session.pendingWaiters.push(waiter);
    });
  }

  private sendRelay(session: ManagedSession, msg: NetMessage): void {
    if (!session.ws || session.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Not connected to Couch relay.');
    }
    session.ws.send(JSON.stringify(msg));
  }

  private handleRelayMessage(session: ManagedSession, msg: NetMessage): void {
    if (msg.type === 'room_state') {
      session.room = msg.room;
      session.roomCode = msg.room.roomCode;
      session.playerId = msg.assignedPlayerId;
    } else if (msg.type === 'start_match') {
      session.room = msg.room;
      session.roomCode = msg.room.roomCode;
      session.mpStarted = true;
      this.startMpSimulation(session, msg.room);
    } else if (msg.type === 'turn_commands') {
      session.lockstep?.receiveRemoteTurn(msg.tick, msg.commands, msg.checksum, msg.playerId);
    } else if (msg.type === 'peer_disconnected') {
      session.lockstep?.removeRemotePeer(msg.playerId);
    } else if (msg.type === 'chat') {
      session.recentChat.push({ from: msg.from, text: msg.text, at: new Date().toISOString() });
      if (session.recentChat.length > 30) session.recentChat.shift();
    } else if (msg.type === 'ping_map') {
      session.recentPings.push({
        from: msg.from,
        x: msg.x,
        y: msg.y,
        intent: msg.intent,
        label: msg.label,
      });
      if (session.recentPings.length > 20) session.recentPings.shift();
    } else if (msg.type === 'error') {
      session.lastMpError = msg.message;
    }

    for (let i = session.pendingWaiters.length - 1; i >= 0; i--) {
      const w = session.pendingWaiters[i];
      if (w.predicate(msg)) {
        session.pendingWaiters.splice(i, 1);
        clearTimeout(w.timer);
        if (msg.type === 'error') {
          w.reject(new Error(msg.message));
        } else {
          w.resolve(msg);
        }
      }
    }
  }

  private startMpSimulation(session: ManagedSession, room: RoomStatePayload): void {
    this.stopMpTicker(session);
    const seats = buildSeatsFromRoom(room);
    const loop = createCouchMatch({
      width: room.mapSize || 72,
      height: room.mapSize || 72,
      seats,
      localPlayerId: session.playerId,
      seed: room.seed,
    });
    this.configureHeadlessView(loop);
    const humanIds = Array.from(
      new Set<PlayerSlotId>(room.peers.map((p) => p.playerId)),
    );
    const lockstep = new LockstepCoordinator(session.playerId as PlayerSlotId, 2, humanIds);

    session.loop = loop;
    session.lockstep = lockstep;
    session.lastFlushedTick = -1;

    session.ticker = setInterval(() => {
      if (!session.loop || !session.lockstep || !session.mpConnected) return;
      const curTick = session.loop.state.ticks;
      if (curTick > session.lastFlushedTick) {
        session.lastFlushedTick = curTick;
        const hash = curTick % 20 === 0 ? computeLoopChecksum(session.loop) : undefined;
        const out = session.lockstep.flushLocalTurn(curTick, hash);
        try {
          this.sendRelay(session, out);
        } catch {
          return;
        }
      }
      if (session.lockstep.canAdvanceTick(curTick)) {
        const scheduled = session.lockstep.drainCommandsForTick(curTick);
        for (const cmd of scheduled) {
          executeGameCommand(session.loop, cmd.playerId as SeatPlayerId, cmd);
        }
        session.loop.update(GameLoop.BASE_TICK_INTERVAL);
      }
    }, Math.round(GameLoop.BASE_TICK_INTERVAL * 1000));
  }

  private stopMpTicker(session: ManagedSession): void {
    if (session.ticker) {
      clearInterval(session.ticker);
      session.ticker = undefined;
    }
  }

  async createCouchRoom(opts: CouchRoomCreateOptions = {}): Promise<Record<string, unknown>> {
    this.ensureCapacity();
    const gameId = this.allocateGameId('mp');
    const session: ManagedSession = {
      gameId,
      mode: 'couch_mp',
      loop: null,
      playerId: 1,
      createdAt: new Date().toISOString(),
      lastFlushedTick: -1,
      mpConnected: false,
      mpStarted: false,
      recentChat: [],
      recentPings: [],
      pendingWaiters: [],
    };
    this.sessions.set(gameId, session);
    try {
      await this.connectRelayWebSocket(session, opts.relayUrl ?? this.defaultRelayUrl);
      const wait = this.waitForMessage(session, (m) => m.type === 'room_state' || m.type === 'error');
      this.sendRelay(session, {
        type: 'create_room',
        nation: normalizeCouchNation(opts.nation),
        mode: opts.mode === 'pvp' ? 'pvp' : 'coop',
        mapSize: opts.mapSize ?? 72,
        theme: opts.theme ?? 'spring',
        ...(opts.seats ? { seats: opts.seats } : {}),
      });
      await wait;
      this.defaultGameId = gameId;
      return {
        gameId,
        roomCode: session.roomCode,
        playerId: session.playerId,
        room: session.room,
      };
    } catch (err) {
      this.endMatch(gameId);
      throw err;
    }
  }

  async joinCouchRoom(opts: CouchRoomJoinOptions): Promise<Record<string, unknown>> {
    this.ensureCapacity();
    const code = String(opts.roomCode || '').trim().toUpperCase();
    if (!code) throw new Error('roomCode is required.');
    const gameId = this.allocateGameId('mp');
    const session: ManagedSession = {
      gameId,
      mode: 'couch_mp',
      loop: null,
      playerId: 2,
      createdAt: new Date().toISOString(),
      lastFlushedTick: -1,
      mpConnected: false,
      mpStarted: false,
      recentChat: [],
      recentPings: [],
      pendingWaiters: [],
    };
    this.sessions.set(gameId, session);
    try {
      await this.connectRelayWebSocket(session, opts.relayUrl ?? this.defaultRelayUrl);
      const wait = this.waitForMessage(session, (m) => m.type === 'room_state' || m.type === 'error');
      this.sendRelay(session, {
        type: 'join_room',
        roomCode: code,
        nation: normalizeCouchNation(opts.nation ?? 'vikings'),
      });
      await wait;
      this.defaultGameId = gameId;
      return {
        gameId,
        roomCode: session.roomCode,
        playerId: session.playerId,
        room: session.room,
      };
    } catch (err) {
      this.endMatch(gameId);
      throw err;
    }
  }

  async startCouchMatch(gameId?: string): Promise<Record<string, unknown>> {
    const session = this.getSession(gameId);
    if (session.mode !== 'couch_mp') {
      throw new Error('start_couch_match is only valid for couch_mp rooms.');
    }
    if (session.mpStarted && session.loop) {
      return {
        gameId: session.gameId,
        roomCode: session.roomCode,
        started: true,
        summary: buildGameSummary(session.loop, session.playerId, this.getSummaryMeta(session)),
      };
    }
    if (!session.room) {
      throw new Error('Cannot start couch match before room state is received.');
    }
    const wait = this.waitForMessage(session, (m) => m.type === 'start_match' || m.type === 'error');
    this.sendRelay(session, { type: 'start_match', room: { ...session.room, started: true } });
    await wait;
    return {
      gameId: session.gameId,
      roomCode: session.roomCode,
      started: true,
      summary: session.loop
        ? buildGameSummary(session.loop, session.playerId, this.getSummaryMeta(session))
        : null,
    };
  }

  sendChat(gameId: string | undefined, text: string): Record<string, unknown> {
    const session = this.getSession(gameId);
    if (session.mode !== 'couch_mp') {
      throw new Error('send_chat requires a live couch_mp session.');
    }
    const clean = String(text ?? '').trim().slice(0, 240);
    if (!clean) throw new Error('Chat text cannot be empty.');
    this.sendRelay(session, { type: 'chat', from: session.playerId as PlayerSlotId, text: clean });
    session.recentChat.push({ from: session.playerId, text: clean, at: new Date().toISOString() });
    if (session.recentChat.length > 30) session.recentChat.shift();
    return { ok: true, from: session.playerId, text: clean };
  }

  sendMapPing(
    gameId: string | undefined,
    x: number,
    y: number,
    intent?: PingIntent,
    label?: string,
  ): Record<string, unknown> {
    const session = this.getSession(gameId);
    if (session.mode !== 'couch_mp') {
      throw new Error('send_map_ping requires a live couch_mp session.');
    }
    this.sendRelay(session, {
      type: 'ping_map',
      from: session.playerId as PlayerSlotId,
      x: Math.round(x),
      y: Math.round(y),
      intent,
      label,
    });
    return { ok: true, from: session.playerId, x: Math.round(x), y: Math.round(y), intent, label };
  }

  endMatch(gameId?: string): boolean {
    const id = gameId ?? this.defaultGameId;
    if (!id) return false;
    const session = this.sessions.get(id);
    if (!session) return false;

    this.stopMpTicker(session);
    for (const w of session.pendingWaiters.splice(0)) {
      clearTimeout(w.timer);
      w.reject(new Error('Match ended.'));
    }
    if (session.ws) {
      try {
        session.ws.close();
      } catch {
        // ignore
      }
      session.ws = undefined;
    }
    this.sessions.delete(id);
    if (this.defaultGameId === id) {
      const next = this.sessions.keys().next().value;
      this.defaultGameId = next ?? null;
    }
    return true;
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.endMatch(id);
    }
  }
}

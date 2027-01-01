/**
 * S4WN v3 — Mobile Isometric Settlers IV (Couch Edition) Entry Point
 *
 * Boots the lightweight Preact portrait HUD immediately and starts the
 * PixiJS 8 IsoGameSession on match start (solo or 2–4P couch room).
 */

import { h, render } from 'preact';
import { errorHandler } from './core/ErrorHandler';
import { SaveManager, type SaveData } from './core/SaveManager';
import {
  clearActiveSession,
  loadActiveSession,
  markActiveSession,
  shouldAutoResumeOnBoot,
} from './core/SessionRecovery';
import {
  saveBuildingNamesModePreference,
  saveShowProductionBarsPreference,
} from './app/UiPreferences';
import {
  MultiplayerClient,
  PlayerSlotId,
  RoomSeatInfo,
  RoomStatePayload,
  resolveDefaultRelayUrl,
} from './core/MultiplayerNetcode';
import {
  COUCH_NATIONS,
  CouchMatchConfig,
  CouchNation,
  CouchSeatConfig,
  SeatPlayerId,
  normalizeCouchNation,
} from './game/CouchMatchSetup';
import {
  CAMPAIGN_MISSIONS,
  CampaignMissionId,
  loadCompletedCampaignIds,
} from './game/CampaignMissions';
import {
  clearReconnectSession,
  loadReconnectSession,
  saveReconnectSession,
} from './game/CouchCoopActions';
import { cycleGameSpeed } from './game/GameSpeedControl';
import { DEFAULT_MAP_SIZE, GameStore, MapSizeOption } from './app/GameStore';
import {
  normalizePlayerColorId,
  pickDistinctPlayerColors,
  type PlayerColorId,
} from './app/AssetManifest';
import { ActiveMpContext, IsoGameSession, type SaveLoadSource } from './app/IsoGameSession';
import { MobileDeviceControls } from './app/MobileDeviceControls';
import { i18n } from './i18n/store';
import { tMultiplayerError } from './i18n/gameNames';
import { App, AppErrorBoundary } from './ui/App';
import { isWorkbenchRoute } from './workbench/workbenchRoute';
import './ui/styles.css';

errorHandler.init();

const uiRoot = document.getElementById('ui-root');
const store = new GameStore(SaveManager.hasAnySave());
store.update({ reconnectOffer: loadReconnectSession() });

let session: IsoGameSession | null = null;
let mpClient: MultiplayerClient | null = null;
let bootNonce = 0;

const mobileControls = new MobileDeviceControls({
  onStateChange: (snap) => store.update(snap),
  onFullscreenChange: () => session?.handleViewportResize(),
  onVisibilityChange: (hidden) => session?.handleVisibilityChange(hidden, Date.now()),
  onBackgroundTick: () => {
    session?.stepBackgroundSimulation(Date.now());
  },
  onResume: () => {
    session?.handleVisibilityChange(false, Date.now());
  },
});

store.update(mobileControls.getSnapshot());
(window as unknown as { s4wnMobileControls?: MobileDeviceControls }).s4wnMobileControls =
  mobileControls;
window.addEventListener(
  'pointerdown',
  () => {
    mobileControls.ensureWakeLockOnInteraction();
  },
  { passive: true },
);

function disposeSession(): void {
  if (session) {
    session.dispose();
    session = null;
  }
}

function resetRenderCanvas(): HTMLCanvasElement {
  const existing = document.getElementById('renderCanvas');
  const fresh = document.createElement('canvas');
  fresh.id = 'renderCanvas';
  if (existing && existing.parentNode) {
    existing.parentNode.replaceChild(fresh, existing);
  } else {
    const container = document.getElementById('game-container') ?? document.body;
    container.insertBefore(fresh, container.firstChild);
  }
  return fresh;
}

async function bootSession(
  config: CouchMatchConfig,
  loadSource: SaveLoadSource = 'none',
  mpCtx?: ActiveMpContext,
  campaignMissionId?: CampaignMissionId,
): Promise<void> {
  const myNonce = ++bootNonce;
  disposeSession();
  const canvas = resetRenderCanvas();
  mobileControls.setMatchActive(true);

  let next: IsoGameSession | null = null;
  try {
    next = new IsoGameSession(canvas, store, config, loadSource, mpCtx, campaignMissionId);
    if (myNonce !== bootNonce) {
      next.dispose();
      return;
    }
    session = next;
    const win = window as unknown as {
      sceSession?: IsoGameSession;
      s4wnSession?: IsoGameSession;
    };
    win.sceSession = next;
    win.s4wnSession = next;
    const loadedW = next.loop.map.width;
    const mapSize: MapSizeOption = loadedW <= 140 ? 128 : loadedW >= 184 ? 208 : 160;
    store.update({
      screen: 'playing',
      activeTab: campaignMissionId ? 'campaign' : 'none',
      pauseMenuOpen: false,
      outcome: 'playing',
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      localPlayerId: (next.loop.localPlayerId as SeatPlayerId) ?? config.localPlayerId ?? 1,
      seatColors: { ...next.loop.seatColors },
      mapSize,
      campaign: null,
      campaignUnreadCount: 0,
    });
    await next.start();
    if (myNonce !== bootNonce) {
      next.dispose();
      return;
    }
    if (mpCtx) {
      const me = mpCtx.room.peers.find((p) => p.playerId === mpCtx.playerId);
      markActiveSession({
        mode: 'couch_mp',
        roomCode: mpCtx.room.roomCode,
        playerId: mpCtx.playerId,
        nation: ((me?.nation as CouchNation) || store.state.nation) ?? 'romans',
      });
    } else if (loadSource === 'autosave') {
      store.showToast(i18n.t('m.toast.sessionRestored'), 2600);
    }
  } catch (err) {
    console.error('SCE: failed to boot session', err);
    if (next) {
      next.dispose();
    }
    if (session === next) {
      session = null;
    }
    if (myNonce === bootNonce) {
      clearActiveSession();
      if (loadSource === 'autosave') {
        SaveManager.deleteAutosave();
      }
      mobileControls.setMatchActive(false);
      store.update({
        screen: 'menu',
        pauseMenuOpen: false,
        outcome: 'playing',
        activeTab: 'none',
        selectedBuilding: null,
        selectedUnits: null,
        hasSave: SaveManager.hasAnySave(),
        campaign: null,
        campaignUnreadCount: 0,
      });
      store.showToast(i18n.t('m.toast.loadFailed'), 3400);
    }
  }
}

function bootCampaignSession(missionId: CampaignMissionId): Promise<void> {
  const mission = CAMPAIGN_MISSIONS[missionId];
  const seats: CouchSeatConfig[] = mission.hasEnemy
    ? [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
      ]
    : [{ playerId: 1, kind: 'human', nation: 'romans', team: 1 }];
  return bootSession(
    { width: mission.mapSize, height: mission.mapSize, seats, localPlayerId: 1 },
    'none',
    undefined,
    missionId,
  );
}

function buildSeatsFromRoom(room: RoomStatePayload): CouchSeatConfig[] {
  if (room.seats && room.seats.length > 0) {
    return room.seats
      .filter((s) => s.kind !== 'empty')
      .map((s) => ({
        playerId: s.playerId,
        kind: s.kind === 'human' ? 'human' : 'ai',
        nation: s.nation,
        team: s.team,
        colorId:
          s.colorId !== undefined
            ? normalizePlayerColorId(s.colorId, normalizePlayerColorId(s.playerId, 1))
            : undefined,
        difficulty: s.difficulty ?? 'normal',
      }));
  }
  return room.peers.map((p) => ({
    playerId: p.playerId,
    kind: 'human',
    nation: (p.nation as CouchNation) || 'romans',
    team: p.team ?? (room.mode === 'coop' ? 1 : p.playerId),
    colorId:
      p.colorId !== undefined
        ? normalizePlayerColorId(p.colorId, normalizePlayerColorId(p.playerId, 1))
        : undefined,
  }));
}

function roomSeatColors(room: RoomStatePayload): Record<number, PlayerColorId> {
  const next: Record<number, PlayerColorId> = { 1: 1, 2: 2, 3: 3, 4: 4 };
  if (room.seats && room.seats.length > 0) {
    for (const s of room.seats) {
      next[s.playerId] = normalizePlayerColorId(s.colorId, normalizePlayerColorId(s.playerId, 1));
    }
  } else {
    for (const p of room.peers) {
      next[p.playerId] = normalizePlayerColorId(p.colorId, normalizePlayerColorId(p.playerId, 1));
    }
  }
  return next;
}

function ensureMpClient(): MultiplayerClient {
  if (mpClient) return mpClient;
  mpClient = new MultiplayerClient({
    onRoomState: (room, playerId) => {
      store.update({
        mpConnected: true,
        mpRoom: room,
        localPlayerId: playerId,
        seatColors: roomSeatColors(room),
        mpError: null,
        reconnectOffer: null,
      });
      const me = room.peers.find((p) => p.playerId === playerId);
      saveReconnectSession({
        roomCode: room.roomCode,
        playerId,
        nation: ((me?.nation as CouchNation) || store.state.nation) ?? 'romans',
      });
    },
    onMatchStart: (room, playerId) => {
      store.update({
        mpConnected: true,
        mpRoom: room,
        localPlayerId: playerId,
        matchStandings: null,
        latestPing: null,
        mpError: null,
      });
      const seats = buildSeatsFromRoom(room);
      void bootSession(
        {
          width: room.mapSize || DEFAULT_MAP_SIZE,
          height: room.mapSize || DEFAULT_MAP_SIZE,
          seats,
          localPlayerId: playerId,
          seed: room.seed,
        },
        'none',
        { client: mpClient!, room, playerId },
      );
    },
    onRemoteTurn: (tick, playerId, commands, checksum) => {
      session?.receiveRemoteTurn(tick, playerId, commands, checksum);
    },
    onMapPing: (from, x, y, intent, label) => {
      session?.receiveMapPing(from, x, y, label, intent);
    },
    onPeerDisconnected: (playerId) => {
      session?.handlePeerDisconnected(playerId);
    },
    onReturnToLobby: (room) => {
      bootNonce++;
      clearActiveSession();
      disposeSession();
      mobileControls.setMatchActive(false);
      store.update({
        screen: 'menu',
        mpRoom: room,
        pauseMenuOpen: false,
        outcome: 'playing',
        activeTab: 'none',
        selectedBuilding: null,
        selectedUnits: null,
        selectedVein: null,
        selectedMountain: null,
        selectedBorderStone: null,
        matchStandings: null,
        latestPing: null,
      });
      store.showToast(i18n.t('m.couch.backInLobby'));
    },
    onSyncRequest: (from) => {
      if (session && mpClient) {
        session.handlePeerReconnected(from);
        mpClient.sendSyncSnapshot(from, session.exportSnapshotJson());
      }
    },
    onSyncSnapshot: (snapshotJson) => {
      session?.applySnapshotJson(snapshotJson);
    },
    onChat: (from, text) => {
      const reading = store.state.activeTab === 'map';
      store.update({
        mpChatLog: [...store.state.mpChatLog.slice(-15), { from, text }],
        mpUnreadChat: reading ? 0 : store.state.mpUnreadChat + 1,
      });
      store.showToast(i18n.t('m.toast.playerChat', { player: from, text }));
    },
    onError: (msg) => {
      const translated = tMultiplayerError(msg);
      store.update({ mpError: translated });
      store.showToast(translated, 3200);
    },
    onClose: () => {
      store.update({ mpConnected: false });
    },
  });
  return mpClient;
}

function buildMatchConfigFromSave(saved: SaveData): CouchMatchConfig {
  const rawMap = saved.map as { width?: number; height?: number } | undefined;
  const width = typeof rawMap?.width === 'number' && rawMap.width >= 16 ? rawMap.width : 72;
  const height = typeof rawMap?.height === 'number' && rawMap.height >= 16 ? rawMap.height : width;
  const savedNation: CouchNation = normalizeCouchNation(saved.nation);
  const localPlayerId: SeatPlayerId =
    saved.localPlayerId === 2 || saved.localPlayerId === 3 || saved.localPlayerId === 4
      ? saved.localPlayerId
      : 1;
  const savedColorFor = (pid: SeatPlayerId): PlayerColorId =>
    normalizePlayerColorId(saved.seatColors?.[pid], pid);
  const seats: CouchSeatConfig[] = [
    { playerId: 1, kind: 'human', nation: savedNation, team: 1, colorId: savedColorFor(1) },
  ];
  if (saved.seatNations && typeof saved.seatNations === 'object') {
    for (const [idStr, nat] of Object.entries(saved.seatNations)) {
      const pid = Number(idStr) as SeatPlayerId;
      if (pid === 1 || (pid !== 2 && pid !== 3 && pid !== 4)) continue;
      seats.push({
        playerId: pid,
        kind: pid === localPlayerId ? 'human' : 'ai',
        nation: normalizeCouchNation(nat),
        team: pid,
        colorId: savedColorFor(pid),
        difficulty: 'normal',
      });
    }
  }
  if (seats.length === 1) {
    seats.push({
      playerId: 2,
      kind: 'ai',
      nation: savedNation === 'vikings' ? 'romans' : 'vikings',
      team: 2,
      colorId: savedColorFor(2),
      difficulty: 'normal',
    });
  }
  return { width, height, seats, localPlayerId };
}

store.commands = {
  startSoloMatch: (nation, mapSize, aiCount, difficulty, colorId) => {
    const aiNations: CouchNation[] = COUCH_NATIONS.filter((n) => n !== nation);
    aiNations.push(nation);
    const playerColor = normalizePlayerColorId(colorId, 1);
    const aiTotal = Math.min(3, Math.max(1, aiCount));
    const aiColors = pickDistinctPlayerColors([playerColor], aiTotal);
    const seats: CouchSeatConfig[] = [
      { playerId: 1, kind: 'human', nation, team: 1, colorId: playerColor },
    ];
    for (let i = 0; i < aiTotal; i++) {
      seats.push({
        playerId: (i + 2) as SeatPlayerId,
        kind: 'ai',
        nation: aiNations[i % aiNations.length],
        team: i + 2,
        colorId: aiColors[i],
        difficulty,
      });
    }
    void bootSession({ width: mapSize, height: mapSize, seats, localPlayerId: 1 });
  },

  startCampaignMission: (missionId) => {
    void bootCampaignSession(missionId);
  },

  startCouchMatch: (seats, mapSize, localPlayerId, seed) => {
    void bootSession({ width: mapSize, height: mapSize, seats, localPlayerId, seed });
  },

  continueSavedGame: () => {
    const saved = SaveManager.loadLatest();
    if (!saved) {
      store.update({ hasSave: SaveManager.hasAnySave() });
      store.showToast(i18n.t('m.toast.loadFailed'), 3400);
      return;
    }
    void bootSession(buildMatchConfigFromSave(saved), 'latest');
  },

  returnToMenu: () => {
    bootNonce++;
    clearActiveSession();
    disposeSession();
    mobileControls.setMatchActive(false);
    store.update({
      screen: 'menu',
      pauseMenuOpen: false,
      outcome: 'playing',
      activeTab: 'none',
      selectedBuilding: null,
      selectedUnits: null,
      matchStandings: null,
      latestPing: null,
      hasSave: SaveManager.hasAnySave(),
      campaign: null,
      campaignUnreadCount: 0,
      completedCampaigns: loadCompletedCampaignIds(),
    });
  },

  setZoom: (z) => session?.setZoom(z),
  focusCastle: () => session?.focusCastle(),
  focusTower: () => session?.focusTower(),
  focusBuilding: (buildingIndex) => session?.focusBuilding(buildingIndex),
  focusTile: (x, y) => session?.focusTile(x, y),
  focusCampaignObjective: (target) => session?.focusCampaignObjective(target),
  reinforceFrontTower: (towerIndex) => session?.reinforceFrontTower(towerIndex),
  togglePause: () => {
    if (!session) return;
    session.loop.togglePause();
    session.recordUiAction('toggle_pause', { isPaused: session.loop.state.isPaused });
    session.syncStore();
    session.saveAutosaveSnapshot();
  },
  cycleGameSpeed: () => {
    if (!session) return;
    const next = cycleGameSpeed(session.loop.state.gameSpeed);
    session.loop.state.isPaused = false;
    session.loop.setGameSpeed(next);
    session.recordUiAction('cycle_game_speed', { gameSpeed: next });
    session.syncStore();
    session.saveAutosaveSnapshot();
  },

  toggleFullscreen: async () => {
    const res = await mobileControls.toggleFullscreen();
    if (!res.supported) {
      store.showToast(i18n.t('m.toast.fullscreenUnsupported'));
    }
  },
  toggleWakeLock: async () => {
    const res = await mobileControls.toggleWakeLock();
    if (!res.supported) {
      store.showToast(i18n.t('m.toast.wakeLockUnsupported'));
    } else {
      store.showToast(i18n.t(res.enabled ? 'm.toast.wakeLockOn' : 'm.toast.wakeLockOff'));
    }
  },
  toggleShowProductionBars: () => {
    const next = !store.state.showProductionBars;
    saveShowProductionBarsPreference(next);
    store.update({ showProductionBars: next });
    session?.recordUiAction('toggle_production_bars', { enabled: next });
  },
  setBuildingNamesMode: (mode) => {
    saveBuildingNamesModePreference(mode);
    store.update({ buildingNamesMode: mode });
    session?.recordUiAction('set_building_names_mode', { mode });
  },

  startPlaceBuilding: (kind) => session?.startPlaceBuilding(kind),
  startPlaceDecoration: (tier) => session?.startPlaceDecoration(tier),
  confirmPlacement: () => session?.confirmPlacement(),
  cancelModes: () => session?.cancelModes(),

  toggleSelectedBuildingPause: () => session?.toggleSelectedBuildingPause(),
  toggleSelectedStorageResource: (resource) => session?.toggleSelectedStorageResource(resource),
  setSelectedStorageAllAllowed: (allowed) => session?.setSelectedStorageAllAllowed(allowed),
  startSetWorkArea: () => session?.startSetWorkArea(),
  recruitFromSelected: (role) => session?.recruitUnit(role),
  garrisonSelectedTower: () => session?.garrisonSelectedTower(),
  ungarrisonSelectedTower: () => session?.ungarrisonSelectedTower(),
  setTowerGarrisonTarget: (sw, bw) => session?.setTowerGarrisonTarget(sw, bw),
  setTowerGarrisonTargetFor: (bIdx, sw, bw) => session?.setTowerGarrisonTargetFor(bIdx, sw, bw),
  sendTowerSoldierToCastle: (unitId) => session?.sendTowerSoldierToCastle(unitId),
  callCastleSoldierToTower: (unitId) => session?.callCastleSoldierToTower(unitId),
  promoteCastleSoldier: (kind, fromRank) => session?.promoteCastleSoldier(kind, fromRank),
  setMilitaryDoctrine: (patch) => session?.setMilitaryDoctrine(patch),
  applyAllTowersFill: (preset) => session?.applyAllTowersFill(preset),
  recallWoundedToCastle: (bIdx) => session?.recallWoundedToCastle(bIdx),
  demolishSelectedBuilding: () => session?.demolishSelectedBuilding(),
  attackSelectedBuilding: (count) => session?.attackSelectedBuilding(count),
  clearSelection: () => session?.clearSelection(),

  selectUnitGroup: (group) => session?.selectUnitGroup(group),
  issueUnitStanceOrStop: (action) => session?.issueUnitAction(action),
  recruitQuickUnit: (role) => session?.recruitUnit(role, -1),
  sendGeologistToSelectedMountain: () => session?.sendGeologistToSelectedMountain(),
  sendScoutToSelectedBorderStone: () => session?.sendScoutToSelectedBorderStone(),
  sendGeologistToTile: (x, y) => session?.sendGeologistToTile(x, y),
  recallHQSpecialist: (kind) => session?.recallHQSpecialist(kind),

  setDistributionPriority: (resource, building, weight) => {
    session?.loop.distribution.setPriority(resource, building, weight);
    session?.recordUiAction('set_distribution_priority', { resource, building, weight });
    session?.syncStore();
  },
  setDistributionTarget: (resource, target) => {
    session?.loop.distribution.setTargetQuantity(resource, target);
    session?.recordUiAction('set_distribution_target', { resource, target });
    session?.syncStore();
  },
  resetDistributionPriorities: () => {
    session?.loop.distribution.resetPriorities();
    session?.recordUiAction('reset_distribution_priorities', {});
    session?.syncStore();
  },
  resetDistributionTargets: () => {
    session?.loop.distribution.resetTargetQuantities();
    session?.recordUiAction('reset_distribution_targets', {});
    session?.syncStore();
  },
  getDistributionSnapshot: () => {
    if (!session) return [];
    return session.loop.distribution.getRules().map((r) => ({
      resource: r.resource,
      building: r.building,
      weight: r.priority,
    }));
  },
  giftResourceToAlly: (toPlayerId, resource, amount) => {
    session?.giftResourceToAlly(toPlayerId, resource, amount);
  },

  togglePingMode: () => {
    store.update({ pingMode: !store.state.pingMode, activeTab: 'none' });
  },
  setPingIntent: (intent) => {
    store.update({ pingIntent: intent, pingMode: true, activeTab: 'none' });
  },
  sendCouchChat: (text) => {
    const clean = text.trim().slice(0, 80);
    if (!clean) return;
    mpClient?.sendChat(clean);
    const localId = store.state.localPlayerId as PlayerSlotId;
    store.update({ mpChatLog: [...store.state.mpChatLog.slice(-15), { from: localId, text: clean }] });
    store.showToast(i18n.t('m.toast.youChat', { text: clean }));
  },
  clearUnreadChat: () => {
    if (store.state.mpUnreadChat !== 0) store.update({ mpUnreadChat: 0 });
  },
  hostCouchRoom: async (nation, mode, mapSize, seats, colorId) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.createRoom(nation, mode, mapSize, 'spring', seats, colorId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  joinCouchRoom: async (roomCode, nation, colorId) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(roomCode, nation, undefined, colorId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  reconnectCouchRoom: async (info) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(info.roomCode, info.nation, info.playerId);
    } catch (err) {
      clearActiveSession();
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  dismissReconnectOffer: () => {
    clearReconnectSession();
    store.update({ reconnectOffer: null });
  },
  updateCouchSeats: (seats: RoomSeatInfo[]) => {
    mpClient?.updateSeats(seats);
  },
  updateMyCouchSeat: (patch) => {
    mpClient?.updateMySeat(patch);
  },
  launchCouchRoomMatch: () => {
    mpClient?.startMatch();
  },
  requestCouchRematch: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast(i18n.t('m.couch.waitingRematchHost'));
      return;
    }
    mpClient.requestRematch();
  },
  returnToCouchLobby: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast(i18n.t('m.couch.onlyHostLobby'));
      return;
    }
    mpClient.returnToLobby();
  },
  leaveCouchRoom: () => {
    clearActiveSession();
    mpClient?.disconnect();
    mpClient = null;
    clearReconnectSession();
    store.update({
      mpConnected: false,
      mpRoom: null,
      localPlayerId: 1 as PlayerSlotId,
      mpChatLog: [],
      mpUnreadChat: 0,
      mpError: null,
      reconnectOffer: null,
    });
  },

  saveGame: (slot = 0) => session?.saveGame(slot),
  setAudioVolumes: (sfx, ambience, music, muted) => {
    store.update({ sfxVolume: sfx, ambienceVolume: ambience, musicVolume: music, muted });
    if (session) {
      session.sound.setMuted(muted);
      session.sound.setSfxVolume(muted ? 0 : sfx);
      session.sound.setAmbienceVolume(muted ? 0 : ambience);
      session.sound.setMusicVolume(muted ? 0 : music);
    }
  },
  nextMusicTrack: () => {
    if (!session) return;
    session.sound.nextMusicTrack();
    store.update({ musicTrackLabel: session.sound.getCurrentTrackLabel() });
  },
  downloadDebugDump: () => {
    session?.downloadDebugDump();
  },
  reportGitHubIssue: () => {
    session?.openGitHubBugReport();
  },
  getDebugDumpBundle: () => {
    const b = session?.getDebugDumpBundle();
    return b
      ? {
          filename: b.filename,
          issueUrl: b.issueUrl,
          actionCount: b.dump.actionLog.totalRecorded,
          json: b.json,
        }
      : null;
  },
  getMinimapData: () => session?.getMinimapData() ?? null,
};

if (uiRoot) {
  const isWorkbench = isWorkbenchRoute(window.location);
  if (isWorkbench) {
    const rc = document.getElementById('renderCanvas');
    if (rc) rc.style.display = 'none';
    void import('./workbench/AssetWorkbench').then(({ AssetWorkbench }) => {
      render(h(AssetWorkbench, null), uiRoot);
    });
  } else {
    render(h(AppErrorBoundary, { store, children: h(App, { store }) }), uiRoot);
    const plan = shouldAutoResumeOnBoot(
      window.location.search,
      false,
      loadActiveSession(),
      SaveManager.hasAutosave(),
      loadReconnectSession(),
    );
    if (plan.kind === 'autosave') {
      const saved = SaveManager.loadAutosave();
      if (saved) {
        void bootSession(buildMatchConfigFromSave(saved), 'autosave');
      } else {
        clearActiveSession();
      }
    } else if (plan.kind === 'couch_mp') {
      void store.commands.reconnectCouchRoom(plan.info);
    }
  }
}

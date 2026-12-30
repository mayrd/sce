import { GameStore, GameStoreState } from '../app/GameStore';
import { getPlayerColor } from '../app/AssetManifest';
import { BuildingType } from '../economy/types';
import { PING_INTENT_META } from '../game/CouchCoopActions';
import type { PingIntent } from '../core/MultiplayerNetcode';
import { UnitKind } from '../game/types';
import { Minimap } from './Minimap';
import { EconomyDrawerPanel } from './EconomyDrawerPanel';
import { ArmyDrawerPanel } from './ArmyDrawerPanel';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tGameAlert, tUnitName } from '../i18n/gameNames';
import type { TranslationKey } from '../i18n/translations';

const QUICK_CHAT_KEYS: TranslationKey[] = [
  'm.drawer.chatNeedPlanks',
  'm.drawer.chatAttacking',
  'm.drawer.chatDefendHere',
  'm.drawer.chatOnMyWay',
];

const PING_INTENTS: Array<{ id: PingIntent; shortKey: TranslationKey }> = [
  { id: 'look', shortKey: 'm.ping.lookShort' },
  { id: 'attack', shortKey: 'm.ping.attackShort' },
  { id: 'defend', shortKey: 'm.ping.defendShort' },
  { id: 'goods', shortKey: 'm.ping.goodsShort' },
];

export function SettlersDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const { army } = state;
  const statusLabel = (s: 'ready' | 'active' | 'returning' | 'missing') => {
    switch (s) {
      case 'ready':
        return t('m.hq.status.ready');
      case 'active':
        return t('m.hq.status.active');
      case 'returning':
        return t('m.hq.status.returning');
      case 'missing':
        return t('m.hq.status.missing');
    }
  };
  return (
    <section class="m-drawer" data-testid="settlers-drawer">
      <div class="m-drawer-row">
        <div>
          <strong>{t('m.drawer.settlersTitle')}</strong>
          <div class="m-muted">
            {t('m.drawer.freeCarriers')}: <b>{army.freeSettlers}</b> · {t('m.drawer.housingCap')}:{' '}
            <b data-testid="settlers-housing-summary">
              {army.housingUsed}/{army.housingCap}
            </b>
          </div>
        </div>
        <button type="button" class="m-action-btn" onClick={() => store.commands.focusCastle()}>
          🏰 {tBuildingName(BuildingType.Castle, locale)}
        </button>
      </div>
      <div class="m-prod-card" data-testid="hq-specialists-card">
        <div class="m-prod-lbl" style={{ marginBottom: '6px' }}>
          {t('m.hq.specialistsTitle')}
        </div>
        <div class="m-unit-row" data-testid="hq-geologist-row">
          <div>
            <b>⛏️ {tUnitName(UnitKind.Geologist, locale)}</b>
            <div class="m-muted">{t('m.hq.geologistHint')}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span class="m-status-pill" data-testid="hq-geologist-status">
              {statusLabel(army.geologistStatus)}
            </span>
            {army.geologistStatus === 'active' && (
              <button
                type="button"
                class="m-chip-btn"
                data-testid="btn-drawer-recall-geologist"
                onClick={() => store.commands.recallHQSpecialist('geologist')}
              >
                {t('m.hq.recall')}
              </button>
            )}
          </div>
        </div>
        <div class="m-unit-row" data-testid="hq-scout-row" style={{ marginTop: '6px' }}>
          <div>
            <b>🧭 {tUnitName(UnitKind.Scout, locale)}</b>
            <div class="m-muted">{t('m.hq.scoutHint')}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span class="m-status-pill" data-testid="hq-scout-status">
              {statusLabel(army.scoutStatus)}
            </span>
            {army.scoutStatus === 'active' && (
              <button
                type="button"
                class="m-chip-btn"
                data-testid="btn-drawer-recall-scout"
                onClick={() => store.commands.recallHQSpecialist('scout')}
              >
                {t('m.hq.recall')}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function EconomyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  return <EconomyDrawerPanel state={state} store={store} />;
}

export function ArmyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  return <ArmyDrawerPanel state={state} store={store} />;
}

export function MapDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  return (
    <section class="m-drawer m-map-drawer" data-testid="map-drawer">
      <div class="m-map-layout">
        <Minimap store={store} />
        <div class="m-map-side">
          <div class="m-ping-grid">
            {PING_INTENTS.map(({ id, shortKey }) => {
              const meta = PING_INTENT_META[id];
              const active = state.pingMode && state.pingIntent === id;
              return (
                <button
                  type="button"
                  key={id}
                  class={`m-ping-btn intent-${id} ${active ? 'active' : ''}`}
                  data-testid={`ping-intent-${id}`}
                  onClick={() => store.commands.setPingIntent(id)}
                >
                  <span>{meta.icon}</span>
                  <span>{t(shortKey)}</span>
                </button>
              );
            })}
          </div>

          {state.mpConnected && (
            <>
              <div class="m-quick-chat">
                {QUICK_CHAT_KEYS.map((key) => {
                  const msg = t(key);
                  return (
                    <button
                      type="button"
                      key={key}
                      class="m-chip-btn"
                      onClick={() => store.commands.sendCouchChat(msg)}
                    >
                      {msg}
                    </button>
                  );
                })}
              </div>
              <div class="m-chat-log" data-testid="couch-chat-log">
                {state.mpChatLog.length === 0 ? (
                  <small class="m-muted">{t('m.couch.chatLogEmpty')}</small>
                ) : (
                  state.mpChatLog.slice(-4).map((m, i) => (
                    <div class="m-chat-line" key={`${m.from}-${i}`}>
                      <span class="m-dot" style={{ background: getPlayerColor(m.from, state.seatColors).hex }} />
                      <b>P{m.from}:</b> <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          <div class="m-alert-list">
            {state.alerts.length === 0 ? (
              <div class="m-muted">{t('m.drawer.allQuiet')}</div>
            ) : (
              state.alerts.slice(0, 6).map((a) => {
                const loc = tGameAlert(a, locale);
                const isTowerAlert = a.code === 'tower_captured' || a.code === 'tower_lost';
                const towerClass =
                  a.code === 'tower_captured'
                    ? 'is-tower-captured'
                    : a.code === 'tower_lost'
                      ? 'is-tower-lost'
                      : '';
                return (
                  <button
                    type="button"
                    key={a.id}
                    class={`m-alert-item ${towerClass}`}
                    data-testid="alert-item"
                    title={loc.detail}
                    onClick={() => {
                      store.commands.focusTile(a.x, a.y);
                      store.update({ activeTab: 'none' });
                    }}
                  >
                    <b>{loc.title}</b>
                    {isTowerAlert && <small class="m-alert-item-detail">{loc.detail}</small>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

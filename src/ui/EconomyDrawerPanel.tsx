import { useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { ResourceType } from '../economy/types';
import { getPlayerColor } from '../app/AssetManifest';
import {
  EconomyDistribution,
  getGoodsDistributionGroups,
  getTargetResourcesForNation,
} from '../game/EconomyDistribution';
import { GIFT_BUNDLES } from '../game/CouchCoopActions';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tResourceName } from '../i18n/gameNames';
import { ResourceIcon } from './ResourceIcon';

const DEFAULT_DISTRIBUTION = new EconomyDistribution();
const PRIORITY_LEVELS = [1, 2, 3, 4, 5] as const;
const TARGET_STEP = 5;

type EconomySubTab = 'priorities' | 'targets';

export function EconomyDrawerPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [subTab, setSubTab] = useState<EconomySubTab>('priorities');
  const [targetAlly, setTargetAlly] = useState<number>(state.allyIds[0] ?? 0);
  const effectiveAlly = state.allyIds.includes(targetAlly) ? targetAlly : (state.allyIds[0] ?? 0);

  const groups = getGoodsDistributionGroups(state.nation);
  const targetResources = getTargetResourcesForNation(state.nation);
  const activeRules =
    state.distributionRules.length > 0
      ? state.distributionRules
      : store.commands.getDistributionSnapshot();

  const getWeight = (r: ResourceType, b: number, fallback: number): number => {
    const match = activeRules.find((x) => x.resource === r && x.building === b);
    const raw = match ? match.weight : fallback;
    return Math.max(1, Math.min(5, Math.round(raw)));
  };

  const getTarget = (r: ResourceType): number => {
    const match = state.distributionTargets.find((x) => x.resource === r);
    return match ? match.target : 0;
  };

  return (
    <section class="m-drawer m-economy-drawer" data-testid="economy-drawer">
      {state.allyIds.length > 0 && effectiveAlly > 0 && (
        <div class="m-gift-section" data-testid="ally-gift-section">
          <div class="m-gift-head">
            <span>{t('m.couch.giftTitle')}</span>
            <div class="m-gift-allies">
              {state.allyIds.map((aid) => (
                <button
                  type="button"
                  key={aid}
                  class={`m-chip-btn ${effectiveAlly === aid ? 'active' : ''}`}
                  data-testid={`gift-ally-${aid}`}
                  onClick={() => setTargetAlly(aid)}
                >
                  <span
                    class="m-dot"
                    style={{ background: getPlayerColor(aid, state.seatColors).hex }}
                  />
                  {t('m.couch.giftTo', { player: aid })}
                </button>
              ))}
            </div>
          </div>
          <div class="m-gift-grid">
            {GIFT_BUNDLES.map((b) => {
              const stock = state.resources[b.resource] ?? 0;
              return (
                <button
                  type="button"
                  key={b.resource}
                  class="m-gift-btn"
                  disabled={stock < b.amount}
                  data-testid={`btn-gift-${b.resource}`}
                  onClick={() => store.commands.giftResourceToAlly(effectiveAlly, b.resource, b.amount)}
                >
                  <ResourceIcon resource={b.resource} size={15} />
                  <span>{b.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div class="m-drawer-row" style={{ marginBottom: '6px' }}>
        <div class="m-drawer-title">{t('m.drawer.goodsPriority')}</div>
      </div>

      <div class="m-subtabs" style={{ marginBottom: '6px' }}>
        <button
          type="button"
          class={`m-pill-tab ${subTab === 'priorities' ? 'active' : ''}`}
          data-testid="btn-economy-tab-priorities"
          onClick={() => setSubTab('priorities')}
        >
          🚚 {t('m.economy.tabPriorities')}
        </button>
        <button
          type="button"
          class={`m-pill-tab ${subTab === 'targets' ? 'active' : ''}`}
          data-testid="btn-economy-tab-targets"
          onClick={() => setSubTab('targets')}
        >
          📦 {t('m.economy.tabTargets')}
        </button>
      </div>

      {subTab === 'priorities' ? (
        <>
          <div class="m-dist-toolbar">
            <span class="m-muted">
              1 = {t('m.drawer.prioLow')} · 5 = {t('m.drawer.prioHigh')} · ★ {t('m.economy.favoriteFood')}
            </span>
            <button
              type="button"
              class="m-chip-btn"
              data-testid="btn-dist-reset-priorities"
              onClick={() => store.commands.resetDistributionPriorities()}
            >
              ↺ {t('m.economy.resetDefaults')}
            </button>
          </div>
          <div class="m-dist-groups">
            {groups.map((g) => (
              <div class="m-dist-group" key={g.resource}>
                <div class="m-dist-group-head">
                  <ResourceIcon resource={g.resource} size={15} />
                  <span>{tResourceName(g.resource, locale)}</span>
                </div>
                <div class="m-dist-list">
                  {g.items.map((item) => {
                    const defaultWeight = DEFAULT_DISTRIBUTION.getDefaultPriority(g.resource, item.building);
                    const w = getWeight(g.resource, item.building, defaultWeight);
                    return (
                      <div
                        class="m-dist-row"
                        key={`${g.resource}-${item.building}`}
                        data-testid={`dist-row-${g.resource}-${item.building}`}
                        data-priority={w}
                      >
                        <span class="m-dist-label">
                          <span class="m-dist-bldg-name">
                            {tBuildingName(item.building, locale, state.nation)}
                          </span>
                          {item.favorite && (
                            <span
                              class="m-dist-fav-star"
                              title={t('m.economy.favoriteFood')}
                              aria-label={t('m.economy.favoriteFood')}
                            >
                              ★
                            </span>
                          )}
                        </span>
                        <div class="m-dist-prio-group" role="group">
                          {PRIORITY_LEVELS.map((val) => {
                            const isActive = w === val;
                            const isDefault = defaultWeight === val;
                            return (
                              <button
                                type="button"
                                key={val}
                                class={`m-dist-prio-btn ${isActive ? 'active' : ''} ${isDefault ? 'is-default' : ''}`}
                                data-testid={`btn-dist-prio-${g.resource}-${item.building}-${val}`}
                                aria-pressed={isActive}
                                title={isDefault ? `${val} (${t('m.economy.defaultBadge')})` : String(val)}
                                onClick={() =>
                                  store.commands.setDistributionPriority(g.resource, item.building, val)
                                }
                              >
                                {val}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div class="m-dist-toolbar">
            <span class="m-muted">{t('m.economy.targetsHint')}</span>
            <button
              type="button"
              class="m-chip-btn"
              data-testid="btn-dist-reset-targets"
              onClick={() => store.commands.resetDistributionTargets()}
            >
              ↺ {t('m.economy.resetTargets')}
            </button>
          </div>
          <div class="m-dist-target-list">
            {targetResources.map((res) => {
              const target = getTarget(res);
              const stock = state.resources[res] ?? 0;
              const isMet = target > 0 && stock >= target;
              return (
                <div
                  class={`m-dist-target-row ${isMet ? 'is-met' : ''}`}
                  key={res}
                  data-testid={`dist-target-row-${res}`}
                >
                  <span class="m-dist-label">
                    <ResourceIcon resource={res} size={15} />
                    <span>{tResourceName(res, locale)}</span>
                    <small class="m-muted">({stock})</small>
                  </span>
                  <div class="m-stepper m-dist-target-stepper">
                    <button
                      type="button"
                      class="m-step-btn"
                      data-testid={`btn-dist-target-minus-${res}`}
                      disabled={target <= 0}
                      onClick={() =>
                        store.commands.setDistributionTarget(res, Math.max(0, target - TARGET_STEP))
                      }
                    >
                      −
                    </button>
                    <span class="m-step-val" data-testid={`dist-target-val-${res}`}>
                      {target === 0 ? '∞' : target}
                    </span>
                    <button
                      type="button"
                      class="m-step-btn"
                      data-testid={`btn-dist-target-plus-${res}`}
                      disabled={target >= 200}
                      onClick={() =>
                        store.commands.setDistributionTarget(res, Math.min(200, target + TARGET_STEP))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div class="m-muted" style={{ marginTop: '8px' }}>
        {tResourceName(ResourceType.Weapons, locale)}: <b>{state.resources[ResourceType.Weapons] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Tools, locale)}: <b>{state.resources[ResourceType.Tools] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Bread, locale)}: <b>{state.resources[ResourceType.Bread] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Meat, locale)}: <b>{state.resources[ResourceType.Meat] ?? 0}</b>{' '}
        · {tResourceName(getMedicineResourceForNation(state.nation), locale)}:{' '}
        <b>{state.resources[getMedicineResourceForNation(state.nation)] ?? 0}</b>
      </div>
    </section>
  );
}

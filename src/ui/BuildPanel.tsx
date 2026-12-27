import { useState } from 'preact/hooks';
import { BuildSubTab, GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType, buildCost } from '../economy/types';
import {
  BUILD_SUBTAB_ORDER,
  BuildChainGroup,
  BuildChainNode,
  getBuildChainGroups,
  getBuildMenuItems,
} from '../economy/buildCategories';
import { getDecorationsForNation } from '../game/Decorations';
import { getBuildingUnlockStage } from '../game/CampaignMissions';
import { buildingHousingCapacity } from '../game/HousingSystem';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';
import { tBuildingName, tResourceName } from '../i18n/gameNames';

const SUBTAB_LABEL_KEYS: Record<BuildSubTab, TranslationKey> = {
  raw: 'm.build.tab.raw',
  food: 'm.build.tab.food',
  smiths: 'm.build.tab.smiths',
  settlement: 'm.build.tab.settlement',
  military: 'm.build.tab.military',
  decor: 'm.build.tab.decor',
};

const SUBTABS: Array<{ id: BuildSubTab; labelKey: TranslationKey }> = BUILD_SUBTAB_ORDER.map(
  (id) => ({ id, labelKey: SUBTAB_LABEL_KEYS[id] }),
);

export function BuildPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const sub = state.buildSubTab;
  const [selectedChainId, setSelectedChainId] = useState<string | null>(null);

  const unlockedSet =
    state.campaign && state.campaign.unlockedBuildings !== null
      ? new Set(state.campaign.unlockedBuildings)
      : null;
  const decorLocked = Boolean(state.campaign && !state.campaign.decorationsUnlocked);

  const isBuildingLocked = (kind: BuildingType) =>
    unlockedSet !== null && !unlockedSet.has(kind);

  const isTabLocked = (id: BuildSubTab) => {
    if (!unlockedSet) return false;
    if (id === 'decor') return decorLocked;
    return getBuildMenuItems(id, state.nation).every((item) => !unlockedSet.has(item.kind));
  };

  const isChainLocked = (chain: BuildChainGroup) => {
    if (!unlockedSet) return false;
    return chain.stages.every((stage) =>
      stage.nodes.every((node) => !unlockedSet.has(node.kind)),
    );
  };

  const getChainTitle = (chain: BuildChainGroup): string => {
    if (chain.titleKey) {
      return t(chain.titleKey as TranslationKey);
    }
    if (chain.productResources && chain.productResources.length > 0) {
      return chain.productResources.map((r) => tResourceName(r, locale)).join(' & ');
    }
    return chain.id;
  };

  const chains = sub === 'decor' ? [] : getBuildChainGroups(sub, state.nation);
  const showChainFilter =
    chains.length > 1 && chains.some((chain) => chain.layout === 'chain');
  const activeChainId =
    selectedChainId && chains.some((c) => c.id === selectedChainId) ? selectedChainId : null;
  const visibleChains = activeChainId
    ? chains.filter((c) => c.id === activeChainId)
    : chains;

  const decorList = getDecorationsForNation(state.nation);

  // Track rendered BuildingType IDs so shared buildings (e.g. Farm/Waterworks/CoalMine)
  // never emit duplicate `data-testid="build-btn-<kind>"` attributes inside the same view.
  const seenKinds = new Set<BuildingType>();

  const renderNodeCard = (node: BuildChainNode, chainId: string) => {
    const isPrimary = !seenKinds.has(node.kind);
    seenKinds.add(node.kind);
    const locked = isBuildingLocked(node.kind);
    const unlockStage =
      locked && state.campaign
        ? getBuildingUnlockStage(node.kind, state.campaign.missionId)
        : 1;
    const costs = buildCost(node.kind);
    const housingBonus = buildingHousingCapacity(node.kind);
    const count = state.buildingCounts[node.kind] ?? 0;

    return (
      <button
        type="button"
        key={`${chainId}-${node.kind}`}
        class={`m-build-card ${locked ? 'locked' : ''} ${node.isFinal && !locked ? 'is-final' : ''}`}
        data-testid={isPrimary ? `build-btn-${node.kind}` : `build-btn-${node.kind}-${chainId}`}
        data-building-kind={node.kind}
        data-locked={locked ? 'true' : 'false'}
        onClick={() => {
          if (locked) {
            store.showToast(t('m.campaign.lockedToast', { stage: unlockStage }));
          } else {
            store.commands.startPlaceBuilding(node.kind);
          }
        }}
      >
        <div class="m-build-head">
          <span class="m-build-emoji">{locked ? '🔒' : node.icon}</span>
          <span class="m-build-name">{tBuildingName(node.kind, locale)}</span>
          {count > 0 && (
            <span
              class="m-build-count"
              data-testid={isPrimary ? `build-count-${node.kind}` : undefined}
            >
              ×{count}
            </span>
          )}
          {!locked && node.produces && node.produces.length > 0 && (
            <span class="m-build-out-icons" aria-hidden="true">
              {node.produces.map((res) => (
                <ResourceIcon key={res} resource={res} size={12} />
              ))}
            </span>
          )}
        </div>
        {locked ? (
          <div class="m-cost-row">
            <span class="m-lock-chip">
              {t('m.campaign.lockedStage', { stage: unlockStage })}
            </span>
          </div>
        ) : (
          <div class="m-cost-row">
            {costs.map((c) => {
              const missing = (state.resources[c.resource] ?? 0) < c.amount;
              return (
                <span
                  class={`m-cost-chip ${missing ? 'missing' : ''}`}
                  key={c.resource}
                >
                  <ResourceIcon resource={c.resource} size={12} />
                  <span>{c.amount}</span>
                </span>
              );
            })}
            {housingBonus > 0 && (
              <span
                class="m-cost-chip m-housing-chip"
                data-testid={isPrimary ? `build-housing-${node.kind}` : undefined}
              >
                <SettlerIcon size={12} />
                <span>+{housingBonus}</span>
              </span>
            )}
            {node.requires && node.requires.length > 0 && (
              <span class="m-cost-chip m-req-chip" aria-hidden="true">
                {node.requires.map((res) => (
                  <ResourceIcon key={res} resource={res} size={11} />
                ))}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <section class="m-drawer m-build-drawer" data-testid="build-drawer">
      <div class="m-subtabs">
        {SUBTABS.map((tab) => {
          const locked = isTabLocked(tab.id);
          return (
            <button
              type="button"
              key={tab.id}
              class={`m-pill-tab ${sub === tab.id ? 'active' : ''} ${locked ? 'locked' : ''}`}
              data-testid={`build-subtab-${tab.id}`}
              onClick={() => {
                setSelectedChainId(null);
                store.update({ buildSubTab: tab.id });
              }}
            >
              {locked ? '🔒 ' : ''}
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {sub !== 'decor' ? (
        <>
          {showChainFilter && (
            <div class="m-chain-filter-bar" data-testid="chain-filter-bar">
              <button
                type="button"
                class={`m-chain-filter-pill ${activeChainId === null ? 'active' : ''}`}
                data-testid="chain-filter-all"
                onClick={() => setSelectedChainId(null)}
              >
                {t('m.build.chain.all')}
              </button>
              {chains.map((chain) => {
                const locked = isChainLocked(chain);
                const useFallbackIcon = Boolean(chain.titleKey && chain.fallbackIcon);
                return (
                  <button
                    type="button"
                    key={chain.id}
                    class={`m-chain-filter-pill ${activeChainId === chain.id ? 'active' : ''} ${locked ? 'locked' : ''}`}
                    data-testid={`chain-filter-${chain.id}`}
                    onClick={() =>
                      setSelectedChainId(activeChainId === chain.id ? null : chain.id)
                    }
                  >
                    {locked ? (
                      <span aria-hidden="true">🔒</span>
                    ) : useFallbackIcon ? (
                      <span aria-hidden="true">{chain.fallbackIcon}</span>
                    ) : (
                      chain.productResources?.map((res) => (
                        <ResourceIcon key={res} resource={res} size={13} />
                      ))
                    )}
                    <span>{getChainTitle(chain)}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div class="m-chain-list">
            {visibleChains.map((chain) => (
              <div
                key={chain.id}
                class={`m-chain-card ${chain.layout === 'group' ? 'is-group' : 'is-chain'}`}
                data-testid={`build-chain-${chain.id}`}
              >
                <div class="m-chain-header">
                  <div class="m-chain-title">
                    {chain.productResources && chain.productResources.length > 0 ? (
                      <span class="m-chain-title-icons" aria-hidden="true">
                        {chain.productResources.map((res) => (
                          <ResourceIcon key={res} resource={res} size={15} />
                        ))}
                      </span>
                    ) : (
                      chain.fallbackIcon && (
                        <span class="m-chain-title-emoji" aria-hidden="true">
                          {chain.fallbackIcon}
                        </span>
                      )
                    )}
                    <span>{getChainTitle(chain)}</span>
                  </div>
                  {chain.subtitleKey && (
                    <span class="m-chain-subtitle">
                      {t(chain.subtitleKey as TranslationKey)}
                    </span>
                  )}
                </div>

                {chain.layout === 'group' ? (
                  <div class="m-build-grid">
                    {chain.stages[0]?.nodes.map((node) => renderNodeCard(node, chain.id))}
                  </div>
                ) : (
                  <div class="m-chain-stages">
                    {chain.stages.map((stage, stageIdx) => {
                      const hasNext = stageIdx < chain.stages.length - 1;
                      const isPairJoin =
                        stage.nodes.length === 2 &&
                        (stage.joiner === 'amp' || stage.joiner === 'plus');
                      return (
                        <div key={`${chain.id}-stage-${stageIdx}`} class="m-chain-stage-wrap">
                          <div
                            class={
                              stage.nodes.length === 1
                                ? 'm-chain-stage-single'
                                : isPairJoin
                                  ? 'm-chain-stage-pair'
                                  : 'm-build-grid'
                            }
                          >
                            {isPairJoin ? (
                              <>
                                {renderNodeCard(stage.nodes[0], chain.id)}
                                <span class="m-chain-op" aria-hidden="true">
                                  {stage.joiner === 'amp' ? '&' : '+'}
                                </span>
                                {renderNodeCard(stage.nodes[1], chain.id)}
                              </>
                            ) : (
                              stage.nodes.map((node) => renderNodeCard(node, chain.id))
                            )}
                          </div>

                          {hasNext && (
                            <div class="m-chain-connector" aria-hidden="true">
                              <span class="m-chain-arrow">↓</span>
                              {stage.flowsToNext && stage.flowsToNext.length > 0 && (
                                <div class="m-chain-ware-row">
                                  {stage.flowsToNext.map((res) => (
                                    <span class="m-chain-ware-pill" key={res}>
                                      <ResourceIcon resource={res} size={11} />
                                      <span>{tResourceName(res, locale)}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div class="m-build-grid">
          {decorList.map((d) => {
            const ok =
              !decorLocked &&
              (state.resources[ResourceType.Planks] ?? 0) >= d.cost.planks &&
              (state.resources[ResourceType.Stone] ?? 0) >= d.cost.stone &&
              (state.resources[ResourceType.Gold] ?? 0) >= d.cost.gold;
            return (
              <button
                type="button"
                key={d.tier}
                class={`m-build-card ${decorLocked ? 'locked' : ok ? '' : 'dim'}`}
                data-locked={decorLocked ? 'true' : 'false'}
                onClick={() => {
                  if (decorLocked) {
                    store.showToast(t('m.campaign.lockedToast', { stage: 5 }));
                  } else {
                    store.commands.startPlaceDecoration(d.tier);
                  }
                }}
              >
                <div class="m-build-head">
                  <span class="m-build-emoji">
                    {decorLocked
                      ? '🔒'
                      : d.tier === 'small'
                        ? '🌸'
                        : d.tier === 'medium'
                          ? '⛲'
                          : '🏛️'}
                  </span>
                  <span class="m-build-name">{d.names[locale] ?? d.names.en}</span>
                </div>
                {decorLocked ? (
                  <div class="m-cost-row">
                    <span class="m-lock-chip">{t('m.campaign.lockedStage', { stage: 5 })}</span>
                  </div>
                ) : (
                  <div class="m-cost-row">
                    <span class="m-cost-chip">+{d.combatBonus}% ⚔️</span>
                    <span class="m-cost-chip">
                      <ResourceIcon resource={ResourceType.Stone} size={12} />
                      {d.cost.stone}
                    </span>
                    <span class="m-cost-chip">
                      <ResourceIcon resource={ResourceType.Gold} size={12} />
                      {d.cost.gold}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

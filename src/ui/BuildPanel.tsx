import { BuildSubTab, GameStore, GameStoreState } from '../app/GameStore';
import {
  BuildingType,
  buildCost,
  buildingInputs,
  buildingOutputs,
  decorationTierToBuildingType,
} from '../economy/types';
import { BUILD_SUBTAB_ORDER, getBuildMenuItems } from '../economy/buildCategories';
import { getDecorationsForNation } from '../game/Decorations';
import { getBuildingUnlockStage } from '../game/CampaignMissions';
import { buildingHousingCapacity } from '../game/HousingSystem';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { BuildingIcon } from './BuildingIcon';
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

  const unlockedSet =
    state.campaign && state.campaign.unlockedBuildings !== null
      ? new Set(state.campaign.unlockedBuildings)
      : null;
  const decorLocked = Boolean(state.campaign && !state.campaign.decorationsUnlocked);

  const isBuildingLocked = (kind: BuildingType) =>
    unlockedSet !== null && !unlockedSet.has(kind);

  const isTabLocked = (id: BuildSubTab) => {
    if (!unlockedSet) return false;
    const tabItemsLocked = getBuildMenuItems(id, state.nation).every((item) => !unlockedSet.has(item.kind));
    if (id === 'decor') return decorLocked && tabItemsLocked;
    return tabItemsLocked;
  };

  const list = getBuildMenuItems(sub, state.nation);
  const decorList = getDecorationsForNation(state.nation);

  const formatChainHint = (kind: BuildingType): string => {
    const inputs = buildingInputs(kind).map((io) => tResourceName(io.resource, locale));
    const outputs = buildingOutputs(kind).map((io) => tResourceName(io.resource, locale));
    if (inputs.length > 0 && outputs.length > 0) {
      return ` (${inputs.join(' + ')} → ${outputs.join(', ')})`;
    }
    if (outputs.length > 0) {
      return ` (→ ${outputs.join(', ')})`;
    }
    return '';
  };

  const recommendedSet = state.campaign
    ? new Set(state.campaign.recommendedBuildings)
    : null;
  const recommendDecor = Boolean(state.campaign?.recommendedDecor);

  const renderBuildingCard = (opt: (typeof list)[number]) => {
    const locked = isBuildingLocked(opt.kind);
    const recommended = !locked && Boolean(recommendedSet?.has(opt.kind));
    const unlockStage =
      locked && state.campaign
        ? getBuildingUnlockStage(opt.kind, state.campaign.missionId)
        : 1;
    const costs = buildCost(opt.kind);
    const housingBonus = buildingHousingCapacity(opt.kind);
    const status = state.buildingStatusCounts[opt.kind];
    const built = status?.built ?? 0;
    const constructing = status?.constructing ?? 0;
    const name = tBuildingName(opt.kind, locale, state.nation);
    const countLabel =
      constructing > 0
        ? t('m.build.countBuiltAndBuilding', { built, building: constructing })
        : t('m.build.countBuilt', { built });
    const cardTitle = locked
      ? `${name} — ${t('m.campaign.lockedStage', { stage: unlockStage })}`
      : `${name} — ${countLabel}${formatChainHint(opt.kind)}`;

    return (
      <button
        type="button"
        key={opt.kind}
        class={`m-build-card ${locked ? 'locked' : ''} ${recommended ? 'is-campaign-rec' : ''}`}
        data-testid={`build-btn-${opt.kind}`}
        data-building-kind={opt.kind}
        data-locked={locked ? 'true' : 'false'}
        title={cardTitle}
        onClick={() => {
          if (locked) {
            store.showToast(t('m.campaign.lockedToast', { stage: unlockStage }));
          } else {
            store.commands.startPlaceBuilding(opt.kind);
          }
        }}
      >
        <BuildingIcon
          kind={opt.kind}
          nation={state.nation}
          className="m-build-card-icon"
          locked={locked}
        />
        <div class="m-build-body">
          <span class="m-build-name">
            {name}
            {recommended && (
              <span
                class="m-campaign-rec-badge"
                data-testid={`build-rec-${opt.kind}`}
                title={t('m.campaign.recBadge')}
              >
                ★
              </span>
            )}
          </span>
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
                  data-testid={`build-housing-${opt.kind}`}
                >
                  <SettlerIcon size={11} />
                  <span>+{housingBonus}</span>
                </span>
              )}
              <span
                class="m-build-counts"
                data-testid={`build-counts-${opt.kind}`}
                title={countLabel}
                aria-label={countLabel}
              >
                <span
                  class={`m-build-count ${built > 0 ? 'has-built' : 'is-zero'}`}
                  data-testid={`build-count-${opt.kind}`}
                >
                  {built}
                </span>
                {constructing > 0 && (
                  <span
                    class="m-build-constructing"
                    data-testid={`build-constructing-${opt.kind}`}
                  >
                    +{constructing}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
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
              onClick={() => store.update({ buildSubTab: tab.id })}
            >
              {locked ? '🔒 ' : ''}
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {sub !== 'decor' ? (
        <div class="m-build-grid">
          {list.map(renderBuildingCard)}
        </div>
      ) : (
        <div class="m-build-grid">
          {list.map(renderBuildingCard)}
          {decorList.map((d) => {
            const kind = decorationTierToBuildingType(d.tier);
            const costs = buildCost(kind);
            const status = state.buildingStatusCounts[kind];
            const built = status?.built ?? 0;
            const constructing = status?.constructing ?? 0;
            const countLabel =
              constructing > 0
                ? t('m.build.countBuiltAndBuilding', { built, building: constructing })
                : t('m.build.countBuilt', { built });
            const decorName = d.names[locale] ?? d.names.en;
            const unlockStage = state.campaign
              ? getBuildingUnlockStage(kind, state.campaign.missionId)
              : 6;
            const courageHint = `+${d.courageBonus} ${t('m.army.courage')}`;
            return (
              <button
                type="button"
                key={d.tier}
                class={`m-build-card ${decorLocked ? 'locked' : ''}`}
                data-testid={`build-btn-${kind}`}
                data-building-kind={kind}
                data-locked={decorLocked ? 'true' : 'false'}
                title={decorLocked ? decorName : `${decorName} — ${countLabel} (${courageHint})`}
                onClick={() => {
                  if (decorLocked) {
                    store.showToast(t('m.campaign.lockedToast', { stage: unlockStage }));
                  } else {
                    store.commands.startPlaceBuilding(kind);
                  }
                }}
              >
                <BuildingIcon
                  decorTier={d.tier}
                  nation={state.nation}
                  className="m-build-card-icon"
                  locked={decorLocked}
                />
                <div class="m-build-body">
                  <span class="m-build-name">
                    {decorName}
                    {!decorLocked && recommendDecor && d.tier === 'small' && (
                      <span
                        class="m-campaign-rec-badge"
                        data-testid={`build-rec-${kind}`}
                        title={t('m.campaign.recBadge')}
                      >
                        ★
                      </span>
                    )}
                  </span>
                  {decorLocked ? (
                    <div class="m-cost-row">
                      <span class="m-lock-chip">{t('m.campaign.lockedStage', { stage: unlockStage })}</span>
                    </div>
                  ) : (
                    <div class="m-cost-row">
                      <span class="m-cost-chip" data-testid={`decor-courage-${d.tier}`} title={courageHint}>
                        🔥 +{d.courageBonus}
                      </span>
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
                      <span
                        class="m-build-counts"
                        data-testid={`decor-counts-${d.tier}`}
                        title={countLabel}
                        aria-label={countLabel}
                      >
                        <span
                          class={`m-build-count ${built > 0 ? 'has-built' : 'is-zero'}`}
                          data-testid={`decor-count-${d.tier}`}
                        >
                          {built}
                        </span>
                        {constructing > 0 && (
                          <span
                            class="m-build-constructing"
                            data-testid={`decor-constructing-${d.tier}`}
                          >
                            +{constructing}
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

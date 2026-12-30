import { GameStore, GameStoreState, SelectedBuildingSnapshot } from '../app/GameStore';
import { ResourceType } from '../economy/types';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { UnitKind } from '../game/types';
import { useTranslation } from '../i18n/i18n';
import { tSoldierRank, tSoldierRankAbility } from '../i18n/gameNames';
import { RankBadge } from './MenuIcons';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { SoldierPortrait } from './SoldierPortrait';

interface CastleMilitaryPanelProps {
  building: SelectedBuildingSnapshot;
  state: GameStoreState;
  store: GameStore;
}

export function CastleMilitaryPanel({ building: b, state, store }: CastleMilitaryPanelProps) {
  const { locale, t } = useTranslation();
  const drinkRes = getMedicineResourceForNation(state.nation);
  const recruit = b.castleRecruitStatus;
  const needsExternal =
    b.castlePromotionGroups.some((g) => g.count > 0 && g.nextRank !== null && !g.canAfford) &&
    ((state.resources[ResourceType.Gold] ?? 0) > b.castleGoldStored ||
      (state.resources[drinkRes] ?? 0) > b.castleDrinkStored);

  const sections: Array<{
    kind: 'swordsman' | 'bowman';
    icon: string;
    label: string;
    total: number;
    unitKind: UnitKind;
  }> = [
    {
      kind: 'swordsman',
      icon: '⚔️',
      label: t('m.tower.swordsmen'),
      total: b.garrisonSwordsmen,
      unitKind: UnitKind.Swordsman,
    },
    {
      kind: 'bowman',
      icon: '🏹',
      label: t('m.tower.bowmen'),
      total: b.garrisonBowmen,
      unitKind: UnitKind.Bowman,
    },
  ];

  return (
    <>
      {recruit && (
        <div class="m-prod-card m-war-card" data-testid="castle-recruit-card">
          <div class="m-prod-top">
            <span class="m-prod-lbl">🛡️ {t('m.castle.recruitTitle')}</span>
            <span class="m-war-stock">
              <span class="m-prod-chip" data-testid="castle-recruit-weapons">
                <ResourceIcon resource={ResourceType.Weapons} size={13} />
                <b>{recruit.weaponsStored}</b>
                {recruit.weaponsEnRoute > 0 && (
                  <small class="m-enroute-pill">+{recruit.weaponsEnRoute}</small>
                )}
              </span>
              <span class="m-prod-chip" data-testid="castle-recruit-settlers">
                <SettlerIcon size={13} />
                <b>{state.army.freeSettlers}</b>
              </span>
            </span>
          </div>
          <div class="m-action-grid-2">
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-train-swordsman"
              disabled={!recruit.canRecruit}
              onClick={() => store.commands.recruitFromSelected('swordsman')}
            >
              ⚔️ {t('m.sel.trainSword')}
            </button>
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-train-archer"
              disabled={!recruit.canRecruit}
              onClick={() => store.commands.recruitFromSelected('archer')}
            >
              🏹 {t('m.sel.trainBow')}
            </button>
          </div>
          {recruit.trainingRecruits > 0 && (
            <>
              <div class="m-prod-track">
                <div
                  class="m-prod-fill is-producing"
                  style={{ width: `${Math.round(recruit.trainingProgress * 100)}%` }}
                />
              </div>
              <div class="m-vein-hint" data-testid="castle-training-hint">
                {t('m.castle.recruitTraining', { count: recruit.trainingRecruits })}
              </div>
            </>
          )}
          {recruit.enRouteRecruits > 0 && (
            <div class="m-vein-hint" data-testid="castle-enroute-hint">
              {t('m.castle.recruitEnRoute', { count: recruit.enRouteRecruits })}
            </div>
          )}
          {!recruit.hasGarrisonSpace ? (
            <div class="m-vein-hint" data-testid="castle-full-hint">
              {t('m.castle.garrisonFull')}
            </div>
          ) : recruit.availableWeapons < 1 ? (
            <div class="m-vein-hint" data-testid="castle-noweapons-hint">
              {(state.resources[ResourceType.Weapons] ?? 0) > recruit.weaponsStored
                ? t('m.castle.needWeaponsWarehouseHint')
                : t('m.castle.needWeapons')}
            </div>
          ) : !recruit.hasFreeSettler ? (
            <div class="m-vein-hint" data-testid="castle-nosettler-hint">
              {t('m.toast.needSettlerResidences')}
            </div>
          ) : null}
        </div>
      )}

      <div class="m-prod-card m-war-card" data-testid="castle-promotion-card">
        <div class="m-prod-top">
          <span class="m-prod-lbl">{t('m.castle.promoTitle')}</span>
          <span class="m-war-stock" title={t('m.castle.promoStockHint')}>
            <span class="m-prod-chip" data-testid="castle-promo-gold">
              <ResourceIcon resource={ResourceType.Gold} size={13} />
              <b>{b.castleGoldStored}</b>
            </span>
            <span class="m-prod-chip" data-testid="castle-promo-drink">
              <ResourceIcon resource={drinkRes} size={13} />
              <b>{b.castleDrinkStored}</b>
            </span>
          </span>
        </div>

        {needsExternal && (
          <div class="m-vein-hint" data-testid="castle-promo-warehouse-hint">
            {t('m.castle.promoStockHint')}
          </div>
        )}

        {sections.map((sec) => {
          const rows = b.castlePromotionGroups.filter((g) => g.kind === sec.kind);
          return (
            <div class="m-castle-mil-group" key={sec.kind} data-testid={`castle-military-${sec.kind}`}>
              <div class="m-castle-mil-head">
                <span class="m-soldier-section-title">
                  {sec.icon} {sec.label}
                </span>
                <span class="m-status-pill">{sec.total}</span>
              </div>
              <div class="m-promo-list">
                {rows.map((g) => {
                  const isMax = g.nextRank === null;
                  return (
                    <div
                      class={`m-promo-row ${g.count === 0 ? 'is-empty' : ''}`}
                      key={`${g.kind}-${g.rank}`}
                      data-testid={`castle-promo-row-${g.kind}-${g.rank}`}
                      data-count={g.count}
                      title={tSoldierRankAbility(g.rank, sec.unitKind, locale)}
                    >
                      <div class="m-promo-info">
                        <SoldierPortrait
                          kind={sec.kind}
                          rank={g.rank}
                          nation={state.nation}
                          size={30}
                        />
                        <RankBadge rank={g.rank} size={18} />
                        <span class="m-promo-title">{tSoldierRank(g.rank, locale)}</span>
                      </div>
                      <b class={`m-castle-mil-count ${g.count > 0 ? 'has-units' : ''}`}>
                        {g.count}
                      </b>
                      {isMax ? (
                        <span class="m-promo-max">{t('m.castle.maxRank')}</span>
                      ) : (
                        <button
                          type="button"
                          class="m-action-btn primary m-promo-btn"
                          data-testid={`btn-promote-${g.kind}-${g.rank}`}
                          disabled={!g.canAfford}
                          onClick={() => store.commands.promoteCastleSoldier(g.kind, g.rank)}
                        >
                          ↑{' '}
                          <ResourceIcon resource={ResourceType.Gold} size={12} />
                          {g.goldCost}
                          {g.specialResource !== null && g.specialCost > 0 && (
                            <>
                              {' '}
                              <ResourceIcon resource={g.specialResource} size={12} />
                              {g.specialCost}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

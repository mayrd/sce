import { GameStore, GameStoreState, SelectedBuildingSnapshot } from '../app/GameStore';
import { ResourceType } from '../economy/types';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { UnitKind } from '../game/types';
import { useTranslation } from '../i18n/i18n';
import { tSoldierRank, tSoldierRankAbility } from '../i18n/gameNames';
import { RankBadge } from './MenuIcons';
import { ResourceIcon } from './ResourceIcon';
import { SoldierPortrait } from './SoldierPortrait';

interface CastleMilitaryPanelProps {
  building: SelectedBuildingSnapshot;
  state: GameStoreState;
  store: GameStore;
}

export function CastleMilitaryPanel({ building: b, state, store }: CastleMilitaryPanelProps) {
  const { locale, t } = useTranslation();
  const drinkRes = getMedicineResourceForNation(state.nation);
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
  );
}

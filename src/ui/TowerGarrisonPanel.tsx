import { useState } from 'preact/hooks';
import { GameStore, GameStoreState, SelectedBuildingSnapshot, TowerFillPreset } from '../app/GameStore';
import { getDesiredForTowerPreset } from '../game/TowerWarfare';
import { useTranslation } from '../i18n/i18n';
import { tResourceName, tSoldierRank } from '../i18n/gameNames';
import { RankBadge } from './MenuIcons';
import { ResourceIcon } from './ResourceIcon';
import { SoldierPortrait } from './SoldierPortrait';

export function TowerGarrisonPanel({
  building: b,
  state,
  store,
}: {
  building: SelectedBuildingSnapshot;
  state: GameStoreState;
  store: GameStore;
}) {
  const { locale, t } = useTranslation();
  const [reserveFilter, setReserveFilter] = useState<'all' | 'swordsman' | 'bowman'>('all');

  const totalDesired = b.desiredSwordsmen + b.desiredBowmen;
  const atMinDesired = totalDesired <= 1;
  const totalCommitted =
    b.garrisonSwordsmen + b.garrisonBowmen + b.enRouteSwordsmen + b.enRouteBowmen;
  const stationedTotal = b.garrisonSwordsmen + b.garrisonBowmen;
  const maxTotal = b.maxSwordsmen + b.maxBowmen;
  const canCallSword =
    totalCommitted < maxTotal && b.garrisonSwordsmen + b.enRouteSwordsmen < b.maxSwordsmen;
  const canCallBow =
    totalCommitted < maxTotal && b.garrisonBowmen + b.enRouteBowmen < b.maxBowmen;

  const hasReserveSword = b.castleReserveRankGroups.some((g) => g.kind === 'swordsman');
  const hasReserveBow = b.castleReserveRankGroups.some((g) => g.kind === 'bowman');
  const showRoleFilters = hasReserveSword && hasReserveBow;
  const visibleReserveGroups =
    showRoleFilters && reserveFilter !== 'all'
      ? b.castleReserveRankGroups.filter((g) => g.kind === reserveFilter)
      : b.castleReserveRankGroups;

  const applyPreset = (preset: TowerFillPreset) => {
    const next = getDesiredForTowerPreset(b.kind, preset);
    store.commands.setTowerGarrisonTarget(next.swordsmen, next.bowmen);
  };

  const canRecallWounded =
    Boolean(b.towerMedicine && b.towerMedicine.woundedCount > 0) &&
    stationedTotal > 1 &&
    b.hasCastleSpace;

  return (
    <div class="m-prod-card m-war-card" data-testid="tower-garrison-card">
      <div class="m-prod-top">
        <span class="m-prod-lbl">{t('m.tower.garrisonTitle')}</span>
        <div class="m-tower-preset-group">
          <button
            type="button"
            class="m-tower-preset-btn"
            data-testid="btn-tower-preset-min"
            onClick={() => applyPreset('minimal')}
          >
            {t('m.army.fillMinimal')}
          </button>
          <button
            type="button"
            class="m-tower-preset-btn"
            data-testid="btn-tower-preset-balanced"
            onClick={() => applyPreset('balanced')}
          >
            ½
          </button>
          <button
            type="button"
            class="m-tower-preset-btn"
            data-testid="btn-tower-preset-full"
            onClick={() => applyPreset('full')}
          >
            {t('m.army.fillFull')}
          </button>
          <span class="m-status-pill">
            {stationedTotal}/{maxTotal}
          </span>
        </div>
      </div>

      <div class="m-tower-stepper-row">
        <span class="m-tower-role">
          ⚔️ {t('m.tower.swordsmen')} <b>{b.garrisonSwordsmen}/{b.maxSwordsmen}</b>
          {b.enRouteSwordsmen > 0 && <small class="m-enroute-pill">+{b.enRouteSwordsmen}</small>}
        </span>
        <div class="m-stepper">
          <button
            type="button"
            class="m-step-btn"
            data-testid="btn-tower-sword-minus"
            disabled={b.desiredSwordsmen <= 0 || atMinDesired}
            title={b.desiredSwordsmen > 0 && atMinDesired ? t('m.tower.keepLastSoldierHint') : undefined}
            onClick={() =>
              store.commands.setTowerGarrisonTarget(
                Math.max(0, b.desiredSwordsmen - 1),
                b.desiredBowmen,
              )
            }
          >
            −
          </button>
          <span class="m-step-val" data-testid="tower-sword-target">
            {b.desiredSwordsmen}
          </span>
          <button
            type="button"
            class="m-step-btn"
            data-testid="btn-tower-sword-plus"
            disabled={b.desiredSwordsmen >= b.maxSwordsmen}
            onClick={() =>
              store.commands.setTowerGarrisonTarget(
                Math.min(b.maxSwordsmen, b.desiredSwordsmen + 1),
                b.desiredBowmen,
              )
            }
          >
            +
          </button>
        </div>
      </div>

      <div class="m-tower-stepper-row">
        <span class="m-tower-role">
          🏹 {t('m.tower.bowmen')} <b>{b.garrisonBowmen}/{b.maxBowmen}</b>
          {b.enRouteBowmen > 0 && <small class="m-enroute-pill">+{b.enRouteBowmen}</small>}
        </span>
        <div class="m-stepper">
          <button
            type="button"
            class="m-step-btn"
            data-testid="btn-tower-bow-minus"
            disabled={b.desiredBowmen <= 0 || atMinDesired}
            title={b.desiredBowmen > 0 && atMinDesired ? t('m.tower.keepLastSoldierHint') : undefined}
            onClick={() =>
              store.commands.setTowerGarrisonTarget(
                b.desiredSwordsmen,
                Math.max(0, b.desiredBowmen - 1),
              )
            }
          >
            −
          </button>
          <span class="m-step-val" data-testid="tower-bow-target">
            {b.desiredBowmen}
          </span>
          <button
            type="button"
            class="m-step-btn"
            data-testid="btn-tower-bow-plus"
            disabled={b.desiredBowmen >= b.maxBowmen}
            onClick={() =>
              store.commands.setTowerGarrisonTarget(
                b.desiredSwordsmen,
                Math.min(b.maxBowmen, b.desiredBowmen + 1),
              )
            }
          >
            +
          </button>
        </div>
      </div>

      {b.towerMedicine && (
        <div
          class={`m-tower-medicine-row ${b.towerMedicine.woundedCount > 0 ? 'needs-med' : ''}`}
          data-testid="tower-medicine-status"
        >
          <span class="m-tower-med-left">
            <ResourceIcon resource={b.towerMedicine.resource} size={15} />
            <span>
              {t('m.tower.medicineLabel', {
                res: tResourceName(b.towerMedicine.resource, locale),
              })}
            </span>
            <b>{b.towerMedicine.buffered}</b>
            {b.towerMedicine.enRoute > 0 && (
              <small class="m-enroute-pill">+{b.towerMedicine.enRoute}</small>
            )}
          </span>
          <span class="m-tower-med-right">
            <small class="m-muted">
              {t('m.tower.medicineHealRate', { hp: b.towerMedicine.healPerBarrel })}
            </small>
            {b.towerMedicine.woundedCount > 0 ? (
              <span class="m-med-need-pill">
                {t('m.tower.medicineNeed', {
                  count: b.towerMedicine.woundedCount,
                  barrels: b.towerMedicine.barrelsNeeded,
                })}
              </span>
            ) : (
              <span class="m-med-ok-pill">{t('m.tower.medicineHealthy')}</span>
            )}
            {canRecallWounded && (
              <button
                type="button"
                class="m-chip-btn is-wounded"
                data-testid="btn-tower-recall-wounded"
                onClick={() => store.commands.recallWoundedToCastle(b.index)}
              >
                ♥ → 🏰
              </button>
            )}
          </span>
        </div>
      )}

      <div class="m-soldier-section" data-testid="tower-stationed-list">
        <div class="m-soldier-section-head">
          <span class="m-soldier-section-title">🛡 {t('m.tower.stationedSection')}</span>
          <span class="m-status-pill">{b.towerSoldiers.length}</span>
        </div>
        {b.towerRankGroups.length === 0 ? (
          <div class="m-vein-hint">{t('m.tower.noneStationed')}</div>
        ) : (
          <div class="m-soldier-pick-list">
            {b.towerRankGroups.map((g) => {
              const onlyLastStationed = g.enRouteCount === 0 && stationedTotal <= 1;
              return (
                <div
                  class={`m-soldier-pick-row ${g.stationedCount === 0 && g.enRouteCount > 0 ? 'is-enroute' : ''}`}
                  key={`${g.kind}-${g.rank}`}
                  data-testid={`tower-rank-row-${g.kind}-${g.rank}`}
                  data-count={g.totalCount}
                >
                  <div class="m-promo-info">
                    <SoldierPortrait
                      kind={g.kind}
                      rank={g.rank}
                      nation={state.nation}
                      size={26}
                    />
                    <RankBadge rank={g.rank} size={19} />
                    <div style={{ minWidth: 0 }}>
                      <div class="m-promo-title">
                        {g.kind === 'swordsman' ? '⚔️' : '🏹'} {tSoldierRank(g.rank, locale)}{' '}
                        {g.stationedCount > 0 && (
                          <span class="m-rank-count-badge">×{g.stationedCount}</span>
                        )}
                        {g.enRouteCount > 0 && (
                          <span class="m-enroute-pill" style={{ marginLeft: '4px' }}>
                            +{g.enRouteCount}
                          </span>
                        )}
                      </div>
                      <div class="m-promo-sub">
                        {g.woundedCount > 0 ? (
                          <span class="m-hp-wounded">
                            ♥ {g.woundedCount} {t('m.tower.woundedShort')} ({g.minHp}/{g.maxHp})
                          </span>
                        ) : (
                          <span>
                            ♥ {g.maxHp}/{g.maxHp}
                          </span>
                        )}{' '}
                        · ⚔ {g.attack}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="m-action-btn m-soldier-transfer-btn"
                    data-testid={`btn-tower-send-rank-${g.kind}-${g.rank}`}
                    disabled={!b.hasCastleSpace || onlyLastStationed}
                    title={
                      onlyLastStationed
                        ? t('m.tower.keepLastSoldierHint')
                        : !b.hasCastleSpace
                          ? t('m.toast.noCastleSpace')
                          : undefined
                    }
                    onClick={() => store.commands.sendTowerSoldierToCastle(g.nextUnitId)}
                  >
                    −1 🏰
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {stationedTotal === 1 && (
          <div class="m-vein-hint" data-testid="tower-keep-last-hint">
            {t('m.tower.keepLastSoldierHint')}
          </div>
        )}
      </div>

      <div class="m-soldier-section" data-testid="tower-castle-reserve-list">
        <div class="m-soldier-section-head">
          <span class="m-soldier-section-title">🏰 {t('m.tower.castleReserveSection')}</span>
          <div class="m-soldier-filter-group">
            {showRoleFilters && (
              <>
                <button
                  type="button"
                  class={`m-soldier-filter-btn ${reserveFilter === 'all' ? 'active' : ''}`}
                  data-testid="btn-reserve-filter-all"
                  onClick={() => setReserveFilter('all')}
                >
                  {t('m.tower.filterAll')}
                </button>
                <button
                  type="button"
                  class={`m-soldier-filter-btn ${reserveFilter === 'swordsman' ? 'active' : ''}`}
                  data-testid="btn-reserve-filter-swordsman"
                  onClick={() => setReserveFilter('swordsman')}
                >
                  ⚔️
                </button>
                <button
                  type="button"
                  class={`m-soldier-filter-btn ${reserveFilter === 'bowman' ? 'active' : ''}`}
                  data-testid="btn-reserve-filter-bowman"
                  onClick={() => setReserveFilter('bowman')}
                >
                  🏹
                </button>
              </>
            )}
            <span class="m-status-pill">{b.castleReserveSoldiers.length}</span>
          </div>
        </div>
        {visibleReserveGroups.length === 0 ? (
          <div class="m-vein-hint">{t('m.tower.noCastleReserve')}</div>
        ) : (
          <div class="m-soldier-pick-list">
            {visibleReserveGroups.map((g) => (
              <div
                class="m-soldier-pick-row"
                key={`${g.kind}-${g.rank}`}
                data-testid={`castle-rank-row-${g.kind}-${g.rank}`}
                data-count={g.totalCount}
              >
                <div class="m-promo-info">
                  <SoldierPortrait
                    kind={g.kind}
                    rank={g.rank}
                    nation={state.nation}
                    size={26}
                  />
                  <RankBadge rank={g.rank} size={19} />
                  <div style={{ minWidth: 0 }}>
                    <div class="m-promo-title">
                      {g.kind === 'swordsman' ? '⚔️' : '🏹'} {tSoldierRank(g.rank, locale)}{' '}
                      <span class="m-rank-count-badge is-reserve">×{g.totalCount}</span>
                    </div>
                    <div class="m-promo-sub">
                      {g.woundedCount > 0 ? (
                        <span class="m-hp-wounded">
                          ♥ {g.woundedCount} {t('m.tower.woundedShort')} ({g.minHp}/{g.maxHp})
                        </span>
                      ) : (
                        <span>
                          ♥ {g.maxHp}/{g.maxHp}
                        </span>
                      )}{' '}
                      · ⚔ {g.attack}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  class="m-action-btn primary m-soldier-transfer-btn"
                  data-testid={`btn-tower-call-rank-${g.kind}-${g.rank}`}
                  disabled={g.kind === 'swordsman' ? !canCallSword : !canCallBow}
                  onClick={() => store.commands.callCastleSoldierToTower(g.nextUnitId)}
                >
                  +1 🗼
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div class="m-vein-hint">{t('m.tower.autoStaffHint')}</div>
    </div>
  );
}

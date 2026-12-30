import { useState } from 'preact/hooks';
import { GameStore, GameStoreState, TowerFillPreset } from '../app/GameStore';
import { BuildingType } from '../economy/types';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { getDesiredForTowerPreset } from '../game/TowerWarfare';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tResourceName, tSoldierRank } from '../i18n/gameNames';
import { RankBadge } from './MenuIcons';
import { ResourceIcon } from './ResourceIcon';

type ArmySubTab = 'overview' | 'towers' | 'doctrine';

export function ArmyDrawerPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [subTab, setSubTab] = useState<ArmySubTab>('overview');
  const { army } = state;
  const couragePct = Math.round((army.courage / Math.max(1, army.courageMax)) * 100);
  const medicineRes = getMedicineResourceForNation(state.nation);
  const nonEmptyRanks = army.rankRows.filter((r) => r.total > 0);

  const applyPresetButtons: ReadonlyArray<{ preset: TowerFillPreset; label: string; testId: string }> = [
    { preset: 'minimal', label: t('m.army.fillMinimal'), testId: 'btn-all-towers-minimal' },
    { preset: 'balanced', label: t('m.army.fillBalanced'), testId: 'btn-all-towers-balanced' },
    { preset: 'full', label: t('m.army.fillFull'), testId: 'btn-all-towers-full' },
  ];

  return (
    <section class="m-drawer m-army-drawer" data-testid="army-drawer">
      <div class="m-drawer-row">
        <strong>
          ⚔️ {t('m.dock.army')} ({army.totalSoldiers})
        </strong>
        <div class="m-army-head-pills">
          {army.woundedTotal > 0 && (
            <span class="m-med-need-pill" data-testid="army-wounded-pill">
              ♥ {army.woundedTotal}
            </span>
          )}
          <span class="m-status-pill m-army-rank-pill">
            <RankBadge rank={army.highestRank} size={15} />
            {t('m.drawer.combatStrength', { pct: army.combatStrength })}
          </span>
        </div>
      </div>

      <div class="m-subtabs" style={{ marginBottom: '6px' }}>
        <button
          type="button"
          class={`m-pill-tab ${subTab === 'overview' ? 'active' : ''}`}
          data-testid="btn-army-tab-overview"
          onClick={() => setSubTab('overview')}
        >
          📊 {t('m.army.tabOverview')}
        </button>
        <button
          type="button"
          class={`m-pill-tab ${subTab === 'towers' ? 'active' : ''}`}
          data-testid="btn-army-tab-towers"
          onClick={() => setSubTab('towers')}
        >
          🗼 {t('m.army.tabTowers')} ({army.towerCount})
        </button>
        <button
          type="button"
          class={`m-pill-tab ${subTab === 'doctrine' ? 'active' : ''}`}
          data-testid="btn-army-tab-doctrine"
          onClick={() => setSubTab('doctrine')}
        >
          ⚙️ {t('m.army.tabDoctrine')}
        </button>
      </div>

      {subTab === 'overview' && (
        <>
          <div class="m-army-summary-grid">
            <div class="m-army-stat">
              <span>🏰 {t('m.army.inCastle')}</span>
              <b>{army.inCastle}</b>
            </div>
            <div class="m-army-stat">
              <span>🗼 {t('m.army.inTowers', { count: army.towerCount })}</span>
              <b>
                {army.inTowers}
                {army.towerCap > 0 && <small class="m-muted">/{army.towerCap}</small>}
              </b>
            </div>
            <div class="m-army-stat">
              <span>⚔️ {t('m.drawer.selectSwords')}</span>
              <b>{army.swordsmen}</b>
            </div>
            <div class="m-army-stat">
              <span>🏹 {t('m.drawer.selectArchers')}</span>
              <b>{army.archers}</b>
            </div>
          </div>

          <div class="m-army-courage-card" data-testid="army-courage-card">
            <div class="m-army-courage-head">
              <span>🔥 {t('m.army.courage')}</span>
              <b data-testid="army-courage-score">
                {army.courage}/{army.courageMax}
              </b>
              <span class="m-army-courage-bonuses" data-testid="army-courage-bonuses">
                ⚔️ +{army.courageAttackPct}% · 🛡️ +{army.courageDefensePct}%
              </span>
            </div>
            <div class="m-army-courage-track">
              <div
                class="m-army-courage-fill"
                style={{ width: `${Math.min(100, Math.max(0, couragePct))}%` }}
              />
            </div>
          </div>

          <div class="m-army-rank-card" data-testid="army-rank-breakdown">
            <div class="m-soldier-section-head" style={{ marginBottom: '4px' }}>
              <span class="m-soldier-section-title">🎖 {t('m.army.rankBreakdown')}</span>
              {army.enRouteSoldiers > 0 && (
                <span class="m-enroute-pill">+{army.enRouteSoldiers}</span>
              )}
            </div>
            {nonEmptyRanks.length === 0 ? (
              <div class="m-vein-hint">{t('m.army.noSoldiers')}</div>
            ) : (
              <div class="m-army-rank-list">
                {nonEmptyRanks.map((r) => (
                  <div class="m-army-rank-row" key={r.rank} data-testid={`army-rank-row-${r.rank}`}>
                    <span class="m-army-rank-name">
                      <RankBadge rank={r.rank} size={16} />
                      <span>{tSoldierRank(r.rank, locale)}</span>
                    </span>
                    <span class="m-army-rank-metrics">
                      <span>⚔️{r.swordsmen}</span>
                      <span>🏹{r.archers}</span>
                      <span class="m-muted">
                        🏰{r.inCastle}·🗼{r.inTowers}
                      </span>
                      {r.wounded > 0 && <span class="m-hp-wounded">♥{r.wounded}</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div class="m-action-grid-2">
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-focus-castle"
              onClick={() => store.commands.focusCastle()}
            >
              🏰 {tBuildingName(BuildingType.Castle, locale)} ({army.inCastle})
            </button>
            <button
              type="button"
              class="m-action-btn"
              data-testid="btn-focus-tower"
              disabled={army.towerCount === 0}
              onClick={() => store.commands.focusTower()}
            >
              🗼 {t('m.army.focusTowers')} ({army.towerCount})
            </button>
          </div>
          <div class="m-muted" style={{ marginTop: '6px' }}>
            {t('m.army.doctrineHint')}
          </div>
        </>
      )}

      {subTab === 'towers' && (
        <>
          <div class="m-army-global-bar">
            <span class="m-muted">{t('m.army.allTowersPreset')}:</span>
            <div class="m-army-global-btns">
              {applyPresetButtons.map((btn) => (
                <button
                  type="button"
                  key={btn.preset}
                  class="m-chip-btn"
                  data-testid={btn.testId}
                  disabled={army.towers.length === 0}
                  onClick={() => store.commands.applyAllTowersFill(btn.preset)}
                >
                  {btn.label}
                </button>
              ))}
              {army.recallableWoundedCount > 0 && (
                <button
                  type="button"
                  class="m-chip-btn is-wounded"
                  data-testid="btn-recall-wounded"
                  onClick={() => store.commands.recallWoundedToCastle()}
                >
                  ♥ {t('m.army.recallWounded')} ({army.recallableWoundedCount})
                </button>
              )}
            </div>
          </div>

          <div class="m-army-tower-list" data-testid="army-towers-list">
            {army.towers.length === 0 ? (
              <div class="m-vein-hint">{t('m.toast.noTower')}</div>
            ) : (
              army.towers.map((tw) => {
                const isComplete = tw.constructionProgress >= 1.0;
                const togglePreset: TowerFillPreset = tw.isFull ? 'minimal' : 'full';
                const nextTarget = getDesiredForTowerPreset(tw.kind, togglePreset);
                const enRouteTotal = tw.enRouteSwordsmen + tw.enRouteBowmen;
                return (
                  <div
                    class={`m-army-tower-card ${tw.isUnderstaffed ? 'is-alert' : ''}`}
                    key={tw.index}
                    data-testid={`army-tower-card-${tw.index}`}
                  >
                    <div class="m-army-tower-info">
                      <div class="m-army-tower-title">
                        <span>🗼 {tBuildingName(tw.kind, locale, state.nation)}</span>
                        <small class="m-muted">#{tw.index}</small>
                        {tw.isUnderstaffed && <span class="m-tower-warn-pill">⚠️</span>}
                        {tw.woundedCount > 0 && (
                          <span class="m-med-need-pill">♥ {tw.woundedCount}</span>
                        )}
                      </div>
                      <div class="m-army-tower-sub">
                        {!isComplete ? (
                          <span class="m-muted">
                            🔨 {Math.round(tw.constructionProgress * 100)}%
                          </span>
                        ) : (
                          <>
                            <span>
                              ⚔️ {tw.garrisonSwordsmen}/{tw.maxSwordsmen}
                            </span>
                            <span>
                              🏹 {tw.garrisonBowmen}/{tw.maxBowmen}
                            </span>
                            <span class="m-muted">
                              ({t('m.army.targetShort')} {tw.desiredSwordsmen}/{tw.desiredBowmen})
                            </span>
                            {enRouteTotal > 0 && (
                              <span class="m-enroute-pill">+{enRouteTotal}</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    <div class="m-army-tower-actions">
                      {isComplete && (
                        <button
                          type="button"
                          class="m-chip-btn"
                          data-testid={`btn-army-tower-toggle-${tw.index}`}
                          onClick={() =>
                            store.commands.setTowerGarrisonTargetFor(
                              tw.index,
                              nextTarget.swordsmen,
                              nextTarget.bowmen,
                            )
                          }
                        >
                          {tw.isFull ? t('m.army.fillMinimal') : t('m.army.fillFull')}
                        </button>
                      )}
                      <button
                        type="button"
                        class="m-chip-btn active"
                        data-testid={`btn-army-tower-focus-${tw.index}`}
                        onClick={() => store.commands.focusBuilding(tw.index)}
                      >
                        {t('m.army.focusOne')}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {subTab === 'doctrine' && (
        <div class="m-army-doctrine-list">
          <div class="m-army-doctrine-card">
            <div class="m-soldier-section-title">{t('m.army.staffingOrderTitle')}</div>
            <div class="m-seg-group m-army-seg-group">
              <button
                type="button"
                class={`m-seg-btn ${army.doctrine.staffingOrder === 'strongest' ? 'active' : ''}`}
                data-testid="btn-doctrine-order-strongest"
                aria-pressed={army.doctrine.staffingOrder === 'strongest'}
                onClick={() => store.commands.setMilitaryDoctrine({ staffingOrder: 'strongest' })}
              >
                ⭐ {t('m.army.orderStrongest')}
              </button>
              <button
                type="button"
                class={`m-seg-btn ${army.doctrine.staffingOrder === 'weakest' ? 'active' : ''}`}
                data-testid="btn-doctrine-order-weakest"
                aria-pressed={army.doctrine.staffingOrder === 'weakest'}
                onClick={() => store.commands.setMilitaryDoctrine({ staffingOrder: 'weakest' })}
              >
                🛡 {t('m.army.orderWeakest')}
              </button>
            </div>
            <div class="m-vein-hint">{t('m.army.staffingOrderHint')}</div>
          </div>

          <div class="m-army-doctrine-card">
            <div class="m-soldier-section-title">{t('m.army.defaultFillTitle')}</div>
            <div class="m-seg-group m-army-seg-group">
              {(['minimal', 'balanced', 'full'] as const).map((preset) => (
                <button
                  type="button"
                  key={preset}
                  class={`m-seg-btn ${army.doctrine.defaultTowerFill === preset ? 'active' : ''}`}
                  data-testid={`btn-doctrine-fill-${preset}`}
                  aria-pressed={army.doctrine.defaultTowerFill === preset}
                  onClick={() => store.commands.setMilitaryDoctrine({ defaultTowerFill: preset })}
                >
                  {preset === 'minimal'
                    ? t('m.army.fillMinimal')
                    : preset === 'balanced'
                      ? t('m.army.fillBalanced')
                      : t('m.army.fillFull')}
                </button>
              ))}
            </div>
            <div class="m-vein-hint">{t('m.army.defaultFillHint')}</div>
          </div>

          <div class="m-army-doctrine-card">
            <div class="m-drawer-row" style={{ marginBottom: '4px' }}>
              <span class="m-soldier-section-title">
                <ResourceIcon resource={medicineRes} size={15} /> {t('m.army.medicineStatusTitle')}
              </span>
              <span class="m-status-pill">
                {tResourceName(medicineRes, locale)}: {state.resources[medicineRes] ?? 0}
              </span>
            </div>
            <div class="m-vein-hint" style={{ marginBottom: '6px' }}>
              {t('m.army.woundedSummary', {
                total: army.woundedTotal,
                towers: army.woundedInTowers,
              })}
            </div>
            <button
              type="button"
              class="m-action-btn"
              data-testid="btn-doctrine-recall-wounded"
              disabled={army.recallableWoundedCount === 0}
              onClick={() => store.commands.recallWoundedToCastle()}
            >
              ♥ {t('m.army.recallWounded')} ({army.recallableWoundedCount})
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

import { useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import {
  SPEAKER_KEY_BY_ID,
  type CampaignSpeakerId,
} from '../game/CampaignMissions';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName } from '../i18n/gameNames';
import type { TranslationKey } from '../i18n/translations';
import { CloseIcon } from './MenuIcons';

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const SPEAKER_ICON: Record<CampaignSpeakerId, string> = {
  octavius: '⚔️',
  livia: '🔨',
  marcus: '🧭',
  bjorn: '🛡️',
};

export function CampaignDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [subTab, setSubTab] = useState<'current' | 'log'>('current');
  const c = state.campaign;
  if (!c) return null;

  const isEnemyHeld = c.gateOwnerId !== 0 && !c.gateCaptured && c.gateOwnerId !== state.localPlayerId;
  const currentStageEntry =
    c.chronicleEntries.find((e) => !e.isDiscoveryEvent && e.stageNumber === c.stageIndex + 1) ?? null;
  const reversedLog = [...c.chronicleEntries].reverse();
  const unlockedNames = currentStageEntry
    ? [
        ...currentStageEntry.newlyUnlocked.map((kind) => tBuildingName(kind, locale)),
        ...(currentStageEntry.unlocksDecorations ? [t('m.build.tab.decor')] : []),
      ]
    : [];

  return (
    <section
      class="m-drawer m-campaign-drawer"
      data-testid="campaign-hud"
      data-drawer="campaign"
    >
      <div class="m-campaign-drawer-head">
        <div class="m-campaign-head-info">
          <span class="m-campaign-badge">
            {t('m.campaign.chapterLabel', { n: c.missionOrder })}
            {c.stageCount > 1 ? ` · ${c.stageIndex + 1}/${c.stageCount}` : ''}
          </span>
          <strong class="m-campaign-chapter-title">{t(c.titleKey as TranslationKey)}</strong>
        </div>
        <div class="m-campaign-head-actions">
          <button
            type="button"
            class={`m-gate-btn ${c.gateCaptured ? 'gold' : isEnemyHeld ? 'enemy' : ''}`}
            data-testid="btn-focus-gate"
            onClick={() => {
              store.commands.focusTile(c.gateX, c.gateY);
              store.update({ activeTab: 'none' });
            }}
            title={t('m.campaign.jumpGate')}
          >
            ⛩️ {t('m.campaign.jumpGate')}
          </button>
          <button
            type="button"
            class="m-icon-close-btn"
            data-testid="btn-close-campaign"
            aria-label={t('m.pause.resume')}
            onClick={() => store.update({ activeTab: 'none' })}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </div>

      <div class="m-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'current'}
          class={`m-pill-tab ${subTab === 'current' ? 'active' : ''}`}
          data-testid="campaign-tab-current"
          onClick={() => setSubTab('current')}
        >
          {t('m.campaign.tabCurrent')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'log'}
          class={`m-pill-tab ${subTab === 'log' ? 'active' : ''}`}
          data-testid="campaign-tab-log"
          onClick={() => setSubTab('log')}
        >
          {t('m.campaign.tabLog')} ({c.chronicleEntries.length})
        </button>
      </div>

      {subTab === 'current' ? (
        <div class="m-campaign-body">
          <article
            class={`m-campaign-story-card speaker-${c.speakerId}`}
            data-testid="campaign-story"
          >
            <div class="m-campaign-eyebrow">
              <span class="m-speaker-badge">
                {SPEAKER_ICON[c.speakerId]} {t(c.speakerKey as TranslationKey)}
              </span>
              <span>· {t('m.campaign.entryLabel', { n: c.stageIndex + 1 })}</span>
            </div>
            <h3 class="m-campaign-story-title" data-testid="campaign-stage-title">
              {t(c.stageTitleKey as TranslationKey)}
            </h3>
            <p class="m-campaign-story-text">{t(c.storyKey as TranslationKey)}</p>
          </article>

          <div class="m-campaign-dir-bar" data-testid="campaign-direction">
            <span class="m-campaign-dir-text">
              🧭 <b>{t('m.campaign.directionLabel')}:</b> {t(c.directionKey as TranslationKey)}
            </span>
            <span class={`m-campaign-dist-pill ${c.gateCaptured ? 'done' : ''}`}>
              {c.gateCaptured
                ? t('m.campaign.gateClaimedShort')
                : t('m.campaign.gateDist', { tiles: c.gateDistanceTiles })}
            </span>
          </div>

          <div class="m-campaign-hint">{t(c.hintKey as TranslationKey)}</div>

          <div class="m-campaign-objs">
            {c.objectives.map((obj) =>
              !obj.done && obj.focusTarget ? (
                <button
                  type="button"
                  key={obj.id}
                  class="m-obj-pill is-clickable"
                  data-testid={`campaign-obj-${obj.id}`}
                  title={t('m.campaign.focusObjectiveTitle')}
                  onClick={() => store.commands.focusCampaignObjective(obj.focusTarget!)}
                >
                  ○ {t(obj.labelKey as TranslationKey)}{' '}
                  <b>
                    {obj.current}/{obj.target}
                  </b>
                  <span class="m-obj-jump" aria-hidden="true">⌖</span>
                </button>
              ) : (
                <span
                  key={obj.id}
                  class={`m-obj-pill ${obj.done ? 'done' : ''}`}
                  data-testid={`campaign-obj-${obj.id}`}
                >
                  {obj.done ? '✓' : '○'} {t(obj.labelKey as TranslationKey)}{' '}
                  <b>
                    {obj.current}/{obj.target}
                  </b>
                </span>
              ),
            )}
          </div>

          {unlockedNames.length > 0 && (
            <div class="m-campaign-unlocks" data-testid="campaign-unlocks">
              <span class="m-campaign-unlocks-lbl">🔓 {t('m.campaign.unlockedInStage')}:</span>
              <span class="m-campaign-unlocks-list">{unlockedNames.join(' · ')}</span>
            </div>
          )}

          <button
            type="button"
            class="m-cta-btn m-campaign-go-btn"
            data-testid="btn-campaign-go"
            onClick={() => store.update({ activeTab: 'none' })}
          >
            {t('m.campaign.goCta')}
          </button>
        </div>
      ) : (
        <div class="m-campaign-log" data-testid="campaign-chronicle-log">
          {reversedLog.map((entry) => {
            const entryKey = entry.eventId ?? `stage-${entry.stageNumber}`;
            const testId = entry.isDiscoveryEvent
              ? `campaign-log-event-${entry.eventId}`
              : `campaign-log-entry-${entry.stageNumber}`;
            return (
              <article
                key={entryKey}
                class={`m-campaign-log-entry speaker-${entry.speakerId} ${entry.completed ? 'completed' : 'current'} ${entry.isDiscoveryEvent ? 'is-discovery' : ''}`}
                data-testid={testId}
              >
                <div class="m-campaign-log-head">
                  <span class="m-chapter-seal" aria-hidden="true">
                    {entry.isDiscoveryEvent
                      ? '✦'
                      : (ROMAN_NUMERALS[entry.stageNumber - 1] ?? String(entry.stageNumber))}
                  </span>
                  <div class="m-log-head-titles">
                    <b>{t(entry.titleKey as TranslationKey)}</b>
                    <small class="m-log-speaker">
                      {SPEAKER_ICON[entry.speakerId]} {t(SPEAKER_KEY_BY_ID[entry.speakerId] as TranslationKey)}
                    </small>
                  </div>
                  <span class={`m-obj-pill ${entry.completed ? 'done' : ''}`}>
                    {entry.completed ? '✓' : '●'}
                  </span>
                </div>
                <p class="m-campaign-story-text">{t(entry.storyKey as TranslationKey)}</p>
                <div class="m-campaign-log-dir">
                  🧭 {t(entry.directionKey as TranslationKey)}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

import { type JSX } from 'preact';
import { BottomTab, GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';
import {
  ArmySwordIcon,
  BuildHammerIcon,
  ChronicleScrollIcon,
  CompassMapIcon,
  GoodsCrateIcon,
  SettlersGroupIcon,
} from './MenuIcons';

interface DockTab {
  id: Exclude<BottomTab, 'none'>;
  renderIcon: () => JSX.Element;
  labelKey: TranslationKey;
}

const TABS: DockTab[] = [
  { id: 'build', renderIcon: () => <BuildHammerIcon size={20} />, labelKey: 'm.dock.build' },
  { id: 'settlers', renderIcon: () => <SettlersGroupIcon size={20} />, labelKey: 'm.dock.settlers' },
  { id: 'economy', renderIcon: () => <GoodsCrateIcon size={20} />, labelKey: 'm.dock.economy' },
  { id: 'army', renderIcon: () => <ArmySwordIcon size={20} />, labelKey: 'm.dock.army' },
  { id: 'map', renderIcon: () => <CompassMapIcon size={20} />, labelKey: 'm.dock.map' },
];

const CAMPAIGN_TAB: DockTab = {
  id: 'campaign',
  renderIcon: () => <ChronicleScrollIcon size={20} />,
  labelKey: 'm.dock.campaign',
};

export function BottomDock({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { t } = useTranslation();
  const hasCampaign = state.campaign !== null;
  const tabs = hasCampaign ? [...TABS, CAMPAIGN_TAB] : TABS;

  const toggleTab = (tab: Exclude<BottomTab, 'none'>) => {
    const next = state.activeTab === tab ? 'none' : tab;
    if (next !== 'none') {
      store.commands.cancelModes();
    }
    if (next === 'map') {
      store.commands.clearUnreadChat();
    }
    if (next === 'campaign') {
      store.update({ activeTab: 'campaign', campaignUnreadCount: 0 });
      return;
    }
    store.update({ activeTab: next });
  };

  return (
    <nav
      class={`m-bottom-dock ${hasCampaign ? 'has-campaign' : ''}`}
      aria-label={t('m.dock.ariaLabel')}
    >
      {tabs.map((tab) => {
        const active = state.activeTab === tab.id;
        let badge: string | null = null;
        let isUnread = false;
        if (tab.id === 'settlers') badge = String(state.army.freeSettlers);
        if (tab.id === 'army' && state.army.totalSoldiers > 0) badge = String(state.army.totalSoldiers);
        if (tab.id === 'map') {
          const mapCount = state.alerts.length + state.mpUnreadChat;
          if (mapCount > 0) badge = String(mapCount);
        }
        if (tab.id === 'campaign' && state.campaign) {
          if (state.campaignUnreadCount > 0) {
            badge = '!';
            isUnread = true;
          } else if (state.campaign.stageCount > 1) {
            badge = `${state.campaign.stageIndex + 1}/${state.campaign.stageCount}`;
          }
        }

        return (
          <button
            type="button"
            key={tab.id}
            class={`m-dock-btn ${active ? 'active' : ''}`}
            data-testid={`dock-${tab.id}`}
            onClick={() => toggleTab(tab.id)}
          >
            <span class="m-dock-icon">{tab.renderIcon()}</span>
            <span class="m-dock-label">{t(tab.labelKey)}</span>
            {badge && (
              <span class={`m-dock-badge ${isUnread ? 'is-unread' : ''}`}>{badge}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

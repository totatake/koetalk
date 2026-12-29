import { useState } from 'react';
import type { PronunciationHotspot } from './core/analytics/analytics';
import { countDuePhrases } from './core/phrasebook/phrasebook';
import type { Scenario } from './core/types';
import { BottomNav, type NavTab } from './ui/components/BottomNav';
import { SentenceTutorSheet } from './ui/components/SentenceTutorSheet';
import { AppProvider } from './ui/context/AppContext';
import { useApp } from './ui/context/appContextStore';
import { CompressedSpeakingScreen } from './ui/screens/CompressedSpeakingScreen';
import { ContentMaintenanceScreen } from './ui/screens/ContentMaintenanceScreen';
import { HistoryScreen } from './ui/screens/HistoryScreen';
import { HomeScreen } from './ui/screens/HomeScreen';
import { PhrasebookScreen } from './ui/screens/PhrasebookScreen';
import { PhraseRelayScreen } from './ui/screens/PhraseRelayScreen';
import { PronunciationDrillScreen } from './ui/screens/PronunciationDrillScreen';
import { QuickReactionScreen } from './ui/screens/QuickReactionScreen';
import { ReviewScreen } from './ui/screens/ReviewScreen';
import { RoleplayScreen } from './ui/screens/RoleplayScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { WarmupScreen } from './ui/screens/WarmupScreen';

type ActiveView =
  | { kind: 'tab'; tab: NavTab }
  | { kind: 'warmup'; scenario: Scenario }
  | { kind: 'roleplay'; scenario: Scenario }
  | { kind: 'review' }
  | { kind: 'pronunciation_drill'; hotspot: PronunciationHotspot }
  | { kind: 'phrase_relay' }
  | { kind: 'quick_reaction' }
  | { kind: 'compressed_speaking' }
  | {
      kind: 'maintenance';
      initialTab: 'phrases' | 'scenarios';
      returnTo: NavTab;
      focusScenarioId?: string;
    };

function AppShell() {
  const { phrases, isReady, tutorTarget, closeSentenceTutor } = useApp();
  const [view, setView] = useState<ActiveView>({ kind: 'tab', tab: 'home' });

  const navigate = (next: ActiveView) => {
    closeSentenceTutor();
    setView(next);
  };

  const dueCount = countDuePhrases(phrases);

  if (!isReady) {
    return (
      <div className="app-outer">
        <div className="app-frame" style={{ alignItems: 'center', justifyContent: 'center' }}>
          <img
            src="./icons/icon-192.png"
            alt="LingoPace"
            width={56}
            height={56}
            style={{ borderRadius: 16, boxShadow: 'var(--shadow-sm)' }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app-outer">
      <div className="app-frame">
        {view.kind === 'tab' && view.tab === 'home' && (
          <HomeScreen
            onStartWarmup={(scenario) => navigate({ kind: 'warmup', scenario })}
            onStartRoleplayDirect={(scenario) => navigate({ kind: 'roleplay', scenario })}
            onStartReview={() => navigate({ kind: 'review' })}
            onOpenSettings={() => navigate({ kind: 'tab', tab: 'settings' })}
            onStartQuickReaction={() => navigate({ kind: 'quick_reaction' })}
            onStartCompressedSpeaking={() => navigate({ kind: 'compressed_speaking' })}
            onOpenMaintenance={(tab, focusScenarioId) =>
              navigate({
                kind: 'maintenance',
                initialTab: tab ?? 'scenarios',
                returnTo: 'home',
                focusScenarioId,
              })
            }
          />
        )}

        {view.kind === 'tab' && view.tab === 'phrases' && (
          <PhrasebookScreen
            onStartReview={() => navigate({ kind: 'review' })}
            onStartRelay={() => navigate({ kind: 'phrase_relay' })}
            onOpenMaintenance={() =>
              navigate({ kind: 'maintenance', initialTab: 'phrases', returnTo: 'phrases' })
            }
          />
        )}

        {view.kind === 'tab' && view.tab === 'history' && (
          <HistoryScreen
            onStartReview={() => navigate({ kind: 'review' })}
            onStartPronunciationDrill={(hotspot) =>
              navigate({ kind: 'pronunciation_drill', hotspot })
            }
            onStartScenarioWarmup={(scenario) => navigate({ kind: 'warmup', scenario })}
          />
        )}

        {view.kind === 'tab' && view.tab === 'settings' && (
          <SettingsScreen
            onOpenMaintenance={() =>
              navigate({ kind: 'maintenance', initialTab: 'phrases', returnTo: 'settings' })
            }
          />
        )}

        {view.kind === 'maintenance' && (
          <ContentMaintenanceScreen
            initialTab={view.initialTab}
            focusScenarioId={view.focusScenarioId}
            onBack={() => navigate({ kind: 'tab', tab: view.returnTo })}
            onOpenSettings={() => navigate({ kind: 'tab', tab: 'settings' })}
          />
        )}

        {view.kind === 'warmup' && (
          <WarmupScreen
            scenario={view.scenario}
            onBack={() => navigate({ kind: 'tab', tab: 'home' })}
            onComplete={() => navigate({ kind: 'roleplay', scenario: view.scenario })}
          />
        )}

        {view.kind === 'roleplay' && (
          <RoleplayScreen
            scenario={view.scenario}
            onExitHome={() => navigate({ kind: 'tab', tab: 'home' })}
            onGoToReview={() => navigate({ kind: 'review' })}
          />
        )}

        {view.kind === 'review' && (
          <ReviewScreen
            onBack={() => navigate({ kind: 'tab', tab: 'home' })}
            onStartScenario={() => navigate({ kind: 'tab', tab: 'home' })}
          />
        )}

        {view.kind === 'pronunciation_drill' && (
          <PronunciationDrillScreen
            hotspot={view.hotspot}
            onBack={() => navigate({ kind: 'tab', tab: 'history' })}
          />
        )}

        {view.kind === 'phrase_relay' && (
          <PhraseRelayScreen onBack={() => navigate({ kind: 'tab', tab: 'phrases' })} />
        )}

        {view.kind === 'quick_reaction' && (
          <QuickReactionScreen onBack={() => navigate({ kind: 'tab', tab: 'home' })} />
        )}

        {view.kind === 'compressed_speaking' && (
          <CompressedSpeakingScreen onBack={() => navigate({ kind: 'tab', tab: 'home' })} />
        )}

        {view.kind === 'tab' && (
          <BottomNav
            activeTab={view.tab}
            dueCount={dueCount}
            onSelect={(tab) => navigate({ kind: 'tab', tab })}
          />
        )}

        {tutorTarget && (
          <SentenceTutorSheet
            key={`${tutorTarget.english}::${tutorTarget.contextJa ?? ''}`}
            target={tutorTarget}
            onClose={closeSentenceTutor}
          />
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

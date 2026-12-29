import { useState } from 'react';
import type { PronunciationHotspot } from './core/analytics/analytics';
import { countDuePhrases } from './core/phrasebook/phrasebook';
import type { Scenario } from './core/types';
import { BottomNav, type NavTab } from './ui/components/BottomNav';
import { AppProvider } from './ui/context/AppContext';
import { useApp } from './ui/context/appContextStore';
import { CompressedSpeakingScreen } from './ui/screens/CompressedSpeakingScreen';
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
  | { kind: 'compressed_speaking' };

function AppShell() {
  const { phrases, isReady } = useApp();
  const [view, setView] = useState<ActiveView>({ kind: 'tab', tab: 'home' });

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
            onStartWarmup={(scenario) => setView({ kind: 'warmup', scenario })}
            onStartRoleplayDirect={(scenario) => setView({ kind: 'roleplay', scenario })}
            onStartReview={() => setView({ kind: 'review' })}
            onOpenSettings={() => setView({ kind: 'tab', tab: 'settings' })}
            onStartQuickReaction={() => setView({ kind: 'quick_reaction' })}
            onStartCompressedSpeaking={() => setView({ kind: 'compressed_speaking' })}
          />
        )}

        {view.kind === 'tab' && view.tab === 'phrases' && (
          <PhrasebookScreen
            onStartReview={() => setView({ kind: 'review' })}
            onStartRelay={() => setView({ kind: 'phrase_relay' })}
          />
        )}

        {view.kind === 'tab' && view.tab === 'history' && (
          <HistoryScreen
            onStartReview={() => setView({ kind: 'review' })}
            onStartPronunciationDrill={(hotspot) =>
              setView({ kind: 'pronunciation_drill', hotspot })
            }
            onStartScenarioWarmup={(scenario) => setView({ kind: 'warmup', scenario })}
          />
        )}

        {view.kind === 'tab' && view.tab === 'settings' && <SettingsScreen />}

        {view.kind === 'warmup' && (
          <WarmupScreen
            scenario={view.scenario}
            onBack={() => setView({ kind: 'tab', tab: 'home' })}
            onComplete={() => setView({ kind: 'roleplay', scenario: view.scenario })}
          />
        )}

        {view.kind === 'roleplay' && (
          <RoleplayScreen
            scenario={view.scenario}
            onExitHome={() => setView({ kind: 'tab', tab: 'home' })}
            onGoToReview={() => setView({ kind: 'review' })}
          />
        )}

        {view.kind === 'review' && (
          <ReviewScreen
            onBack={() => setView({ kind: 'tab', tab: 'home' })}
            onStartScenario={() => setView({ kind: 'tab', tab: 'home' })}
          />
        )}

        {view.kind === 'pronunciation_drill' && (
          <PronunciationDrillScreen
            hotspot={view.hotspot}
            onBack={() => setView({ kind: 'tab', tab: 'history' })}
          />
        )}

        {view.kind === 'phrase_relay' && (
          <PhraseRelayScreen onBack={() => setView({ kind: 'tab', tab: 'phrases' })} />
        )}

        {view.kind === 'quick_reaction' && (
          <QuickReactionScreen onBack={() => setView({ kind: 'tab', tab: 'home' })} />
        )}

        {view.kind === 'compressed_speaking' && (
          <CompressedSpeakingScreen onBack={() => setView({ kind: 'tab', tab: 'home' })} />
        )}

        {view.kind === 'tab' && (
          <BottomNav
            activeTab={view.tab}
            dueCount={dueCount}
            onSelect={(tab) => setView({ kind: 'tab', tab })}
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

import { useMemo, useState } from 'react';
import { getActiveModelId } from '../../core/ai/clientFactory';
import { computeTodayGoalProgress } from '../../core/analytics/calendar';
import { calculateRetrievability } from '../../core/phrasebook/fsrs';
import { countDuePhrases } from '../../core/phrasebook/phrasebook';
import {
  buildScenarioRecommendations,
  pickSmartRandomScenario,
} from '../../core/scenarios/recommendations';
import {
  CATEGORY_LABELS,
  LEVEL_LABELS,
  SCENARIOS,
} from '../../core/scenarios/scenarios';
import {
  buildFallbackCustomScenario,
  CUSTOM_SCENARIO_PRESETS,
} from '../../core/scenarios/scenarioGenerator';
import type { DifficultyLevel, Scenario, ScenarioCategory } from '../../core/types';
import { APP_VERSION, SW_CACHE_VERSION } from '../../core/version';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '../components/Icons';

type HomeScreenProps = {
  onStartWarmup: (scenario: Scenario) => void;
  onStartRoleplayDirect: (scenario: Scenario) => void;
  onStartReview: () => void;
  onOpenSettings: () => void;
  onStartQuickReaction?: () => void;
  onStartCompressedSpeaking?: () => void;
  onOpenMaintenance?: (tab?: 'phrases' | 'scenarios', focusScenarioId?: string) => void;
};

const GOAL_PRESETS = [3, 5, 10, 15];

const CATEGORY_TABS: Array<{ id: ScenarioCategory | 'all' | 'custom'; label: string }> = [
  { id: 'daily', label: CATEGORY_LABELS.daily },
  { id: 'travel', label: CATEGORY_LABELS.travel },
  { id: 'business', label: CATEGORY_LABELS.business },
  { id: 'freetalk', label: CATEGORY_LABELS.freetalk },
  { id: 'all', label: 'すべて' },
];

const LEVEL_TABS: Array<{ id: DifficultyLevel | 'all'; label: string }> = [
  { id: 'all', label: '全レベル' },
  { id: 'beginner', label: LEVEL_LABELS.beginner },
  { id: 'intermediate', label: LEVEL_LABELS.intermediate },
  { id: 'advanced', label: LEVEL_LABELS.advanced },
];

export function HomeScreen({
  onStartWarmup,
  onStartRoleplayDirect,
  onStartReview,
  onOpenSettings,
  onStartQuickReaction,
  onStartCompressedSpeaking,
  onOpenMaintenance,
}: HomeScreenProps) {
  const {
    phrases,
    sessions,
    customScenarios,
    settings,
    isLiveMode,
    providerLabel,
    getAiClient,
    seedSamplePhrases,
    saveCustomScenario,
    removeCustomScenario,
    updateSettings,
    player,
  } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<ScenarioCategory | 'all' | 'custom'>('daily');
  const [selectedLevel, setSelectedLevel] = useState<DifficultyLevel | 'all'>('all');
  const [goalEditorOpen, setGoalEditorOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customLevel, setCustomLevel] = useState<DifficultyLevel>('beginner');
  const [creatingScenario, setCreatingScenario] = useState(false);
  const [creatorError, setCreatorError] = useState<string | null>(null);
  const [createdScenario, setCreatedScenario] = useState<Scenario | null>(null);
  const [now] = useState(() => Date.now());

  const dueCount = countDuePhrases(phrases, now);
  const goalProgress = computeTodayGoalProgress(sessions, phrases, settings.dailyGoalMinutes, now);
  const avgRetentionPct =
    phrases.length > 0
      ? Math.round(
          (phrases.reduce((acc, p) => acc + calculateRetrievability(p, now), 0) / phrases.length) *
            100
        )
      : 0;

  const allScenarios = useMemo(() => [...customScenarios, ...SCENARIOS], [customScenarios]);
  const recommendations = useMemo(
    () =>
      buildScenarioRecommendations({
        scenarios: allScenarios,
        sessions,
        phrases,
        now,
        limit: 2,
      }),
    [allScenarios, sessions, phrases, now]
  );
  const categoryTabs =
    customScenarios.length > 0
      ? [...CATEGORY_TABS, { id: 'custom' as const, label: `自作 (${customScenarios.length})` }]
      : CATEGORY_TABS;

  const filteredScenarios = allScenarios.filter((s) => {
    const matchCategory =
      selectedCategory === 'all' ||
      (selectedCategory === 'custom' ? Boolean(s.isCustom) : s.category === selectedCategory);
    const matchLevel = selectedLevel === 'all' || s.level === selectedLevel;
    return matchCategory && matchLevel;
  });

  const handleRandomPick = () => {
    const pool = filteredScenarios.length > 0 ? filteredScenarios : allScenarios;
    const pick = pickSmartRandomScenario({
      pool,
      sessions,
      phrases,
      now,
    });
    if (!pick) return;
    player.unlock?.();
    onStartWarmup(pick);
  };

  const handleGenerateCustomScenario = async () => {
    const cleaned = customPrompt.trim();
    if (!cleaned || creatingScenario) {
      setCreatorError('練習したい場面を1行で入力してください。');
      return;
    }
    setCreatorError(null);
    setCreatingScenario(true);
    setCreatedScenario(null);
    try {
      const client = getAiClient();
      const generated = client.generateScenario
        ? await client.generateScenario({ promptJa: cleaned, level: customLevel })
        : buildFallbackCustomScenario({ promptJa: cleaned, level: customLevel });
      const stamped: Scenario = {
        ...generated,
        createdByModel: getActiveModelId(settings),
      };
      await saveCustomScenario(stamped);
      setCreatedScenario(stamped);
      setCustomPrompt('');
      setSelectedCategory('custom');
      setSelectedLevel('all');
    } catch (err) {
      setCreatorError(
        err instanceof Error ? err.message : 'シーンを作成できませんでした。もう一度お試しください。'
      );
    } finally {
      setCreatingScenario(false);
    }
  };

  const handleSeedAndReview = async () => {
    player.unlock?.();
    await seedSamplePhrases();
    onStartReview();
  };

  return (
    <main className="screen-scroll screen-scroll--with-nav">
      <header className="home-header">
        <div>
          <div className="brand-mark">
            <img
              src="./icons/icon-192.png"
              alt=""
              className="brand-mark__icon"
              width={34}
              height={34}
            />
            <h1 className="home-title">LingoPace</h1>
            <span
              id="app-version-badge"
              className="version-badge"
              title={`LingoPace v${APP_VERSION} (キャッシュ ${SW_CACHE_VERSION})`}
            >
              v{APP_VERSION}
            </span>
          </div>
          <p className="home-subtitle">声に出すだけで続く、3ステップAI英会話</p>
        </div>

        <button
          id="home-mode-pill"
          type="button"
          className={`mode-tag ${isLiveMode ? 'mode-tag--live' : 'mode-tag--demo'}`}
          onClick={onOpenSettings}
          title="AI接続設定を開く"
        >
          <span aria-hidden="true">●</span>
          {providerLabel}
        </button>
      </header>

      {/* In-App Daily Goal Tracker */}
      <section className="goal-card" aria-label="今日の学習目標">
        <div className="row-between" style={{ gap: 8 }}>
          <div className="goal-card__heading">
            {goalProgress.achieved ? (
              <span className="goal-badge goal-badge--done">
                <CheckIcon size={12} />
                目標達成！
              </span>
            ) : (
              <span className="goal-badge">
                <ClockIcon size={12} />
                目標 {settings.reminderTime}
              </span>
            )}
            <strong className="goal-card__text">
              今日の学習 {goalProgress.todayMinutes} / {goalProgress.goalMinutes} 分
            </strong>
          </div>
          <button
            id="home-goal-toggle-btn"
            type="button"
            className="btn-text"
            aria-expanded={goalEditorOpen}
            onClick={() => setGoalEditorOpen((open) => !open)}
            style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}
          >
            {goalEditorOpen ? '閉じる' : '目標変更'}
          </button>
        </div>

        <div className="goal-progress-track" role="progressbar" aria-valuenow={goalProgress.progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div
            className={`goal-progress-fill ${goalProgress.achieved ? 'goal-progress-fill--done' : ''}`}
            style={{ width: `${goalProgress.progressPct}%` }}
          />
        </div>

        {goalEditorOpen && (
          <div className="goal-editor">
            <div className="segmented-control segmented-control--4">
              {GOAL_PRESETS.map((mins) => (
                <button
                  key={mins}
                  id={`home-goal-preset-${mins}`}
                  type="button"
                  className={`segmented-control__item ${
                    settings.dailyGoalMinutes === mins ? 'segmented-control__item--active' : ''
                  }`}
                  onClick={() => void updateSettings({ dailyGoalMinutes: mins })}
                >
                  {mins}分
                </button>
              ))}
            </div>
            <div className="row-between" style={{ gap: 8 }}>
              <label htmlFor="home-goal-time" className="field-label" style={{ margin: 0 }}>
                目標学習時刻（アプリ内目安）
              </label>
              <input
                id="home-goal-time"
                type="time"
                className="field-input"
                style={{ width: 'auto', minHeight: 34, padding: '4px 10px' }}
                value={settings.reminderTime}
                onChange={(e) => void updateSettings({ reminderTime: e.target.value })}
              />
            </div>
          </div>
        )}
      </section>

      {/* Step 3 Quick Review Launch Card */}
      {phrases.length > 0 ? (
        <section className="review-hero" aria-label="3分復習">
          <div className="review-hero__top">
            <div>
              <p className="review-hero__eyebrow">
                STEP 3 · FSRS 3分復習 · 平均保持率 {avgRetentionPct}%
              </p>
              <h2 className="review-hero__title">
                {dueCount > 0 ? '忘れそうな表現を瞬発リトライ' : 'フレーズのおさらいテスト'}
              </h2>
              <p className="review-hero__desc">
                {dueCount > 0
                  ? `記憶保持率が下がった表現から${Math.min(3, dueCount)}問を優先出題します。`
                  : '今日の復習は完了済み！好きなときに3問リトライできます。'}
              </p>
            </div>
            <div className="review-hero__count" aria-hidden="true">
              <strong>{Math.min(3, dueCount > 0 ? dueCount : phrases.length)}</strong>
              <span>問だけ</span>
            </div>
          </div>
          <button
            id="home-start-review-btn"
            type="button"
            className="btn-primary"
            onClick={() => {
              player.unlock?.();
              onStartReview();
            }}
          >
            <SparklesIcon size={17} />
            3分復習をはじめる
          </button>
        </section>
      ) : (
        <section className="review-hero review-hero--sage" aria-label="3分復習の体験">
          <div>
            <p className="review-hero__eyebrow">STEP 3 · FSRS 科学的復習</p>
            <h2 className="review-hero__title">日本語ヘルプは自動でフレーズ帳へ</h2>
            <p className="review-hero__desc">
              会話中に詰まった表現が自動でたまり、忘却曲線から最適なタイミングで3問復習できます。
            </p>
          </div>
          <button
            id="home-seed-review-btn"
            type="button"
            className="btn-sage"
            style={{ width: '100%' }}
            onClick={() => void handleSeedAndReview()}
          >
            <SparklesIcon size={16} />
            サンプル3問で3分復習を試す
          </button>
        </section>
      )}

      {(onStartQuickReaction || onStartCompressedSpeaking) && (
        <section
          id="home-spontaneity-strip"
          className="spontaneity-strip"
          aria-label="瞬発力トレーニング"
        >
          <p className="spontaneity-strip__title">
            <SparklesIcon size={13} style={{ color: 'var(--accent-coral)' }} />
            瞬発力トレーニング · 1〜2分
          </p>
          <div className="spontaneity-strip__grid">
            {onStartQuickReaction && (
              <button
                id="home-quick-reaction-btn"
                type="button"
                className="spontaneity-btn"
                onClick={() => {
                  player.unlock?.();
                  onStartQuickReaction();
                }}
              >
                <strong>英語3秒リアクション</strong>
                <span>字幕なし5連発・反射トレ</span>
              </button>
            )}
            {onStartCompressedSpeaking && (
              <button
                id="home-compressed-speaking-btn"
                type="button"
                className="spontaneity-btn"
                onClick={() => {
                  player.unlock?.();
                  onStartCompressedSpeaking();
                }}
              >
                <strong>45→30→20秒トーク</strong>
                <span>3周圧縮で流暢さ強化</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Scenario Selector */}
      <section aria-label="シチュエーション選択">
        <div className="section-header" style={{ gap: 8 }}>
          <h2 className="section-title">シチュエーションを選ぶ</h2>
          <button
            id="custom-scenario-toggle-btn"
            type="button"
            className="custom-creator-toggle"
            aria-expanded={creatorOpen}
            onClick={() => setCreatorOpen((open) => !open)}
          >
            {creatorOpen ? <XIcon size={12} /> : <SparklesIcon size={12} />}
            {creatorOpen ? '閉じる' : '＋ 自分専用シーン'}
          </button>
        </div>

        {creatorOpen && (
          <div id="custom-scenario-creator" className="custom-creator-card">
            <div>
              <label htmlFor="custom-scenario-input" className="field-label" style={{ marginBottom: 4 }}>
                練習したい場面を日本語1行で入力
              </label>
              <input
                id="custom-scenario-input"
                type="text"
                className="field-input"
                placeholder="例：来週の会議で納期を2日延ばしてほしいと伝える"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                disabled={creatingScenario}
              />
            </div>

            <div className="custom-preset-row" aria-label="入力例">
              {CUSTOM_SCENARIO_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="custom-preset-chip"
                  disabled={creatingScenario}
                  onClick={() => {
                    setCustomPrompt(preset.promptJa);
                    setCustomLevel(preset.level);
                    setCreatorError(null);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="segmented-control" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {(['beginner', 'intermediate', 'advanced'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`segmented-control__item ${
                    customLevel === lvl ? 'segmented-control__item--active' : ''
                  }`}
                  onClick={() => setCustomLevel(lvl)}
                >
                  {LEVEL_LABELS[lvl]}
                </button>
              ))}
            </div>

            {creatorError && <div className="alert-box alert-box--err">{creatorError}</div>}

            <button
              id="custom-scenario-generate-btn"
              type="button"
              className="btn-sage"
              style={{ width: '100%' }}
              disabled={creatingScenario}
              onClick={() => void handleGenerateCustomScenario()}
            >
              <SparklesIcon size={15} />
              {creatingScenario ? '作成中...' : '10秒でシーンを作成'}
            </button>

            {createdScenario && (
              <div id="custom-scenario-created" className="custom-created-banner" role="status">
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--coach-ink)' }}>
                  作成完了：「{createdScenario.titleJa}」
                </div>
                <div className="row-between" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => {
                      player.unlock?.();
                      onStartRoleplayDirect(createdScenario);
                    }}
                  >
                    すぐ会話する
                  </button>
                  <button
                    type="button"
                    className="scenario-card__start"
                    onClick={() => {
                      player.unlock?.();
                      onStartWarmup(createdScenario);
                    }}
                  >
                    ウォームアップから
                    <ChevronRightIcon size={15} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {recommendations.length > 0 && (
          <div id="home-recommendations" className="recommend-block" aria-label="今日のおすすめ">
            <p className="recommend-block__title">
              <SparklesIcon size={13} style={{ color: 'var(--accent-coral)' }} />
              今日のおすすめ
            </p>
            <div className="recommend-grid">
              {recommendations.map((rec, idx) => (
                <article key={rec.scenario.id} className="recommend-card">
                  <div className="recommend-card__meta">
                    <span className={`recommend-badge recommend-badge--${rec.reasonKind}`}>
                      {rec.badgeLabelJa}
                    </span>
                    <span className={`level-badge level-badge--${rec.scenario.level}`}>
                      {LEVEL_LABELS[rec.scenario.level]}
                    </span>
                    <span className="level-badge">{CATEGORY_LABELS[rec.scenario.category]}</span>
                  </div>
                  <h3 className="recommend-card__title">{rec.scenario.titleJa}</h3>
                  <p className="recommend-card__reason">{rec.reasonJa}</p>
                  <div className="recommend-card__actions">
                    <button
                      type="button"
                      className="btn-text"
                      style={{ fontSize: 12.5, padding: '4px 8px' }}
                      onClick={() => {
                        player.unlock?.();
                        onStartRoleplayDirect(rec.scenario);
                      }}
                    >
                      すぐ会話
                    </button>
                    <button
                      id={`recommend-start-${idx}`}
                      type="button"
                      className="hotspot-drill-btn"
                      onClick={() => {
                        player.unlock?.();
                        onStartWarmup(rec.scenario);
                      }}
                    >
                      練習する
                      <ChevronRightIcon size={13} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        <div className="chip-tabs" role="tablist" aria-label="カテゴリ">
          {categoryTabs.map((tab) => (
            <button
              key={tab.id}
              id={`category-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selectedCategory === tab.id}
              className={`chip-tab ${selectedCategory === tab.id ? 'chip-tab--active' : ''}`}
              onClick={() => setSelectedCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="level-filter-row" aria-label="レベル絞り込み">
          <div className="level-filter-pills" role="group" aria-label="難易度">
            {LEVEL_TABS.map((lvl) => (
              <button
                key={lvl.id}
                id={`level-pill-${lvl.id}`}
                type="button"
                className={`level-pill ${selectedLevel === lvl.id ? 'level-pill--active' : ''}`}
                onClick={() => setSelectedLevel(lvl.id)}
              >
                {lvl.label}
              </button>
            ))}
          </div>

          <button
            id="home-random-scenario-btn"
            type="button"
            className="random-pick-btn"
            onClick={handleRandomPick}
            title="表示中の中からランダムに選んで開始"
          >
            <SparklesIcon size={13} />
            おまかせ
          </button>
        </div>

        {filteredScenarios.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 6 }}>
            <p style={{ fontWeight: 700, color: 'var(--ink-primary)', fontSize: 14 }}>
              この条件のシナリオはまだありません
            </p>
            <p style={{ fontSize: 12.5 }}>
              レベルを「全レベル」に戻すと、このカテゴリの全シーンを表示できます。
            </p>
            <button
              id="reset-level-filter-btn"
              type="button"
              className="btn-secondary"
              onClick={() => setSelectedLevel('all')}
            >
              全レベルを表示する
            </button>
          </div>
        ) : (
          <>
            {selectedCategory === 'custom' && customScenarios.length > 0 && onOpenMaintenance && (
              <div className="custom-maintenance-strip">
                <span>軽いモデルで作ったシーンを強いモデルで見直せます</span>
                <button
                  id="home-custom-maintenance-btn"
                  type="button"
                  className="hotspot-drill-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => onOpenMaintenance('scenarios')}
                >
                  自作シーンをAI校正
                </button>
              </div>
            )}
            <div className="scenario-list">
              {filteredScenarios.map((scenario) => (
                <article key={scenario.id} className="scenario-card">
                  <div className="scenario-card__meta">
                    <span className={`level-badge level-badge--${scenario.level}`}>
                      {LEVEL_LABELS[scenario.level]}
                    </span>
                    <span className="level-badge">{CATEGORY_LABELS[scenario.category]}</span>
                    {scenario.isCustom && <span className="scenario-badge-custom">自作</span>}
                    <span className="scenario-card__time">
                      <ClockIcon size={12} />
                      約{scenario.estimatedMinutes}分
                    </span>
                    {scenario.isCustom && onOpenMaintenance && (
                      <button
                        type="button"
                        data-scenario-polish={scenario.id}
                        className="btn-text"
                        style={{ padding: '2px 6px', fontSize: 11, color: 'var(--coach-ink)' }}
                        onClick={() => onOpenMaintenance('scenarios', scenario.id)}
                      >
                        AI校正
                      </button>
                    )}
                    {scenario.isCustom && (
                      <button
                        type="button"
                        className="btn-text"
                        style={{ padding: 2, color: 'var(--ink-tertiary)' }}
                        aria-label={`「${scenario.titleJa}」を削除`}
                        onClick={() => {
                          void removeCustomScenario(scenario.id);
                          if (createdScenario?.id === scenario.id) {
                            setCreatedScenario(null);
                          }
                        }}
                      >
                        <TrashIcon size={14} />
                      </button>
                    )}
                  </div>

                <h3 className="scenario-card__title">{scenario.titleJa}</h3>
                <p className="scenario-card__en">{scenario.titleEn}</p>
                <p className="scenario-card__desc">{scenario.descriptionJa}</p>

                <div className="scenario-card__actions">
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => {
                      player.unlock?.();
                      onStartRoleplayDirect(scenario);
                    }}
                  >
                    すぐ会話する
                  </button>
                  <button
                    id={`scenario-start-${scenario.id}`}
                    type="button"
                    className="scenario-card__start"
                    onClick={() => {
                      player.unlock?.();
                      onStartWarmup(scenario);
                    }}
                  >
                    ウォームアップから
                    <ChevronRightIcon size={16} />
                  </button>
                </div>
              </article>
            ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

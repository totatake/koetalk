import { useState } from 'react';
import { countDuePhrases } from '../../core/phrasebook/phrasebook';
import {
  CATEGORY_LABELS,
  LEVEL_LABELS,
  SCENARIOS,
} from '../../core/scenarios/scenarios';
import type { DifficultyLevel, Scenario, ScenarioCategory } from '../../core/types';
import { useApp } from '../context/appContextStore';
import { ChevronRightIcon, ClockIcon, SparklesIcon } from '../components/Icons';

type HomeScreenProps = {
  onStartWarmup: (scenario: Scenario) => void;
  onStartRoleplayDirect: (scenario: Scenario) => void;
  onStartReview: () => void;
  onOpenSettings: () => void;
};

const CATEGORY_TABS: Array<{ id: ScenarioCategory | 'all'; label: string }> = [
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
}: HomeScreenProps) {
  const { phrases, isLiveMode, seedSamplePhrases, player } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<ScenarioCategory | 'all'>('daily');
  const [selectedLevel, setSelectedLevel] = useState<DifficultyLevel | 'all'>('all');

  const dueCount = countDuePhrases(phrases);
  const filteredScenarios = SCENARIOS.filter((s) => {
    const matchCategory = selectedCategory === 'all' || s.category === selectedCategory;
    const matchLevel = selectedLevel === 'all' || s.level === selectedLevel;
    return matchCategory && matchLevel;
  });

  const handleRandomPick = () => {
    const pool = filteredScenarios.length > 0 ? filteredScenarios : SCENARIOS;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick) return;
    player.unlock?.();
    onStartWarmup(pick);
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
            <h1 className="home-title">KoeTalk</h1>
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
          {isLiveMode ? 'Gemini接続中' : 'デモモード'}
        </button>
      </header>

      {/* Step 3 Quick Review Launch Card */}
      {phrases.length > 0 ? (
        <section className="review-hero" aria-label="3分復習">
          <div className="review-hero__top">
            <div>
              <p className="review-hero__eyebrow">STEP 3 · 3分復習</p>
              <h2 className="review-hero__title">
                {dueCount > 0 ? '詰まった表現を瞬発リトライ' : 'フレーズのおさらいテスト'}
              </h2>
              <p className="review-hero__desc">
                {dueCount > 0
                  ? `保存した表現から${Math.min(3, dueCount)}問だけ声に出して言い直そう。`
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
            <p className="review-hero__eyebrow">STEP 3 · 詰まった表現だけ復習</p>
            <h2 className="review-hero__title">日本語ヘルプは自動でフレーズ帳へ</h2>
            <p className="review-hero__desc">
              会話中に詰まった表現が自動でたまり、次回は3問だけの復習からスタートできます。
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

      {/* Scenario Selector */}
      <section aria-label="シチュエーション選択">
        <div className="section-header">
          <h2 className="section-title">シチュエーションを選ぶ</h2>
          <span className="section-hint">全{SCENARIOS.length}シーン</span>
        </div>

        <div className="chip-tabs" role="tablist" aria-label="カテゴリ">
          {CATEGORY_TABS.map((tab) => (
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
          <div className="scenario-list">
            {filteredScenarios.map((scenario) => (
              <article key={scenario.id} className="scenario-card">
                <div className="scenario-card__meta">
                  <span className={`level-badge level-badge--${scenario.level}`}>
                    {LEVEL_LABELS[scenario.level]}
                  </span>
                  <span className="level-badge">{CATEGORY_LABELS[scenario.category]}</span>
                  <span className="scenario-card__time">
                    <ClockIcon size={12} />
                    約{scenario.estimatedMinutes}分
                  </span>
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
        )}
      </section>
    </main>
  );
}

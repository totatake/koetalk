import { useMemo, useState } from 'react';
import { getActiveModelId } from '../../core/ai/clientFactory';
import { computeStudyAnalytics, type PronunciationHotspot } from '../../core/analytics/analytics';
import { buildMonthlyStudyCalendar, toLocalDateKey } from '../../core/analytics/calendar';
import {
  buildLocalLearningInsights,
  createPhraseFromInsight,
  selectSessionsForInsights,
  type DerivedRoleplayIdea,
  type ExpressionUpgradeSuggestion,
  type LearningInsightsResult,
} from '../../core/analytics/learningInsights';
import { STARTER_PRONUNCIATION_HOTSPOTS } from '../../core/pronunciation/hotspotDrill';
import { buildFallbackCustomScenario } from '../../core/scenarios/scenarioGenerator';
import { CATEGORY_LABELS, LEVEL_LABELS } from '../../core/scenarios/scenarios';
import type { Scenario } from '../../core/types';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  HelpCircleIcon,
  SparklesIcon,
  TrashIcon,
  VolumeIcon,
} from '../components/Icons';

type HistoryScreenProps = {
  onStartReview?: () => void;
  onStartPronunciationDrill?: (hotspot: PronunciationHotspot) => void;
  onStartScenarioWarmup?: (scenario: Scenario) => void;
};

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

function formatDate(ts: number): string {
  const date = new Date(ts);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${mins}`;
}

function normalizePhraseKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function HistoryScreen({
  onStartReview,
  onStartPronunciationDrill,
  onStartScenarioWarmup,
}: HistoryScreenProps) {
  const {
    sessions,
    phrases,
    settings,
    removeSession,
    player,
    getAiClient,
    addOrUpdatePhrase,
    saveCustomScenario,
    isLiveMode,
    openSentenceTutor,
  } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'sessions'>('dashboard');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date(now);
    return { year: d.getFullYear(), monthIndex: d.getMonth() };
  });
  const [selectedDateKey, setSelectedDateKey] = useState(() => toLocalDateKey(now));
  const [insights, setInsights] = useState<LearningInsightsResult | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsNote, setInsightsNote] = useState<string | null>(null);
  const [creatingIdeaId, setCreatingIdeaId] = useState<string | null>(null);

  const analytics = useMemo(
    () => computeStudyAnalytics(sessions, phrases, now),
    [sessions, phrases, now]
  );

  const analyzableSessions = useMemo(() => selectSessionsForInsights(sessions, 5), [sessions]);
  const freetalkAnalyzableCount = useMemo(
    () => analyzableSessions.filter((s) => s.category === 'freetalk').length,
    [analyzableSessions]
  );
  const savedPhraseKeys = useMemo(
    () => new Set(phrases.map((p) => normalizePhraseKey(p.english))),
    [phrases]
  );

  const calendar = useMemo(
    () =>
      buildMonthlyStudyCalendar(sessions, phrases, viewMonth.year, viewMonth.monthIndex, now),
    [sessions, phrases, viewMonth.year, viewMonth.monthIndex, now]
  );

  const selectedDay =
    calendar.days.find((d) => d.dateKey === selectedDateKey) ??
    calendar.days.find((d) => d.isToday) ??
    calendar.days[0];

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => {
      const next = new Date(prev.year, prev.monthIndex + delta, 1);
      return { year: next.getFullYear(), monthIndex: next.getMonth() };
    });
  };

  const handleGenerateInsights = async () => {
    if (insightsLoading) return;
    setInsightsLoading(true);
    setInsightsNote(null);
    const params = {
      sessions,
      existingPhrases: phrases,
      pronunciationHotspots: analytics.pronunciationHotspots,
    };
    try {
      const client = getAiClient();
      const result = client.generateLearningInsights
        ? await client.generateLearningInsights(params)
        : buildLocalLearningInsights(params);
      setInsights(result);
    } catch {
      const fallback = buildLocalLearningInsights(params);
      setInsights(fallback);
      setInsightsNote('AI分析に接続できなかったため、履歴からローカル抽出しました。');
    } finally {
      setInsightsLoading(false);
    }
  };

  const handleSaveInsightPhrase = async (tip: ExpressionUpgradeSuggestion) => {
    await addOrUpdatePhrase(createPhraseFromInsight(tip));
  };

  const handleCreateFromIdea = async (idea: DerivedRoleplayIdea) => {
    if (creatingIdeaId) return;
    setCreatingIdeaId(idea.id);
    setInsightsNote(null);
    try {
      const client = getAiClient();
      const generated = client.generateScenario
        ? await client.generateScenario({
            promptJa: idea.promptJa,
            level: idea.level,
            category: idea.category,
          })
        : buildFallbackCustomScenario({
            promptJa: idea.promptJa,
            level: idea.level,
            category: idea.category,
          });
      const stamped: Scenario = {
        ...generated,
        createdByModel: getActiveModelId(settings),
      };
      await saveCustomScenario(stamped);
      player.unlock?.();
      onStartScenarioWarmup?.(stamped);
    } catch {
      const fallback: Scenario = {
        ...buildFallbackCustomScenario({
          promptJa: idea.promptJa,
          level: idea.level,
          category: idea.category,
        }),
        createdByModel: getActiveModelId(settings),
      };
      await saveCustomScenario(fallback);
      player.unlock?.();
      onStartScenarioWarmup?.(fallback);
    } finally {
      setCreatingIdeaId(null);
    }
  };

  const maxWeeklyTurns = Math.max(1, ...analytics.weeklyTrend.map((w) => w.turns));
  const { memoryBreakdown } = analytics;
  const memTotal = Math.max(1, memoryBreakdown.total);

  return (
    <main className="screen-scroll screen-scroll--with-nav">
      <header className="home-header" style={{ marginBottom: 12 }}>
        <div>
          <h1 className="home-title" style={{ fontSize: 21 }}>
            学習記録
          </h1>
          <p className="home-subtitle">
            セッション {sessions.length} 件 · フレーズ {phrases.length} 件
          </p>
        </div>
      </header>

      <div className="segmented-control" style={{ marginBottom: 14 }} role="tablist" aria-label="記録表示切替">
        <button
          id="history-tab-dashboard"
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'dashboard'}
          className={`segmented-control__item ${activeSubTab === 'dashboard' ? 'segmented-control__item--active' : ''}`}
          onClick={() => setActiveSubTab('dashboard')}
        >
          ダッシュボード
        </button>
        <button
          id="history-tab-sessions"
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'sessions'}
          className={`segmented-control__item ${activeSubTab === 'sessions' ? 'segmented-control__item--active' : ''}`}
          onClick={() => setActiveSubTab('sessions')}
        >
          会話履歴 ({sessions.length})
        </button>
      </div>

      {activeSubTab === 'dashboard' ? (
        <div className="stack-md">
          {/* KPI Summary */}
          <section className="dashboard-kpi-grid" aria-label="学習サマリー">
            <div className="stat-tile">
              <strong className="stat-tile__value">{analytics.streakDays}</strong>
              <span className="stat-tile__label">連続日数</span>
            </div>
            <div className="stat-tile">
              <strong className="stat-tile__value">{analytics.totalUserTurns}</strong>
              <span className="stat-tile__label">総発話ターン</span>
            </div>
            <div className="stat-tile">
              <strong className="stat-tile__value">
                {memoryBreakdown.total > 0 ? `${memoryBreakdown.avgRetentionPct}%` : '-'}
              </strong>
              <span className="stat-tile__label">平均記憶保持</span>
            </div>
          </section>

          {/* In-App Monthly Learning & FSRS Review Calendar */}
          <section className="dashboard-card" aria-label="月間学習・復習カレンダー">
            <div className="calendar-header">
              <button
                id="cal-prev-month"
                type="button"
                className="icon-btn"
                style={{ width: 32, height: 32 }}
                aria-label="前の月へ"
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeftIcon size={16} />
              </button>
              <h2 className="dashboard-card__title" id="cal-month-label">
                {calendar.monthLabelJa}
              </h2>
              <button
                id="cal-next-month"
                type="button"
                className="icon-btn"
                style={{ width: 32, height: 32 }}
                aria-label="次の月へ"
                onClick={() => shiftMonth(1)}
              >
                <ChevronRightIcon size={16} />
              </button>
            </div>

            <div className="calendar-weekdays" aria-hidden="true">
              {WEEKDAYS_JA.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="calendar-grid" role="grid" aria-label={calendar.monthLabelJa}>
              {Array.from({ length: calendar.leadingBlanks }).map((_, idx) => (
                <span key={`blank-${idx}`} className="calendar-blank" aria-hidden="true" />
              ))}
              {calendar.days.map((cell) => {
                const isSelected = selectedDay?.dateKey === cell.dateKey;
                const hasStudied = cell.sessionCount > 0 || cell.reviewedCount > 0;
                const hasDue = cell.duePhraseCount > 0;
                return (
                  <button
                    key={cell.dateKey}
                    id={`cal-day-${cell.dateKey}`}
                    type="button"
                    className={[
                      'calendar-day',
                      hasStudied ? 'calendar-day--studied' : '',
                      cell.isToday ? 'calendar-day--today' : '',
                      isSelected ? 'calendar-day--selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-pressed={isSelected}
                    aria-label={`${cell.day}日 ${hasStudied ? `学習${cell.studiedMinutes}分` : '学習なし'} ${hasDue ? `復習予定${cell.duePhraseCount}件` : ''}`}
                    onClick={() => setSelectedDateKey(cell.dateKey)}
                  >
                    <span>{cell.day}</span>
                    <span className="calendar-dots" aria-hidden="true">
                      {hasStudied && <i className="calendar-dot calendar-dot--study" />}
                      {hasDue && <i className="calendar-dot calendar-dot--due" />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="memory-legend" style={{ justifyContent: 'flex-end', fontSize: 11 }}>
              <span>
                <i className="calendar-dot calendar-dot--study" />
                学習済み
              </span>
              <span>
                <i className="calendar-dot calendar-dot--due" />
                復習予定
              </span>
            </div>

            {selectedDay && (
              <div className="calendar-day-detail">
                <div className="row-between">
                  <strong style={{ fontSize: 12.5 }}>
                    {selectedDay.dateKey}
                    {selectedDay.isToday ? '（今日）' : ''}
                  </strong>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    {selectedDay.studiedMinutes > 0
                      ? `学習 ${selectedDay.studiedMinutes}分（会話${selectedDay.sessionCount}・復習${selectedDay.reviewedCount}）`
                      : '学習記録なし'}
                  </span>
                </div>

                {selectedDay.duePhraseCount > 0 ? (
                  <div className="stack-sm" style={{ marginTop: 6 }}>
                    <p style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-coral)' }}>
                      FSRS 復習予定 {selectedDay.duePhraseCount} 件
                    </p>
                    {selectedDay.duePhrases.slice(0, 5).map((p) => (
                      <div key={p.id} className="calendar-due-item">
                        <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                          {p.english}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                          {p.japanese}
                        </span>
                      </div>
                    ))}
                    {selectedDay.duePhraseCount > 5 && (
                      <p style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                        ほか {selectedDay.duePhraseCount - 5} 件
                      </p>
                    )}
                    {selectedDay.isToday && onStartReview && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ minHeight: 38, fontSize: 13, marginTop: 2 }}
                        onClick={onStartReview}
                      >
                        今すぐ3分復習
                      </button>
                    )}
                  </div>
                ) : (
                  <p style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                    この日の復習予定はありません。
                  </p>
                )}
              </div>
            )}
          </section>

          {/* 12-week Heatmap */}
          <section className="dashboard-card" aria-label="過去12週間の学習ヒートマップ">
            <div className="row-between">
              <h2 className="dashboard-card__title">過去12週間の学習リズム</h2>
              <span className="dashboard-card__meta">最長 {analytics.longestStreakDays} 日連続</span>
            </div>
            <div className="heatmap-grid" role="img" aria-label="過去84日間の学習アクティビティ">
              {analytics.heatmap.map((cell) => (
                <span
                  key={cell.dateKey}
                  className={`heatmap-cell heatmap-cell--${cell.level}`}
                  title={`${cell.dateKey}: ${cell.count} 回`}
                />
              ))}
            </div>
            <div className="heatmap-legend">
              <span>少</span>
              {[0, 1, 2, 3, 4].map((lvl) => (
                <span key={lvl} className={`heatmap-cell heatmap-cell--${lvl}`} />
              ))}
              <span>多</span>
            </div>
          </section>

          {/* Weekly Trend */}
          <section className="dashboard-card" aria-label="週ごとの発話ターン推移">
            <div className="row-between">
              <h2 className="dashboard-card__title">週ごとの発話ターン数</h2>
              <span className="dashboard-card__meta">累計 {analytics.totalStudyMinutes} 分</span>
            </div>
            <div className="bar-chart">
              {analytics.weeklyTrend.map((point) => {
                const heightPct =
                  point.turns > 0 ? Math.max(12, Math.round((point.turns / maxWeeklyTurns) * 100)) : 4;
                return (
                  <div key={point.label} className="bar-chart__col">
                    <span className="bar-chart__value">{point.turns > 0 ? point.turns : ''}</span>
                    <div className="bar-chart__track">
                      <div
                        className={`bar-chart__fill ${point.turns === 0 ? 'bar-chart__fill--empty' : ''}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="bar-chart__label">{point.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* FSRS Memory Breakdown */}
          <section className="dashboard-card" aria-label="フレーズ定着度">
            <div className="row-between">
              <h2 className="dashboard-card__title">フレーズ定着度（FSRS）</h2>
              <span className="dashboard-card__meta">要復習 {memoryBreakdown.dueNow} 件</span>
            </div>
            {memoryBreakdown.total === 0 ? (
              <p className="dashboard-empty-text">
                フレーズが保存されると、忘却曲線ベースの定着度内訳がここに表示されます。
              </p>
            ) : (
              <>
                <div className="stacked-bar" role="img" aria-label="定着度比率">
                  {memoryBreakdown.longTerm > 0 && (
                    <div
                      className="stacked-bar__seg stacked-bar__seg--long"
                      style={{ width: `${(memoryBreakdown.longTerm / memTotal) * 100}%` }}
                    />
                  )}
                  {memoryBreakdown.reviewing > 0 && (
                    <div
                      className="stacked-bar__seg stacked-bar__seg--review"
                      style={{ width: `${(memoryBreakdown.reviewing / memTotal) * 100}%` }}
                    />
                  )}
                  {memoryBreakdown.newOrWeak > 0 && (
                    <div
                      className="stacked-bar__seg stacked-bar__seg--weak"
                      style={{ width: `${(memoryBreakdown.newOrWeak / memTotal) * 100}%` }}
                    />
                  )}
                </div>
                <div className="memory-legend">
                  <span>
                    <i className="memory-dot memory-dot--weak" />
                    未定着 {memoryBreakdown.newOrWeak}
                  </span>
                  <span>
                    <i className="memory-dot memory-dot--review" />
                    復習中 {memoryBreakdown.reviewing}
                  </span>
                  <span>
                    <i className="memory-dot memory-dot--long" />
                    長期記憶 {memoryBreakdown.longTerm}
                  </span>
                </div>
              </>
            )}
          </section>

          {/* Pronunciation Hotspots */}
          <section className="dashboard-card" aria-label="苦手な発音トップ5">
            <div className="row-between">
              <h2 className="dashboard-card__title">苦手な発音トップ5</h2>
              <SparklesIcon size={15} style={{ color: 'var(--accent-coral)' }} />
            </div>
            {analytics.pronunciationHotspots.length === 0 ? (
              <div className="stack-sm">
                <p className="dashboard-empty-text">
                  音声でロールプレイを行うと、指摘の多かった発音ポイントが自動で集計されます。先に定番の練習テーマを試すこともできます。
                </p>
                <div className="starter-drill-row">
                  {STARTER_PRONUNCIATION_HOTSPOTS.map((spot, idx) => (
                    <button
                      key={spot.label}
                      id={`starter-hotspot-drill-${idx}`}
                      type="button"
                      className="hotspot-drill-btn"
                      onClick={() => {
                        player.unlock?.();
                        onStartPronunciationDrill?.(spot);
                      }}
                    >
                      {spot.label} を練習
                      <ChevronRightIcon size={13} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="stack-sm">
                {analytics.pronunciationHotspots.map((spot, idx) => (
                  <div key={spot.label} className="hotspot-row">
                    <div className="row-between" style={{ gap: 6 }}>
                      <strong className="hotspot-row__label">{spot.label}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        {spot.improving && (
                          <span className="hotspot-badge--improving">改善中</span>
                        )}
                        <span className="pronunciation-score" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                          {spot.count} 回
                        </span>
                      </div>
                    </div>
                    {spot.sampleWords.length > 0 && (
                      <p className="hotspot-row__words">例: {spot.sampleWords.join(', ')}</p>
                    )}
                    <p className="hotspot-row__tip">{spot.tipJa}</p>
                    <div className="hotspot-row__footer">
                      <span style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                        {typeof spot.lastDrillScore === 'number'
                          ? `直近ドリル: ${spot.lastDrillScore} 点`
                          : 'つまずいた文＋定番文で練習'}
                      </span>
                      <button
                        id={`hotspot-drill-btn-${idx}`}
                        type="button"
                        className="hotspot-drill-btn"
                        onClick={() => {
                          player.unlock?.();
                          onStartPronunciationDrill?.(spot);
                        }}
                      >
                        練習する
                        <ChevronRightIcon size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* On-Demand Learning Insights & Derived Roleplay Ideas */}
          <section
            id="history-insights-card"
            className="dashboard-card"
            aria-label="履歴からの学習提案"
          >
            <div className="row-between" style={{ gap: 8 }}>
              <h2 className="dashboard-card__title">履歴からの学習提案</h2>
              {insights && (
                <span
                  className={`insight-source-tag ${
                    insights.source === 'local' ? 'insight-source-tag--local' : ''
                  }`}
                >
                  {insights.source === 'ai' ? 'AI分析' : 'ローカル抽出'}
                </span>
              )}
            </div>

            <p className="dashboard-empty-text">
              {analyzableSessions.length > 0
                ? `直近 ${analyzableSessions.length} 件の会話${freetalkAnalyzableCount > 0 ? `（フリートーク ${freetalkAnalyzableCount} 件優先）` : ''}から、表現アップグレードと次のロールプレイ候補を提案します。${isLiveMode ? '' : '（現在はローカル抽出で動作）'}`
                : '会話履歴がまだありません。ロールプレイやフリートークを終えると、表現の提案と派生シーン候補を作成できます。'}
            </p>

            <button
              id="generate-insights-btn"
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              disabled={insightsLoading}
              onClick={() => void handleGenerateInsights()}
            >
              <SparklesIcon size={15} />
              {insightsLoading
                ? '分析中...'
                : insights
                  ? '再分析する'
                  : '過去の会話から提案を作る'}
            </button>

            {insightsNote && (
              <p style={{ fontSize: 11.5, color: 'var(--warn-ink)', margin: 0 }}>{insightsNote}</p>
            )}

            {insights && (
              <div className="stack-sm" style={{ marginTop: 4 }}>
                <p style={{ fontSize: 12.5, color: 'var(--ink-primary)', lineHeight: 1.5, margin: 0 }}>
                  {insights.summaryJa}
                </p>

                {insights.expressionTips.length > 0 && (
                  <div className="stack-sm">
                    <p style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--ink-secondary)', margin: 0 }}>
                      表現アップグレード
                    </p>
                    {insights.expressionTips.map((tip) => {
                      const alreadySaved = savedPhraseKeys.has(normalizePhraseKey(tip.upgradedEnglish));
                      return (
                        <div key={tip.id} className="insight-item">
                          {tip.originalExcerpt && (
                            <p className="insight-item__orig">{tip.originalExcerpt}</p>
                          )}
                          <p className="insight-item__en">{tip.upgradedEnglish}</p>
                          <p className="insight-item__ja">{tip.japanese}</p>
                          <p className="hotspot-row__tip">{tip.reasonJa}</p>
                          <div className="insight-actions">
                            <button
                              type="button"
                              className="msg-audio-btn"
                              onClick={() => {
                                player.unlock?.();
                                void player.speakText(tip.upgradedEnglish, 'en-US', {
                                  rate: settings.speechRate,
                                });
                              }}
                            >
                              <VolumeIcon size={12} />
                              聞く
                            </button>
                            <button
                              type="button"
                              data-insight-tutor={tip.id}
                              className="msg-audio-btn msg-tutor-btn"
                              onClick={() =>
                                openSentenceTutor({
                                  english: tip.upgradedEnglish,
                                  japanese: tip.japanese,
                                  tipJa: tip.reasonJa,
                                  userUtterance: tip.originalExcerpt,
                                  contextJa: '学習記録・AI表現アップグレード',
                                })
                              }
                            >
                              <HelpCircleIcon size={12} />
                              解説・質問
                            </button>
                            <button
                              type="button"
                              className={alreadySaved ? 'hotspot-badge--improving' : 'hotspot-drill-btn'}
                              style={alreadySaved ? { border: 'none', padding: '5px 10px' } : undefined}
                              disabled={alreadySaved}
                              onClick={() => void handleSaveInsightPhrase(tip)}
                            >
                              {alreadySaved ? (
                                <>
                                  <CheckIcon size={12} /> 保存済み
                                </>
                              ) : (
                                'フレーズ帳に保存'
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {insights.roleplayIdeas.length > 0 && (
                  <div className="stack-sm">
                    <p style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--ink-secondary)', margin: 0 }}>
                      履歴からのロールプレイ候補
                    </p>
                    {insights.roleplayIdeas.map((idea) => (
                      <div key={idea.id} className="insight-item">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <span className={`level-badge level-badge--${idea.level}`}>
                            {LEVEL_LABELS[idea.level]}
                          </span>
                          <span className="level-badge">{CATEGORY_LABELS[idea.category]}</span>
                        </div>
                        <p className="hotspot-row__label" style={{ margin: '2px 0 0' }}>
                          {idea.titleJa}
                        </p>
                        <p className="hotspot-row__tip">{idea.reasonJa}</p>
                        <div className="insight-actions">
                          <button
                            type="button"
                            className="hotspot-drill-btn"
                            disabled={creatingIdeaId !== null}
                            onClick={() => void handleCreateFromIdea(idea)}
                          >
                            {creatingIdeaId === idea.id ? '作成中...' : 'シーンを作成して練習'}
                            <ChevronRightIcon size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      ) : sessions.length === 0 ? (
        <div className="empty-state">
          <ClockIcon size={26} style={{ color: 'var(--ink-tertiary)' }} />
          <p style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
            まだ会話履歴がありません
          </p>
          <p style={{ fontSize: 13 }}>
            ロールプレイを終了すると、やり取りと添削が自動で記録されます。
          </p>
        </div>
      ) : (
        <div className="stack-md">
          {sessions.map((session) => {
            const isOpen = expandedId === session.id;
            return (
              <article key={session.id} className="history-card">
                <div className="row-between">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`level-badge level-badge--${session.level}`}>
                      {LEVEL_LABELS[session.level]}
                    </span>
                    <span className="level-badge">{CATEGORY_LABELS[session.category]}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--ink-tertiary)' }}>
                      {formatDate(session.startedAt)}
                    </span>
                    <button
                      type="button"
                      className="btn-text"
                      aria-label="履歴を削除"
                      onClick={() => void removeSession(session.id)}
                      style={{ color: 'var(--ink-tertiary)' }}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                </div>

                <h2 style={{ fontSize: 15.5, fontWeight: 700 }}>{session.scenarioTitleJa}</h2>
                <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  発話 {session.userTurnCount} ターン · 日本語ヘルプ {session.coachHelpCount} 回 · 保存{' '}
                  {session.savedPhraseCount} 件
                </p>

                <button
                  type="button"
                  className="btn-text"
                  style={{ alignSelf: 'flex-start', color: 'var(--accent-coral)' }}
                  onClick={() => setExpandedId(isOpen ? null : session.id)}
                >
                  {isOpen ? 'やり取りを閉じる' : 'やり取りを見返す'}
                </button>

                {isOpen && (
                  <div
                    className="stack-sm"
                    style={{
                      marginTop: 4,
                      paddingTop: 10,
                      borderTop: '1px solid var(--line-soft)',
                    }}
                  >
                    {session.messages.map((msg) => (
                      <div
                        key={msg.id}
                        style={{
                          fontSize: 12.5,
                          padding: '7px 10px',
                          borderRadius: 10,
                          background:
                            msg.sender === 'user'
                              ? 'var(--bg-subtle)'
                              : msg.sender === 'coach'
                                ? 'var(--coach-bg)'
                                : 'var(--bg-canvas)',
                        }}
                      >
                        <div className="row-between">
                          <strong style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                            {msg.sender === 'user' ? 'あなた' : msg.sender === 'coach' ? 'コーチ' : 'AI'}
                          </strong>
                          {msg.pronunciationFeedback && (
                            <span className="pronunciation-score" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                              発音 {msg.pronunciationFeedback.score}点
                            </span>
                          )}
                        </div>
                        <p style={{ marginTop: 2 }}>{msg.text}</p>
                        {msg.pronunciationFeedback?.summaryJa && (
                          <p style={{ fontSize: 11.5, color: 'var(--coach-ink)', marginTop: 3 }}>
                            {msg.pronunciationFeedback.summaryJa}
                          </p>
                        )}
                        {msg.japaneseTranslation && msg.sender === 'ai' && (
                          <p style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                            {msg.japaneseTranslation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

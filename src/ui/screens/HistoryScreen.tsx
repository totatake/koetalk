import { useMemo, useState } from 'react';
import { computeStudyAnalytics } from '../../core/analytics/analytics';
import { CATEGORY_LABELS, LEVEL_LABELS } from '../../core/scenarios/scenarios';
import { useApp } from '../context/appContextStore';
import { ClockIcon, SparklesIcon, TrashIcon } from '../components/Icons';

function formatDate(ts: number): string {
  const date = new Date(ts);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${mins}`;
}

export function HistoryScreen() {
  const { sessions, phrases, removeSession } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'sessions'>('dashboard');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const analytics = useMemo(
    () => computeStudyAnalytics(sessions, phrases, now),
    [sessions, phrases, now]
  );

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
              <p className="dashboard-empty-text">
                音声でロールプレイを行うと、指摘の多かった発音ポイントが自動で集計されます。
              </p>
            ) : (
              <div className="stack-sm">
                {analytics.pronunciationHotspots.map((spot) => (
                  <div key={spot.label} className="hotspot-row">
                    <div className="row-between">
                      <strong className="hotspot-row__label">{spot.label}</strong>
                      <span className="pronunciation-score" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                        {spot.count} 回
                      </span>
                    </div>
                    {spot.sampleWords.length > 0 && (
                      <p className="hotspot-row__words">例: {spot.sampleWords.join(', ')}</p>
                    )}
                    <p className="hotspot-row__tip">{spot.tipJa}</p>
                  </div>
                ))}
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

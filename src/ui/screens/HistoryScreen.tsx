import { useState } from 'react';
import { CATEGORY_LABELS, LEVEL_LABELS } from '../../core/scenarios/scenarios';
import { useApp } from '../context/appContextStore';
import { ClockIcon, TrashIcon } from '../components/Icons';

function formatDate(ts: number): string {
  const date = new Date(ts);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${mins}`;
}

export function HistoryScreen() {
  const { sessions, removeSession } = useApp();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <main className="screen-scroll screen-scroll--with-nav">
      <header className="home-header" style={{ marginBottom: 14 }}>
        <div>
          <h1 className="home-title" style={{ fontSize: 21 }}>
            会話履歴
          </h1>
          <p className="home-subtitle">保存されたセッション {sessions.length} 件</p>
        </div>
      </header>

      {sessions.length === 0 ? (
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

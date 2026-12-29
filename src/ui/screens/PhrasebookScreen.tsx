import { useState } from 'react';
import { calculateRetrievability, DAY_MS } from '../../core/phrasebook/fsrs';
import { isReactionPhrase } from '../../core/phrasebook/phrasebook';
import { findQuickReactionPromptByJa } from '../../core/spontaneity/quickReaction';
import { useApp } from '../context/appContextStore';
import {
  BookOpenIcon,
  HelpCircleIcon,
  SparklesIcon,
  TrashIcon,
  VolumeIcon,
} from '../components/Icons';

type PhrasebookScreenProps = {
  onStartReview: () => void;
  onStartRelay?: () => void;
  onOpenMaintenance?: () => void;
};

type PhraseFilter = 'all' | 'due' | 'mastered';

function formatNextDue(nextReviewAt: number, now: number): string {
  const diff = nextReviewAt - now;
  if (diff <= 0) return '今すぐ復習';
  const hours = Math.round(diff / (60 * 60 * 1000));
  if (hours < 24) return `あと${Math.max(1, hours)}時間`;
  const days = Math.round(diff / DAY_MS);
  return `あと${days}日`;
}

export function PhrasebookScreen({
  onStartReview,
  onStartRelay,
  onOpenMaintenance,
}: PhrasebookScreenProps) {
  const { phrases, removePhrase, seedSamplePhrases, player, settings, openSentenceTutor } =
    useApp();
  const [filter, setFilter] = useState<PhraseFilter>('all');
  const [now] = useState(() => Date.now());
  const filtered = phrases.filter((item) => {
    if (filter === 'due') return item.nextReviewAt <= now;
    if (filter === 'mastered') return item.masteryLevel >= 2;
    return true;
  });

  const dueCount = phrases.filter((item) => item.nextReviewAt <= now).length;

  return (
    <main className="screen-scroll screen-scroll--with-nav">
      <header className="home-header" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 className="home-title" style={{ fontSize: 21 }}>
            フレーズ帳
          </h1>
          <p className="home-subtitle">
            全 {phrases.length} 件 · 復習待ち {dueCount} 件
          </p>
        </div>

        {phrases.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {onOpenMaintenance && (
              <button
                id="phrasebook-open-maintenance"
                type="button"
                className="hotspot-drill-btn"
                onClick={onOpenMaintenance}
              >
                AI校正
              </button>
            )}
            {onStartRelay && (
              <button
                id="phrasebook-start-relay"
                type="button"
                className="hotspot-drill-btn"
                onClick={() => {
                  player.unlock?.();
                  onStartRelay();
                }}
              >
                即答リレー
              </button>
            )}
            <button
              id="phrasebook-start-review"
              type="button"
              className="scenario-card__start"
              onClick={() => {
                player.unlock?.();
                onStartReview();
              }}
            >
              <SparklesIcon size={14} />
              3分復習
            </button>
          </div>
        )}
      </header>

      <div className="chip-tabs" role="tablist" aria-label="フレーズ絞り込み">
        {(
          [
            { id: 'all', label: 'すべて' },
            { id: 'due', label: '復習待ち' },
            { id: 'mastered', label: '定着済み' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={`chip-tab ${filter === tab.id ? 'chip-tab--active' : ''}`}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <BookOpenIcon size={26} style={{ color: 'var(--ink-tertiary)' }} />
          <p style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
            {phrases.length === 0
              ? 'まだ保存されたフレーズはありません'
              : '該当するフレーズがありません'}
          </p>
          <p style={{ fontSize: 13 }}>
            会話中に日本語で聞くと、その表現が自動でここに追加されます。
          </p>
          {phrases.length === 0 && (
            <div className="stack-sm" style={{ width: '100%' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                onClick={() => void seedSamplePhrases()}
              >
                サンプル3フレーズを追加する
              </button>
              {onStartRelay && (
                <button
                  id="phrasebook-starter-relay"
                  type="button"
                  className="hotspot-drill-btn"
                  style={{ alignSelf: 'center', padding: '7px 14px' }}
                  onClick={() => {
                    player.unlock?.();
                    onStartRelay();
                  }}
                >
                  サンプル5問で即答リレーを試す
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="stack-md">
          {filtered.map((item) => {
            const isNew = item.reviewCount === 0 && !item.lastReviewedAt;
            const retentionPct = Math.round(calculateRetrievability(item, now) * 100);
            const dueText = formatNextDue(item.nextReviewAt, now);
            const isDue = item.nextReviewAt <= now;
            const isReaction = isReactionPhrase(item);
            const reactionPromptEn = isReaction
              ? item.promptEn || findQuickReactionPromptByJa(item.japanese)?.promptEn
              : undefined;

            return (
              <article key={item.id} className="phrase-card">
                <div className="row-between">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {isReaction && (
                      <span className="review-kind-badge review-kind-badge--reaction">
                        リアクション返答
                      </span>
                    )}
                    <span className="level-badge">{item.scenarioTitleJa}</span>
                    <span className={`retention-pill ${isDue ? 'retention-pill--due' : ''}`}>
                      {isNew ? '新規' : `保持率 ${retentionPct}%`} · {dueText}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="mastery-dots" aria-label={`定着度 ${item.masteryLevel}/3`}>
                      {[0, 1, 2].map((dot) => (
                        <span
                          key={dot}
                          className={`mastery-dot ${dot < item.masteryLevel ? 'mastery-dot--filled' : ''}`}
                        />
                      ))}
                    </span>
                    <button
                      type="button"
                      className="btn-text"
                      aria-label={`${item.english}を削除`}
                      onClick={() => void removePhrase(item.id)}
                      style={{ color: 'var(--ink-tertiary)' }}
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>
                </div>

                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <div>
                    {isReaction ? (
                      <>
                        <p className="phrase-reaction-prompt">
                          相手: {item.japanese}
                          {reactionPromptEn ? ` (${reactionPromptEn})` : ''}
                        </p>
                        <p style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                          <span className="phrase-reply-tag">返答</span> {item.english}
                        </p>
                      </>
                    ) : (
                      <>
                        <p style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700 }}>
                          {item.english}
                        </p>
                        <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {item.japanese}
                        </p>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="音声を再生"
                    onClick={() => {
                      player.unlock?.();
                      void player.speakText(item.english, 'en-US', {
                        rate: settings.speechRate,
                      });
                    }}
                  >
                    <VolumeIcon size={16} />
                  </button>
                </div>

                {item.simpleAlternative && (
                  <p style={{ fontSize: 12, color: 'var(--coach-ink)' }}>
                    シンプル版: {item.simpleAlternative}
                  </p>
                )}
                <p style={{ fontSize: 12, color: 'var(--ink-tertiary)', lineHeight: 1.45 }}>
                  {item.nuanceNote}
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                  <button
                    type="button"
                    data-phrase-tutor={item.id}
                    className="msg-audio-btn msg-tutor-btn"
                    onClick={() =>
                      openSentenceTutor(
                        isReaction
                          ? {
                              english: item.english,
                              tipJa: item.nuanceNote,
                              scenarioId: item.scenarioId,
                              scenarioTitleJa: item.scenarioTitleJa,
                              contextJa: `フレーズ帳・リアクション返答（相手: ${
                                reactionPromptEn ? `${reactionPromptEn} / ` : ''
                              }${item.japanese}）`,
                            }
                          : {
                              english: item.english,
                              japanese: item.japanese,
                              tipJa: item.nuanceNote,
                              scenarioId: item.scenarioId,
                              scenarioTitleJa: item.scenarioTitleJa,
                              contextJa: 'フレーズ帳',
                            }
                      )
                    }
                  >
                    <HelpCircleIcon size={13} />
                    解説・質問
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

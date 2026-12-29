import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  selectRelayQueue,
  STARTER_RELAY_PHRASES,
} from '../../core/spontaneity/phraseRelay';
import { findQuickReactionPromptByJa } from '../../core/spontaneity/quickReaction';
import { useApp } from '../context/appContextStore';
import { ChevronLeftIcon, ChevronRightIcon, RepeatIcon, VolumeIcon } from '../components/Icons';

type PhraseRelayScreenProps = {
  onBack: () => void;
};

type RelayPhase = 'ready' | 'prompt' | 'answer' | 'done';

const ANSWER_ADVANCE_PAUSE_MS = 900;

export function PhraseRelayScreen({ onBack }: PhraseRelayScreenProps) {
  const { phrases, player, settings } = useApp();
  const [mountNow] = useState(() => Date.now());
  const isStarterDeck = phrases.length === 0;
  const cards = useMemo(
    () => (isStarterDeck ? STARTER_RELAY_PHRASES : selectRelayQueue(phrases, mountNow, 8)),
    [isStarterDeck, phrases, mountNow]
  );

  const [intervalSec, setIntervalSec] = useState<3 | 5>(3);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [phase, setPhase] = useState<RelayPhase>('ready');
  const [paused, setPaused] = useState(false);
  const [index, setIndex] = useState(0);
  const [countdownMs, setCountdownMs] = useState(3000);

  const runGenRef = useRef(0);
  const advanceTimerRef = useRef<number | null>(null);
  const loopEnabledRef = useRef(loopEnabled);
  const intervalSecRef = useRef(intervalSec);

  useEffect(() => {
    loopEnabledRef.current = loopEnabled;
  }, [loopEnabled]);

  useEffect(() => {
    intervalSecRef.current = intervalSec;
  }, [intervalSec]);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const advanceToNext = useCallback(
    (currentIdx: number) => {
      clearAdvanceTimer();
      const nextIdx = currentIdx + 1;
      if (nextIdx >= cards.length) {
        if (loopEnabledRef.current && cards.length > 0) {
          setIndex(0);
          setCountdownMs(intervalSecRef.current * 1000);
          setPhase('prompt');
        } else {
          setPhase('done');
        }
        return;
      }
      setIndex(nextIdx);
      setCountdownMs(intervalSecRef.current * 1000);
      setPhase('prompt');
    },
    [cards.length, clearAdvanceTimer]
  );

  // Prompt countdown timer.
  useEffect(() => {
    if (phase !== 'prompt' || paused) return;
    const id = window.setInterval(() => {
      setCountdownMs((prev) => {
        if (prev <= 100) {
          setPhase('answer');
          return 0;
        }
        return prev - 100;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, paused]);

  // Answer playback and auto-advance.
  useEffect(() => {
    if (phase !== 'answer' || paused) return;
    const card = cards[index];
    if (!card) return;
    const gen = ++runGenRef.current;
    clearAdvanceTimer();

    void player
      .speakText(card.english, 'en-US', { rate: settings.speechRate })
      .finally(() => {
        if (runGenRef.current !== gen) return;
        advanceTimerRef.current = window.setTimeout(() => {
          if (runGenRef.current !== gen) return;
          advanceToNext(index);
        }, ANSWER_ADVANCE_PAUSE_MS);
      });

    return () => {
      runGenRef.current += 1;
      clearAdvanceTimer();
    };
  }, [phase, paused, index, cards, player, settings.speechRate, advanceToNext, clearAdvanceTimer]);

  // Cleanup audio on unmount.
  useEffect(() => {
    return () => {
      runGenRef.current += 1;
      clearAdvanceTimer();
      player.stop();
    };
  }, [player, clearAdvanceTimer]);

  const currentCard = cards[index];
  const progressPct =
    phase === 'done'
      ? 100
      : phase === 'ready'
        ? 0
        : ((index + 1) / Math.max(1, cards.length)) * 100;
  const countdownPct = Math.max(
    0,
    Math.min(100, (countdownMs / Math.max(1, intervalSec * 1000)) * 100)
  );

  const handleStart = () => {
    player.unlock?.();
    setIndex(0);
    setPaused(false);
    setCountdownMs(intervalSec * 1000);
    setPhase('prompt');
  };

  const handleTogglePause = () => {
    setPaused((prev) => {
      const next = !prev;
      if (next) {
        runGenRef.current += 1;
        clearAdvanceTimer();
        player.stop();
      } else {
        player.unlock?.();
      }
      return next;
    });
  };

  const handleSkipOrReveal = () => {
    player.unlock?.();
    runGenRef.current += 1;
    clearAdvanceTimer();
    player.stop();
    if (phase === 'prompt') {
      setCountdownMs(0);
      setPaused(false);
      setPhase('answer');
    } else {
      setPaused(false);
      advanceToNext(index);
    }
  };

  const handleReplay = () => {
    if (!currentCard) return;
    player.unlock?.();
    void player.speakText(currentCard.english, 'en-US', { rate: settings.speechRate });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="relay-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => {
            runGenRef.current += 1;
            clearAdvanceTimer();
            player.stop();
            onBack();
          }}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">ノンストップ即答リレー</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--coach">
              {isStarterDeck ? 'サンプル5問モード' : `フレーズ ${cards.length} 問`}
            </span>
          </div>
        </div>
      </header>

      <main className="warmup-stage">
        <div className="progress-track">
          <div
            className="progress-track__fill"
            style={{ width: `${progressPct}%`, background: 'var(--coach-ink)' }}
          />
        </div>

        {phase === 'ready' && (
          <section className="warmup-card" style={{ textAlign: 'center', gap: 14 }}>
            <p className="warmup-card__step">HANDS-FREE AUDIO RELAY</p>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0, color: 'var(--ink-primary)' }}>
              日本語を見て英語で言う／相手の発言に英語で返答しよう
            </h2>
            <p className="warmup-card__ja" style={{ fontSize: 13 }}>
              「お題表示 → カウント → お手本音声再生 → 自動で次へ」を繰り返します。API通信ゼロでスキマ時間の口慣らしに最適です。
            </p>

            <div className="stack-sm" style={{ width: '100%', textAlign: 'left' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                考える時間（カウント）
              </span>
              <div className="segmented-control" style={{ gridTemplateColumns: '1fr 1fr' }}>
                {([3, 5] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`segmented-control__item ${intervalSec === sec ? 'segmented-control__item--active' : ''}`}
                    onClick={() => setIntervalSec(sec)}
                  >
                    {sec}秒
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`repeat-toggle-pill ${loopEnabled ? 'repeat-toggle-pill--active' : ''}`}
                style={{ alignSelf: 'center', marginTop: 4 }}
                aria-pressed={loopEnabled}
                onClick={() => setLoopEnabled((v) => !v)}
              >
                <RepeatIcon size={13} />
                {loopEnabled ? 'ループ再生 ON' : 'ループ再生 OFF'}
              </button>
            </div>

            <button
              id="relay-start-btn"
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={handleStart}
            >
              リレーを開始
              <ChevronRightIcon size={18} />
            </button>
          </section>
        )}

        {(phase === 'prompt' || phase === 'answer') && currentCard && (() => {
          const isReaction = currentCard.reviewKind === 'reaction';
          const reactionPromptEn = isReaction
            ? currentCard.promptEn || findQuickReactionPromptByJa(currentCard.japanese)?.promptEn
            : undefined;
          return (
            <>
              <section className="warmup-card" aria-live="polite" style={{ textAlign: 'center', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <p className="warmup-card__step" style={{ margin: 0 }}>
                    RELAY {index + 1} / {cards.length}
                    {paused ? ' · 一時停止中' : ''}
                  </p>
                  <span
                    id="relay-kind-badge"
                    className={`review-kind-badge ${
                      isReaction ? 'review-kind-badge--reaction' : 'review-kind-badge--translate'
                    }`}
                  >
                    {isReaction ? 'リアクション返答' : '英訳'}
                  </span>
                </div>

                {isReaction ? (
                  <div className="review-reaction-box">
                    <div className="review-reaction-box__head">
                      <span className="review-reaction-box__label">相手の発言</span>
                    </div>
                    <p className="review-reaction-box__ja">「{currentCard.japanese}」</p>
                    {reactionPromptEn && (
                      <p className="review-reaction-box__en">{reactionPromptEn}</p>
                    )}
                  </div>
                ) : (
                  <p style={{ fontSize: 21, fontWeight: 800, lineHeight: 1.4, margin: 0, color: 'var(--ink-primary)' }}>
                    {currentCard.japanese}
                  </p>
                )}

                {phase === 'prompt' ? (
                  <div className="relay-countdown">
                    <strong className="relay-countdown__num">
                      {Math.max(0.1, countdownMs / 1000).toFixed(1)}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {isReaction
                        ? '秒以内に英語で返答しよう！'
                        : '秒以内に英語で言ってみよう！'}
                    </span>
                    <div className="pattern-sprint-progress" style={{ marginTop: 4 }}>
                      <div
                        className="pattern-sprint-progress__fill"
                        style={{
                          width: `${countdownPct}%`,
                          background: countdownMs <= 1000 ? 'var(--accent-coral)' : 'var(--coach-ink)',
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="review-answer-box" style={{ width: '100%', textAlign: 'left' }}>
                    <div className="row-between">
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--coach-ink)' }}>
                        {isReaction ? '返答のお手本（自動再生中）' : 'お手本（自動再生中）'}
                      </span>
                      <button
                        id="relay-replay-btn"
                        type="button"
                        className="msg-audio-btn"
                        onClick={handleReplay}
                      >
                        <VolumeIcon size={12} />
                        もう一度聞く
                      </button>
                    </div>
                    <p className="review-answer-box__en">{currentCard.english}</p>
                    {currentCard.simpleAlternative && (
                      <p style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        シンプル版: <strong>{currentCard.simpleAlternative}</strong>
                      </p>
                    )}
                    {currentCard.nuanceNote && (
                      <p style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                        {currentCard.nuanceNote}
                      </p>
                    )}
                  </div>
                )}
              </section>

            <div className="warmup-bottom" style={{ flexDirection: 'row', gap: 10 }}>
              <button
                id="relay-pause-btn"
                type="button"
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={handleTogglePause}
              >
                {paused ? '再開' : '一時停止'}
              </button>
              <button
                id="relay-skip-btn"
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={handleSkipOrReveal}
              >
                {phase === 'prompt' ? '答えを見る' : '次へ'}
              </button>
            </div>
          </>
          );
        })()}

        {phase === 'done' && (
          <section className="warmup-card" style={{ textAlign: 'center', gap: 14 }}>
            <p className="warmup-card__step">RELAY COMPLETE</p>
            <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>
              {cards.length} 問の即答リレー完了！
            </h2>
            <p className="warmup-card__ja">
              声に出すスピードが上がると、実戦の会話でも自然に出てきやすくなります。
            </p>
            <div className="stack-sm" style={{ width: '100%' }}>
              <button
                type="button"
                className="btn-primary"
                style={{ width: '100%' }}
                onClick={handleStart}
              >
                もう1周する
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                onClick={onBack}
              >
                フレーズ帳へ戻る
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

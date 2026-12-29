import { useEffect, useRef, useState } from 'react';
import {
  calculateRetrievability,
  previewFsrsIntervals,
  suggestRatingFromReviewEval,
} from '../../core/phrasebook/fsrs';
import {
  isReactionPhrase,
  selectQuickReviewQueue,
} from '../../core/phrasebook/phrasebook';
import { compareSpokenWords } from '../../core/pronunciation/wordMatch';
import {
  computeReactionStats,
  formatReactionSeconds,
} from '../../core/spontaneity/metrics';
import { findQuickReactionPromptByJa } from '../../core/spontaneity/quickReaction';
import type { PhraseItem, ReviewEvalResponse, ReviewRating, TurnInput } from '../../core/types';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  HelpCircleIcon,
  SparklesIcon,
  VolumeIcon,
} from '../components/Icons';
import { PronunciationCard } from '../components/PronunciationCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

type ReviewScreenProps = {
  onBack: () => void;
  onStartScenario: () => void;
};

const RATING_OPTIONS: Array<{ rating: ReviewRating; label: string; tone: string }> = [
  { rating: 1, label: '忘れていた', tone: 'again' },
  { rating: 2, label: '少し詰まった', tone: 'hard' },
  { rating: 3, label: '言えた', tone: 'good' },
  { rating: 4, label: '余裕！', tone: 'easy' },
];

export function ReviewScreen({ onBack, onStartScenario }: ReviewScreenProps) {
  const {
    phrases,
    player,
    recorder,
    speechRecognizer,
    settings,
    getAiClient,
    recordPhraseReview,
    updateSettings,
    openSentenceTutor,
  } = useApp();

  // Freeze timestamp & queue on mount so FSRS updates don't reshuffle mid-session.
  const [mountNow] = useState(() => Date.now());
  const [queue] = useState<PhraseItem[]>(() => selectQuickReviewQueue(phrases, mountNow, 3));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<ReviewEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentReactionMs, setCurrentReactionMs] = useState<number | null>(null);
  const promptShownAtRef = useRef(0);
  const [results, setResults] = useState<
    Array<{
      phrase: PhraseItem;
      rating: ReviewRating;
      nextLabel: string;
      reactionMs: number | null;
    }>
  >([]);

  const isComplete = currentIndex >= queue.length;
  const currentPhrase = queue[currentIndex];

  useEffect(() => {
    if (!isComplete) {
      promptShownAtRef.current = Date.now();
    }
  }, [currentIndex, isComplete]);

  const stampReaction = (): number | null => {
    if (promptShownAtRef.current <= 0) return null;
    const elapsed = Math.max(100, Math.min(60000, Date.now() - promptShownAtRef.current));
    setCurrentReactionMs(elapsed);
    promptShownAtRef.current = 0;
    return elapsed;
  };

  const speak = (text: string, rate = settings.speechRate) => {
    player.unlock?.();
    void player.speakText(text, 'en-US', { rate });
  };

  const handleEvaluate = async (input: TurnInput) => {
    if (!currentPhrase || evaluating) return;
    if (currentReactionMs === null && input.type === 'text') {
      stampReaction();
    }
    setError(null);
    setEvaluating(true);
    setLastAudio(
      input.type === 'audio' && input.base64
        ? { base64: input.base64, mimeType: input.mimeType }
        : null
    );

    try {
      const res = await getAiClient().evaluateReview({ phrase: currentPhrase, input });
      setEvalResult(res);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '判定に失敗しました。もう一度お試しください。');
    } finally {
      setEvaluating(false);
    }
  };

  const handleRetryCurrent = () => {
    player.stop();
    setEvalResult(null);
    setLastAudio(null);
    setError(null);
    setCurrentReactionMs(null);
    promptShownAtRef.current = Date.now();
  };

  const handleRateAndNext = async (rating: ReviewRating) => {
    if (!currentPhrase) return;
    player.stop();
    const intervals = previewFsrsIntervals(currentPhrase, mountNow);
    await recordPhraseReview(currentPhrase.id, rating);
    setResults((prev) => [
      ...prev,
      {
        phrase: currentPhrase,
        rating,
        nextLabel: intervals[rating],
        reactionMs: currentReactionMs,
      },
    ]);
    setEvalResult(null);
    setLastAudio(null);
    setRevealed(false);
    setError(null);
    setCurrentReactionMs(null);
    setCurrentIndex((i) => i + 1);
  };

  if (queue.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <header className="top-bar">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="戻る">
            <ChevronLeftIcon size={20} />
          </button>
          <div className="top-bar__title-group">
            <h1 className="top-bar__title">3分復習</h1>
          </div>
        </header>
        <main className="warmup-stage">
          <div className="empty-state">
            <SparklesIcon size={26} style={{ color: 'var(--accent-coral)' }} />
            <p style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
              まだ復習するフレーズがありません
            </p>
            <p style={{ fontSize: 13 }}>
              ロールプレイ中に日本語で質問すると、詰まった表現が自動でここに追加されます。
            </p>
            <button type="button" className="btn-primary" onClick={onStartScenario}>
              ロールプレイを選ぶ
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (isComplete) {
    const passedCount = results.filter((r) => r.rating >= 2).length;
    const reactionStats = computeReactionStats(
      results
        .map((r) => r.reactionMs)
        .filter((ms): ms is number => typeof ms === 'number')
    );
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <header className="top-bar">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="ホームへ戻る">
            <ChevronLeftIcon size={20} />
          </button>
          <div className="top-bar__title-group">
            <h1 className="top-bar__title">3分復習 完了</h1>
          </div>
        </header>
        <main className="warmup-stage" style={{ justifyContent: 'center' }}>
          <section className="review-card" style={{ textAlign: 'center' }}>
            <p className="review-hero__eyebrow" style={{ color: 'var(--coach-ink)' }}>
              FSRS REVIEW COMPLETE
            </p>
            <h2 style={{ fontSize: 22, fontWeight: 800 }}>
              {passedCount} / {results.length} 問 クリア！
            </h2>
            <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              忘却曲線をもとに、それぞれの次回復習タイミングを自動計算しました。
            </p>
            {reactionStats.avgMs !== null && (
              <p
                id="review-complete-reaction-avg"
                className={`reaction-pill ${reactionStats.avgMs <= 3000 ? 'reaction-pill--fast' : ''}`}
                style={{ alignSelf: 'center' }}
              >
                平均反応 {formatReactionSeconds(reactionStats.avgMs)}（3秒以内{' '}
                {reactionStats.within3sCount}/{reactionStats.count}問）
              </p>
            )}

            <div className="stack-sm" style={{ textAlign: 'left', marginTop: 6 }}>
              {results.map((entry, idx) => {
                const ok = entry.rating >= 2;
                const label =
                  RATING_OPTIONS.find((opt) => opt.rating === entry.rating)?.label ?? '言えた';
                return (
                  <div
                    key={`${entry.phrase.id}-${idx}`}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: ok ? 'var(--coach-bg)' : 'var(--warn-bg)',
                      border: `1px solid ${ok ? 'var(--coach-border)' : 'var(--warn-border)'}`,
                      fontSize: 13,
                    }}
                  >
                    <div className="row-between">
                      <strong style={{ fontFamily: 'var(--font-display)' }}>
                        {entry.phrase.english}
                      </strong>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: ok ? 'var(--coach-ink)' : 'var(--warn-ink)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {label} · {entry.nextLabel}
                      </span>
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                      {isReactionPhrase(entry.phrase)
                        ? `相手: ${entry.phrase.japanese}`
                        : entry.phrase.japanese}
                    </p>
                  </div>
                );
              })}
            </div>

            <button
              id="review-done-home-btn"
              type="button"
              className="btn-primary"
              style={{ marginTop: 8 }}
              onClick={onBack}
            >
              ホームに戻る
            </button>
          </section>
        </main>
      </div>
    );
  }

  const progressPct = ((currentIndex + 1) / queue.length) * 100;
  const wordTokens =
    evalResult && !evalResult.pronunciationFeedback
      ? compareSpokenWords(currentPhrase.english, evalResult.userTranscript)
      : [];
  const intervalPreview = previewFsrsIntervals(currentPhrase, mountNow);
  const retrievabilityPct = Math.round(calculateRetrievability(currentPhrase, mountNow) * 100);
  const isNewCard = currentPhrase.reviewCount === 0 && !currentPhrase.lastReviewedAt;
  const suggestedRating = evalResult ? suggestRatingFromReviewEval(evalResult) : null;
  const isReaction = isReactionPhrase(currentPhrase);
  const reactionPromptEn = isReaction
    ? currentPhrase.promptEn || findQuickReactionPromptByJa(currentPhrase.japanese)?.promptEn
    : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="review-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => {
            player.stop();
            void recorder.cancel();
            onBack();
          }}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">3分復習（FSRS 科学的間隔）</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--coach">
              第 {currentIndex + 1} / {queue.length} 問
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

        <section className="review-card">
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span
                id="review-kind-badge"
                className={`review-kind-badge ${
                  isReaction ? 'review-kind-badge--reaction' : 'review-kind-badge--translate'
                }`}
              >
                {isReaction ? 'リアクション返答' : '英訳'}
              </span>
              <span className="level-badge">{currentPhrase.scenarioTitleJa}</span>
              <span className="retention-pill">
                {isNewCard ? '新規フレーズ' : `記憶保持率 ${retrievabilityPct}%`}
              </span>
            </div>
            <span className="mastery-dots" aria-label={`定着度 ${currentPhrase.masteryLevel}/3`}>
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className={`mastery-dot ${dot < currentPhrase.masteryLevel ? 'mastery-dot--filled' : ''}`}
                />
              ))}
            </span>
          </div>

          <p
            id="review-prompt-instruction"
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: isReaction ? 'var(--coach-ink)' : 'var(--accent-coral)',
            }}
          >
            {isReaction ? '相手の発言に英語で返答しよう' : 'この日本語を英語で言ってみよう'}
          </p>

          {isReaction ? (
            <div className="review-reaction-box">
              <div className="review-reaction-box__head">
                <span className="review-reaction-box__label">相手の発言</span>
                {reactionPromptEn && (
                  <button
                    type="button"
                    className="msg-audio-btn"
                    onClick={() => speak(reactionPromptEn, settings.speechRate)}
                  >
                    <VolumeIcon size={12} />
                    英語で聞く
                  </button>
                )}
              </div>
              <p className="review-reaction-box__ja">「{currentPhrase.japanese}」</p>
              {reactionPromptEn && (
                <p className="review-reaction-box__en">{reactionPromptEn}</p>
              )}
            </div>
          ) : (
            <p style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.4 }}>
              {currentPhrase.japanese}
            </p>
          )}

          {revealed && (
            <div className="review-answer-box">
              <div className="row-between">
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--coach-ink)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isReaction ? '返答のお手本' : 'お手本表現'}
                </span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className="msg-audio-btn"
                    onClick={() => speak(currentPhrase.english, settings.speechRate)}
                  >
                    <VolumeIcon size={13} />
                    再生
                  </button>
                  <button
                    type="button"
                    className="msg-audio-btn"
                    onClick={() => speak(currentPhrase.english, 0.75)}
                  >
                    0.75x
                  </button>
                </div>
              </div>
              <p className="review-answer-box__en">{currentPhrase.english}</p>
              {currentPhrase.simpleAlternative && (
                <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  シンプル版: <strong>{currentPhrase.simpleAlternative}</strong>
                </p>
              )}
              <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                {currentPhrase.nuanceNote}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                <button
                  id="review-tutor-btn"
                  type="button"
                  className="msg-audio-btn msg-tutor-btn"
                  onClick={() =>
                    openSentenceTutor(
                      isReaction
                        ? {
                            english: currentPhrase.english,
                            tipJa: currentPhrase.nuanceNote,
                            scenarioId: currentPhrase.scenarioId,
                            scenarioTitleJa: currentPhrase.scenarioTitleJa,
                            contextJa: `3分復習・リアクション返答（相手: ${
                              reactionPromptEn ? `${reactionPromptEn} / ` : ''
                            }${currentPhrase.japanese}）`,
                          }
                        : {
                            english: currentPhrase.english,
                            japanese: currentPhrase.japanese,
                            tipJa: currentPhrase.nuanceNote,
                            scenarioId: currentPhrase.scenarioId,
                            scenarioTitleJa: currentPhrase.scenarioTitleJa,
                            contextJa: '3分復習・お手本表現',
                          }
                    )
                  }
                >
                  <HelpCircleIcon size={13} />
                  解説・質問
                </button>
              </div>
            </div>
          )}

          {evalResult && (
            <div className="stack-sm">
              <div className="transcript-box">
                <div className="transcript-box__header">
                  <span>{lastAudio ? '認識された音声' : '入力した回答'}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {currentReactionMs !== null && (
                      <span
                        id="review-reaction-pill"
                        className={`reaction-pill ${currentReactionMs <= 3000 ? 'reaction-pill--fast' : ''}`}
                      >
                        {currentReactionMs <= 3000
                          ? `⚡ ${formatReactionSeconds(currentReactionMs)}（3秒以内！）`
                          : `反応 ${formatReactionSeconds(currentReactionMs)}`}
                      </span>
                    )}
                    {lastAudio && (
                      <button
                        type="button"
                        className="msg-audio-btn"
                        onClick={() => {
                          player.unlock?.();
                          void player.play(lastAudio);
                        }}
                      >
                        <VolumeIcon size={12} />
                        自分の声を聞く
                      </button>
                    )}
                  </div>
                </div>
                <p className="transcript-box__text">
                  {evalResult.userTranscript || '（うまく聞き取れませんでした）'}
                </p>
              </div>

              {evalResult.pronunciationFeedback ? (
                <PronunciationCard
                  feedback={evalResult.pronunciationFeedback}
                  targetEnglish={currentPhrase.english}
                  spokenTranscript={evalResult.userTranscript}
                  onSpeakWord={(word) => speak(word, 0.75)}
                />
              ) : (
                wordTokens.length > 0 && (
                  <div className="pronunciation-card">
                    <p className="pronunciation-sublabel">お手本との単語一致（タップで発音確認）</p>
                    <div className="word-chips" role="list">
                      {wordTokens.map((token, idx) => (
                        <button
                          key={`${token.targetWord}-${idx}`}
                          type="button"
                          role="listitem"
                          className={`word-chip word-chip--${token.status}`}
                          onClick={() => speak(token.normalized || token.targetWord, 0.75)}
                        >
                          {token.targetWord}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              <div
                className={`alert-box ${evalResult.passed ? 'alert-box--ok' : 'alert-box--err'}`}
                role="status"
              >
                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                  {evalResult.passed && <CheckIcon size={15} />}
                  {evalResult.passed ? 'クリア！よく言えました' : 'もう少し！'}
                </div>
                <p style={{ marginTop: 3 }}>{evalResult.feedbackJa}</p>
              </div>

              <button
                id="review-retry-pronunciation"
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                onClick={handleRetryCurrent}
              >
                もう一度発音し直す
              </button>
            </div>
          )}

          {error && <div className="alert-box alert-box--err">{error}</div>}

          {!revealed && !evalResult && (
            <button
              id="review-reveal-btn"
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={() => {
                setRevealed(true);
                speak(currentPhrase.english, settings.speechRate);
              }}
            >
              {isReaction ? '返答例を見て音読する' : '答えを見て音読する'}
            </button>
          )}

          {(revealed || evalResult) && (
            <div className="fsrs-rating-section">
              <p className="fsrs-rating-title">
                {suggestedRating
                  ? '手応えを選ぶと次回タイミングを自動調整（★がAIおすすめ）'
                  : '言えた手応えを選んでください（次回の間隔を自動計算）'}
              </p>
              <div className="fsrs-rating-grid" role="group" aria-label="FSRS自己評価">
                {RATING_OPTIONS.map((opt) => {
                  const isSuggested = suggestedRating === opt.rating;
                  return (
                    <button
                      key={opt.rating}
                      id={`review-rate-${opt.rating}`}
                      type="button"
                      className={`fsrs-rate-btn fsrs-rate-btn--${opt.tone} ${
                        isSuggested ? 'fsrs-rate-btn--suggested' : ''
                      }`}
                      onClick={() => void handleRateAndNext(opt.rating)}
                    >
                      <span className="fsrs-rate-btn__label">
                        {isSuggested ? `★ ${opt.label}` : opt.label}
                      </span>
                      <span className="fsrs-rate-btn__interval">
                        {intervalPreview[opt.rating]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {!evalResult && (
          <div className="warmup-bottom">
            <PushToTalkButton
              recorder={recorder}
              speechRecognizer={speechRecognizer}
              preferSpeechRecognition={settings.aiProvider === 'local'}
              inputMode={settings.pttInputMode}
              disabled={evaluating}
              textPlaceholder={
                isReaction
                  ? '相手への返答を英語で入力して判定...'
                  : '英語で回答を入力して判定...'
              }
              onBeforeRecord={() => {
                if (currentReactionMs === null) {
                  stampReaction();
                }
                player.unlock?.();
                player.stop();
              }}
              onRecorded={(audio) =>
                handleEvaluate({
                  type: 'audio',
                  base64: audio.base64,
                  mimeType: audio.mimeType,
                  durationMs: audio.durationMs,
                  transcript: audio.transcript,
                })
              }
              onTextSubmit={(text) => handleEvaluate({ type: 'text', text })}
              onError={(msg) => setError(msg)}
              onChangeInputMode={(mode) => void updateSettings({ pttInputMode: mode })}
            />
          </div>
        )}
      </main>
    </div>
  );
}

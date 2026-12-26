import { useState } from 'react';
import { selectQuickReviewQueue } from '../../core/phrasebook/phrasebook';
import { compareSpokenWords } from '../../core/pronunciation/wordMatch';
import type { PhraseItem, ReviewEvalResponse, TurnInput } from '../../core/types';
import { useApp } from '../context/appContextStore';
import { CheckIcon, ChevronLeftIcon, SparklesIcon, VolumeIcon } from '../components/Icons';
import { PronunciationCard } from '../components/PronunciationCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

type ReviewScreenProps = {
  onBack: () => void;
  onStartScenario: () => void;
};

export function ReviewScreen({ onBack, onStartScenario }: ReviewScreenProps) {
  const { phrases, player, recorder, settings, getAiClient, recordPhraseReview, updateSettings } = useApp();

  // Freeze queue when screen mounts so SRS updates don't reshuffle mid-session.
  const [queue] = useState<PhraseItem[]>(() => selectQuickReviewQueue(phrases, Date.now(), 3));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<ReviewEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ phrase: PhraseItem; passed: boolean }>>([]);

  const isComplete = currentIndex >= queue.length;
  const currentPhrase = queue[currentIndex];

  const speak = (text: string, rate = settings.speechRate) => {
    player.unlock?.();
    void player.speakText(text, 'en-US', { rate });
  };

  const handleEvaluate = async (input: TurnInput) => {
    if (!currentPhrase || evaluating) return;
    setError(null);
    setEvaluating(true);
    setLastAudio(input.type === 'audio' ? { base64: input.base64, mimeType: input.mimeType } : null);

    try {
      const res = await getAiClient().evaluateReview({ phrase: currentPhrase, input });
      setEvalResult(res);
      setRevealed(true);
      await recordPhraseReview(currentPhrase.id, res.passed);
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
  };

  const handleNextAfterResult = (passed: boolean) => {
    player.stop();
    setResults((prev) => [...prev, { phrase: currentPhrase, passed }]);
    setEvalResult(null);
    setLastAudio(null);
    setRevealed(false);
    setError(null);
    setCurrentIndex((i) => i + 1);
  };

  const handleSelfAssess = async (passed: boolean) => {
    if (!currentPhrase) return;
    await recordPhraseReview(currentPhrase.id, passed);
    handleNextAfterResult(passed);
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
    const passedCount = results.filter((r) => r.passed).length;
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
              STEP 3 COMPLETE
            </p>
            <h2 style={{ fontSize: 22, fontWeight: 800 }}>
              {passedCount} / {results.length} 問 クリア！
            </h2>
            <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              短時間でも声に出して思い出した表現はしっかり定着します。
            </p>

            <div className="stack-sm" style={{ textAlign: 'left', marginTop: 6 }}>
              {results.map((entry, idx) => (
                <div
                  key={`${entry.phrase.id}-${idx}`}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: entry.passed ? 'var(--coach-bg)' : 'var(--warn-bg)',
                    border: `1px solid ${entry.passed ? 'var(--coach-border)' : 'var(--warn-border)'}`,
                    fontSize: 13,
                  }}
                >
                  <div className="row-between">
                    <strong style={{ fontFamily: 'var(--font-display)' }}>{entry.phrase.english}</strong>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: entry.passed ? 'var(--coach-ink)' : 'var(--warn-ink)' }}>
                      {entry.passed ? '言えた！' : 'また復習'}
                    </span>
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {entry.phrase.japanese}
                  </p>
                </div>
              ))}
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
          <h1 className="top-bar__title">3分復習（瞬発リトライ）</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--coach">
              第 {currentIndex + 1} / {queue.length} 問
            </span>
          </div>
        </div>
      </header>

      <main className="warmup-stage">
        <div className="progress-track">
          <div className="progress-track__fill" style={{ width: `${progressPct}%`, background: 'var(--coach-ink)' }} />
        </div>

        <section className="review-card">
          <div className="row-between">
            <span className="level-badge">{currentPhrase.scenarioTitleJa}</span>
            <span className="mastery-dots" aria-label={`定着度 ${currentPhrase.masteryLevel}/3`}>
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className={`mastery-dot ${dot < currentPhrase.masteryLevel ? 'mastery-dot--filled' : ''}`}
                />
              ))}
            </span>
          </div>

          <p style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--accent-coral)' }}>
            これを英語で言ってみよう
          </p>
          <p style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.4 }}>
            {currentPhrase.japanese}
          </p>

          {revealed && (
            <div className="review-answer-box">
              <div className="row-between">
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--coach-ink)' }}>
                  お手本表現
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
            </div>
          )}

          {evalResult && (
            <div className="stack-sm">
              <div className="transcript-box">
                <div className="transcript-box__header">
                  <span>{lastAudio ? '認識された音声' : '入力した回答'}</span>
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

              <div className="review-btn-pair">
                <button
                  id="review-retry-pronunciation"
                  type="button"
                  className="btn-secondary"
                  onClick={handleRetryCurrent}
                >
                  もう一度発音し直す
                </button>
                <button
                  id="review-next-after-eval"
                  type="button"
                  className={evalResult.passed ? 'btn-sage' : 'btn-primary'}
                  onClick={() => handleNextAfterResult(evalResult.passed)}
                >
                  {currentIndex === queue.length - 1 ? '結果を見る' : '次の問題へ'}
                </button>
              </div>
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
              答えを見て音読する
            </button>
          )}

          {revealed && !evalResult && (
            <div className="review-btn-pair">
              <button
                id="review-assess-retry"
                type="button"
                className="btn-secondary"
                onClick={() => void handleSelfAssess(false)}
              >
                もう一回
              </button>
              <button
                id="review-assess-pass"
                type="button"
                className="btn-sage"
                onClick={() => void handleSelfAssess(true)}
              >
                <CheckIcon size={16} />
                言えた！
              </button>
            </div>
          )}
        </section>

        {!evalResult && (
          <div className="warmup-bottom">
            <PushToTalkButton
              recorder={recorder}
              inputMode={settings.pttInputMode}
              disabled={evaluating}
              textPlaceholder="英語で回答を入力して判定..."
              onBeforeRecord={() => {
                player.unlock?.();
                player.stop();
              }}
              onRecorded={(audio) =>
                handleEvaluate({
                  type: 'audio',
                  base64: audio.base64,
                  mimeType: audio.mimeType,
                  durationMs: audio.durationMs,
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

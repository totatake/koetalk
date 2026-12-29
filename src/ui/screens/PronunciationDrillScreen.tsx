import { useMemo, useRef, useState } from 'react';
import type { PronunciationHotspot } from '../../core/analytics/analytics';
import {
  buildPronunciationDrill,
  createPronunciationDrillSessionRecord,
  type DrillAttemptEntry,
} from '../../core/pronunciation/hotspotDrill';
import type { PronunciationEvalResponse } from '../../core/types';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, VolumeIcon } from '../components/Icons';
import { PronunciationCard } from '../components/PronunciationCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

type PronunciationDrillScreenProps = {
  hotspot: PronunciationHotspot;
  onBack: () => void;
};

function renderHighlightedSentence(sentence: string, highlight: string) {
  const cleaned = highlight.trim();
  if (!cleaned) return sentence;
  const idx = sentence.toLowerCase().indexOf(cleaned.toLowerCase());
  if (idx < 0) return sentence;
  return (
    <>
      {sentence.slice(0, idx)}
      <span className="pattern-highlight">{sentence.slice(idx, idx + cleaned.length)}</span>
      {sentence.slice(idx + cleaned.length)}
    </>
  );
}

export function PronunciationDrillScreen({ hotspot, onBack }: PronunciationDrillScreenProps) {
  const {
    sessions,
    player,
    recorder,
    speechRecognizer,
    settings,
    getAiClient,
    saveCompletedSession,
    updateSettings,
  } = useApp();

  const drillSet = useMemo(() => buildPronunciationDrill(hotspot, sessions), [hotspot, sessions]);
  const [index, setIndex] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<PronunciationEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [attemptsByItemId, setAttemptsByItemId] = useState<Record<string, DrillAttemptEntry>>({});
  const [audioBusy, setAudioBusy] = useState<'normal' | 'slow' | null>(null);
  const speakSeqRef = useRef(0);
  const [startedAt] = useState(() => Date.now());
  const savedRef = useRef(false);

  const currentItem = drillSet.items[index];
  const totalCount = drillSet.items.length;
  const isLast = index >= totalCount - 1;
  const progressPct = completed ? 100 : ((index + 1) / Math.max(1, totalCount)) * 100;

  const attemptsList = Object.values(attemptsByItemId);
  const avgScore =
    attemptsList.length > 0
      ? Math.round(
          attemptsList.reduce((sum, a) => sum + a.pronunciationFeedback.score, 0) /
            attemptsList.length
        )
      : null;

  const clearAudioBusy = () => {
    speakSeqRef.current += 1;
    setAudioBusy(null);
  };

  const speak = (text: string, rate: number, slot?: 'normal' | 'slow') => {
    const seq = ++speakSeqRef.current;
    setAudioBusy(slot ?? null);
    player.unlock?.();
    const clear = () => {
      if (speakSeqRef.current === seq) {
        setAudioBusy(null);
      }
    };
    void player
      .speakText(text, 'en-US', {
        rate,
        onStart: clear,
        onEnd: clear,
      })
      .finally(clear);
  };

  const persistDrillIfNeeded = async (attemptsSnapshot: DrillAttemptEntry[]) => {
    if (savedRef.current || attemptsSnapshot.length === 0) return;
    savedRef.current = true;
    const record = createPronunciationDrillSessionRecord({
      hotspotLabel: drillSet.hotspotLabel,
      startedAt,
      endedAt: Date.now(),
      attempts: attemptsSnapshot,
    });
    await saveCompletedSession(record);
  };

  const resetCurrentFeedback = () => {
    if (recorder.isRecording()) {
      void recorder.cancel();
    }
    clearAudioBusy();
    player.stop();
    setRecError(null);
    setEvalResult(null);
    setLastAudio(null);
  };

  const handleExit = async () => {
    resetCurrentFeedback();
    await persistDrillIfNeeded(Object.values(attemptsByItemId));
    onBack();
  };

  const handleRecorded = async (audio: RecordedAudio) => {
    if (!currentItem) return;
    setRecError(null);
    setEvaluating(true);
    setLastAudio(audio.base64 ? { base64: audio.base64, mimeType: audio.mimeType } : null);
    setEvalResult(null);

    try {
      const res = await getAiClient().evaluatePronunciation({
        targetEnglish: currentItem.english,
        targetJapanese: currentItem.japanese,
        input: {
          type: 'audio',
          base64: audio.base64,
          mimeType: audio.mimeType,
          durationMs: audio.durationMs,
          transcript: audio.transcript,
        },
      });
      setEvalResult(res);
      setAttemptsByItemId((prev) => ({
        ...prev,
        [currentItem.id]: {
          targetEnglish: currentItem.english,
          userTranscript: res.userTranscript,
          pronunciationFeedback: res.pronunciationFeedback,
        },
      }));
    } catch (err) {
      setRecError(
        err instanceof Error
          ? err.message
          : '発音チェックに失敗しました。もう一度話すか「次へ」を押してください。'
      );
    } finally {
      setEvaluating(false);
    }
  };

  const handleNext = async () => {
    resetCurrentFeedback();
    if (isLast) {
      await persistDrillIfNeeded(Object.values(attemptsByItemId));
      setCompleted(true);
      return;
    }
    setIndex((i) => i + 1);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="pron-drill-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => void handleExit()}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">発音ドリル：{drillSet.hotspotLabel}</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--roleplay">ピンポイント発音練習</span>
          </div>
        </div>

        <button
          id="pron-drill-finish-btn"
          type="button"
          className="btn-text"
          onClick={() => void handleExit()}
        >
          終了
        </button>
      </header>

      <main className="warmup-stage">
        <div
          className="progress-track"
          aria-label={completed ? '完了' : `ステップ ${index + 1} / ${totalCount}`}
        >
          <div className="progress-track__fill" style={{ width: `${progressPct}%` }} />
        </div>

        {completed ? (
          <section className="warmup-card" aria-live="polite" style={{ textAlign: 'center', gap: 12 }}>
            <p className="warmup-card__step">DRILL COMPLETE</p>
            <h2 style={{ fontSize: 19, fontWeight: 800, color: 'var(--ink-primary)', margin: 0 }}>
              「{drillSet.hotspotLabel}」お疲れさまでした！
            </h2>
            <p className="warmup-card__ja">
              {attemptsList.length > 0
                ? `${attemptsList.length} 問を録音チェック${avgScore !== null ? ` · 平均 ${avgScore} 点` : ''}`
                : 'お手本チェックを完了しました。'}
            </p>
            {avgScore !== null && avgScore >= 85 && (
              <div className="warmup-feedback" style={{ alignSelf: 'center' }}>
                <CheckIcon size={15} />
                クリア！安定してきました（「改善中」に反映されます）
              </div>
            )}
            <div className="warmup-card__tip" style={{ textAlign: 'left' }}>
              <strong>コツのおさらい：</strong>
              {drillSet.summaryTipJa}
            </div>
            <button
              id="pron-drill-complete-btn"
              type="button"
              className="btn-primary"
              style={{ width: '100%', marginTop: 4 }}
              onClick={onBack}
            >
              記録画面へ戻る
            </button>
          </section>
        ) : (
          currentItem && (
            <>
              <section className="warmup-card" aria-live="polite">
                <div className="row-between" style={{ width: '100%', gap: 8 }}>
                  <p className="warmup-card__step" style={{ margin: 0 }}>
                    DRILL {index + 1} / {totalCount}
                  </p>
                  <span
                    className={`level-badge ${
                      currentItem.fromHistory ? 'level-badge--intermediate' : ''
                    }`}
                  >
                    {currentItem.fromHistory ? '過去の会話から再挑戦' : '定番ミニマルペア練習'}
                  </span>
                </div>

                <p className="warmup-card__en">
                  {renderHighlightedSentence(currentItem.english, currentItem.focusWord)}
                </p>
                <p className="warmup-card__ja">{currentItem.japanese}</p>

                <div className="warmup-audio-row">
                  <button
                    id="pron-drill-play-normal"
                    type="button"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => speak(currentItem.english, settings.speechRate, 'normal')}
                  >
                    <VolumeIcon size={17} />
                    {audioBusy === 'normal' ? '準備中...' : 'お手本を聞く'}
                  </button>
                  <button
                    id="pron-drill-play-slow"
                    type="button"
                    className="btn-secondary"
                    onClick={() => speak(currentItem.english, 0.75, 'slow')}
                  >
                    {audioBusy === 'slow' ? '...' : '0.75x'}
                  </button>
                </div>

                <div className="warmup-card__tip">
                  <strong>ワンポイント：</strong>
                  {currentItem.tipJa}
                </div>

                {evaluating && (
                  <div
                    className="typing-indicator"
                    role="status"
                    style={{ alignSelf: 'center', marginTop: 4 }}
                  >
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                    <span style={{ marginLeft: 4 }}>音声認識と発音をチェック中...</span>
                  </div>
                )}

                {evalResult && (
                  <div className="warmup-eval-stack">
                    <div className="transcript-box">
                      <div className="transcript-box__header">
                        <span>認識された音声</span>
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
                        {evalResult.userTranscript || '（音声をうまく聞き取れませんでした）'}
                      </p>
                    </div>

                    <PronunciationCard
                      feedback={evalResult.pronunciationFeedback}
                      targetEnglish={currentItem.english}
                      spokenTranscript={evalResult.userTranscript}
                      onSpeakWord={(word) => speak(word, 0.75)}
                    />
                  </div>
                )}

                {recError && (
                  <p style={{ fontSize: 12, color: 'var(--warn-ink)', marginTop: 4 }}>{recError}</p>
                )}
              </section>

              <div className="warmup-bottom">
                <PushToTalkButton
                  recorder={recorder}
                  speechRecognizer={speechRecognizer}
                  preferSpeechRecognition={settings.aiProvider === 'local'}
                  inputMode={settings.pttInputMode}
                  disabled={evaluating}
                  allowTextInput={false}
                  onBeforeRecord={() => {
                    player.unlock?.();
                    player.stop();
                  }}
                  onRecorded={handleRecorded}
                  onError={(msg) => setRecError(msg)}
                  onChangeInputMode={(mode) => void updateSettings({ pttInputMode: mode })}
                />

                <button
                  id="pron-drill-next-btn"
                  type="button"
                  className="btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => void handleNext()}
                >
                  {isLast ? 'ドリルを完了する' : '次のフレーズへ'}
                  <ChevronRightIcon size={18} />
                </button>
              </div>
            </>
          )
        )}
      </main>
    </div>
  );
}

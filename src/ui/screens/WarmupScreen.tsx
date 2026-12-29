import { useEffect, useMemo, useRef, useState } from 'react';
import { buildPatternDrillForScenario } from '../../core/scenarios/patternDrill';
import type { PronunciationEvalResponse, Scenario } from '../../core/types';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  HelpCircleIcon,
  VolumeIcon,
} from '../components/Icons';
import { PronunciationCard } from '../components/PronunciationCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

const PATTERN_SPRINT_MS = 30000;

type WarmupScreenProps = {
  scenario: Scenario;
  onBack: () => void;
  onComplete: () => void;
};

function renderHighlightedSentence(sentence: string, highlight: string) {
  const idx = sentence.toLowerCase().indexOf(highlight.toLowerCase());
  if (idx < 0) return sentence;
  return (
    <>
      {sentence.slice(0, idx)}
      <span className="pattern-highlight">{sentence.slice(idx, idx + highlight.length)}</span>
      {sentence.slice(idx + highlight.length)}
    </>
  );
}

export function WarmupScreen({ scenario, onBack, onComplete }: WarmupScreenProps) {
  const {
    player,
    recorder,
    speechRecognizer,
    settings,
    getAiClient,
    updateSettings,
    openSentenceTutor,
  } = useApp();
  const [mode, setMode] = useState<'phrases' | 'pattern'>('phrases');
  const [index, setIndex] = useState(0);
  const [patternIndex, setPatternIndex] = useState(0);
  const [practicedIds, setPracticedIds] = useState<string[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<PronunciationEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [audioBusy, setAudioBusy] = useState<'normal' | 'slow' | null>(null);
  const [hidePatternEnglish, setHidePatternEnglish] = useState(false);
  const [patternRevealed, setPatternRevealed] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerRemainingMs, setTimerRemainingMs] = useState(PATTERN_SPRINT_MS);
  const [timerFinishedElapsedMs, setTimerFinishedElapsedMs] = useState<number | null>(null);
  const speakSeqRef = useRef(0);

  const patternDrill = useMemo(() => buildPatternDrillForScenario(scenario), [scenario]);

  const phrases = scenario.warmupPhrases;
  const isPatternMode = mode === 'pattern';
  const currentPhrase = phrases[index];
  const currentSlot = patternDrill.items[patternIndex];
  const activeId = isPatternMode ? currentSlot.id : currentPhrase.id;
  const activeEnglish = isPatternMode ? currentSlot.fullEnglish : currentPhrase.english;
  const activeJapanese = isPatternMode ? currentSlot.fullJapanese : currentPhrase.japanese;
  const activeTip = isPatternMode ? patternDrill.tipJa : currentPhrase.tipJa;
  const totalCount = isPatternMode ? patternDrill.items.length : phrases.length;
  const activeIndex = isPatternMode ? patternIndex : index;
  const isLast = activeIndex === totalCount - 1;
  const hasPracticed = practicedIds.includes(activeId);
  const progressPct = ((activeIndex + 1) / totalCount) * 100;

  useEffect(() => {
    if (!timerRunning || !isPatternMode) return;
    const id = window.setInterval(() => {
      setTimerRemainingMs((prev) => {
        if (prev <= 100) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 100;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [timerRunning, isPatternMode]);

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

  const resetCurrentFeedback = () => {
    if (recorder.isRecording()) {
      void recorder.cancel();
    }
    clearAudioBusy();
    player.stop();
    setRecError(null);
    setEvalResult(null);
    setLastAudio(null);
    setPatternRevealed(false);
  };

  const handleModeSwitch = (nextMode: 'phrases' | 'pattern') => {
    if (nextMode === mode) return;
    resetCurrentFeedback();
    if (nextMode !== 'pattern') {
      setTimerRunning(false);
      setTimerRemainingMs(PATTERN_SPRINT_MS);
      setTimerFinishedElapsedMs(null);
    }
    setMode(nextMode);
  };

  const handleRecorded = async (audio: RecordedAudio) => {
    setRecError(null);
    setEvaluating(true);
    setLastAudio(audio.base64 ? { base64: audio.base64, mimeType: audio.mimeType } : null);
    setEvalResult(null);

    try {
      const res = await getAiClient().evaluatePronunciation({
        targetEnglish: activeEnglish,
        targetJapanese: activeJapanese,
        input: {
          type: 'audio',
          base64: audio.base64,
          mimeType: audio.mimeType,
          durationMs: audio.durationMs,
          transcript: audio.transcript,
        },
      });
      setEvalResult(res);
      setPracticedIds((prev) => (prev.includes(activeId) ? prev : [...prev, activeId]));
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

  const handleNext = () => {
    const finishingPatternSprint = isPatternMode && isLast && (timerRunning || timerRemainingMs < PATTERN_SPRINT_MS);
    if (finishingPatternSprint && timerFinishedElapsedMs === null) {
      setTimerFinishedElapsedMs(PATTERN_SPRINT_MS - timerRemainingMs);
      setTimerRunning(false);
    }
    resetCurrentFeedback();

    if (isLast) {
      onComplete();
    } else if (isPatternMode) {
      setPatternIndex((i) => i + 1);
    } else {
      setIndex((i) => i + 1);
    }
  };

  const handleTogglePatternTimer = () => {
    if (timerRunning) {
      setTimerRunning(false);
      return;
    }
    if (timerRemainingMs <= 0) {
      setTimerRemainingMs(PATTERN_SPRINT_MS);
      setTimerFinishedElapsedMs(null);
    }
    setTimerRunning(true);
  };

  const handleResetPatternTimer = () => {
    setTimerRunning(false);
    setTimerRemainingMs(PATTERN_SPRINT_MS);
    setTimerFinishedElapsedMs(null);
  };

  const showPatternVeil =
    isPatternMode && hidePatternEnglish && !patternRevealed && !evalResult;
  const sprintProgressPct = (timerRemainingMs / PATTERN_SPRINT_MS) * 100;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="warmup-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => {
            clearAudioBusy();
            player.stop();
            void recorder.cancel();
            onBack();
          }}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">{scenario.titleJa}</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--roleplay">Step 1 · 音読ウォームアップ</span>
          </div>
        </div>

        <button
          id="warmup-skip-btn"
          type="button"
          className="btn-text"
          onClick={() => {
            clearAudioBusy();
            player.stop();
            void recorder.cancel();
            onComplete();
          }}
        >
          スキップ
        </button>
      </header>

      <main className="warmup-stage">
        <div className="segmented-control" style={{ marginBottom: 12 }} role="tablist" aria-label="ウォームアップ形式">
          <button
            id="warmup-mode-phrases"
            type="button"
            role="tab"
            aria-selected={!isPatternMode}
            className={`segmented-control__item ${!isPatternMode ? 'segmented-control__item--active' : ''}`}
            onClick={() => handleModeSwitch('phrases')}
          >
            定番フレーズ音読
          </button>
          <button
            id="warmup-mode-pattern"
            type="button"
            role="tab"
            aria-selected={isPatternMode}
            className={`segmented-control__item ${isPatternMode ? 'segmented-control__item--active' : ''}`}
            onClick={() => handleModeSwitch('pattern')}
          >
            30秒パターン5連発
          </button>
        </div>

        <div className="progress-track" aria-label={`ステップ ${activeIndex + 1} / ${totalCount}`}>
          <div className="progress-track__fill" style={{ width: `${progressPct}%` }} />
        </div>

        <section className="warmup-card" aria-live="polite">
          {isPatternMode && (
            <div className="pattern-frame-box">
              <p className="pattern-frame-box__template">{patternDrill.patternTemplate}</p>
              <p className="pattern-frame-box__meaning">{patternDrill.patternMeaningJa}</p>
              <div className="pattern-slots-row" aria-hidden="true">
                {patternDrill.items.map((slot, idx) => (
                  <span
                    key={slot.id}
                    className={`pattern-slot-dot ${
                      idx === patternIndex
                        ? 'pattern-slot-dot--current'
                        : idx < patternIndex || practicedIds.includes(slot.id)
                          ? 'pattern-slot-dot--done'
                          : ''
                    }`}
                  />
                ))}
              </div>

              <div className="pattern-sprint-bar">
                <div className="pattern-sprint-bar__actions">
                  <button
                    id="pattern-hide-english-toggle"
                    type="button"
                    className={`pattern-sprint-btn ${hidePatternEnglish ? 'pattern-sprint-btn--active' : ''}`}
                    aria-pressed={hidePatternEnglish}
                    onClick={() => {
                      setHidePatternEnglish((prev) => !prev);
                      setPatternRevealed(false);
                    }}
                  >
                    {hidePatternEnglish ? '英文隠し ON' : '英文を隠して即答'}
                  </button>
                  <button
                    id="pattern-timer-toggle"
                    type="button"
                    className={`pattern-sprint-btn ${timerRunning ? 'pattern-sprint-btn--running' : ''}`}
                    onClick={handleTogglePatternTimer}
                  >
                    {timerRunning
                      ? '一時停止'
                      : timerRemainingMs <= 0
                        ? 'もう1回30秒'
                        : timerRemainingMs < PATTERN_SPRINT_MS
                          ? '再開'
                          : '30秒スタート'}
                  </button>
                  {timerRemainingMs < PATTERN_SPRINT_MS && (
                    <button
                      type="button"
                      className="btn-text"
                      style={{ fontSize: 11, padding: '2px 5px' }}
                      onClick={handleResetPatternTimer}
                    >
                      リセット
                    </button>
                  )}
                </div>

                <div className="pattern-sprint-bar__status">
                  <span>
                    {timerFinishedElapsedMs !== null
                      ? `5問完了！${(timerFinishedElapsedMs / 1000).toFixed(1)}秒`
                      : timerRemainingMs <= 0
                        ? '30秒経過・続けてOK'
                        : `残り ${(timerRemainingMs / 1000).toFixed(1)}秒`}
                  </span>
                </div>
                <div className="pattern-sprint-progress" aria-hidden="true">
                  <div
                    className="pattern-sprint-progress__fill"
                    style={{
                      width: `${sprintProgressPct}%`,
                      background:
                        timerRemainingMs <= 5000 ? 'var(--accent-coral)' : 'var(--coach-ink)',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <p className="warmup-card__step">
            {isPatternMode
              ? `PATTERN ${patternIndex + 1} / ${patternDrill.items.length} · 「${currentSlot.slotJa}」`
              : `WARMUP ${index + 1} / ${phrases.length}`}
          </p>

          {showPatternVeil ? (
            <div className="pattern-veil-box">
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
                日本語と型を見て声に出してみよう
              </p>
              <button
                id="pattern-reveal-btn"
                type="button"
                className="btn-secondary"
                style={{ minHeight: 34, fontSize: 12.5, padding: '4px 12px' }}
                onClick={() => setPatternRevealed(true)}
              >
                答えを見る
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <p className="warmup-card__en" style={{ margin: 0 }}>
                {isPatternMode
                  ? renderHighlightedSentence(currentSlot.fullEnglish, currentSlot.highlightWord)
                  : currentPhrase.english}
              </p>
              {isPatternMode && hidePatternEnglish && !evalResult && (
                <button
                  id="pattern-reveal-btn"
                  type="button"
                  className="btn-text"
                  style={{ fontSize: 11.5, padding: '2px 8px' }}
                  onClick={() => setPatternRevealed(false)}
                >
                  もう一度隠す
                </button>
              )}
            </div>
          )}

          <p className="warmup-card__ja">{activeJapanese}</p>

          <div className="warmup-audio-row">
            <button
              id="warmup-play-normal"
              type="button"
              className="btn-secondary"
              style={{ flex: 1 }}
              onClick={() => speak(activeEnglish, settings.speechRate, 'normal')}
            >
              <VolumeIcon size={17} />
              {audioBusy === 'normal' ? '準備中...' : 'お手本を聞く'}
            </button>
            <button
              id="warmup-play-slow"
              type="button"
              className="btn-secondary"
              onClick={() => speak(activeEnglish, 0.75, 'slow')}
            >
              {audioBusy === 'slow' ? '...' : '0.75x'}
            </button>
          </div>

          <div className="warmup-card__tip">
            <div className="row-between" style={{ gap: 8, alignItems: 'flex-start' }}>
              <span>
                <strong>ワンポイント：</strong>
                {activeTip}
              </span>
              {!showPatternVeil && (
                <button
                  id="warmup-tutor-btn"
                  type="button"
                  className="msg-audio-btn msg-tutor-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => {
                    setTimerRunning(false);
                    openSentenceTutor({
                      english: activeEnglish,
                      japanese: activeJapanese,
                      tipJa: activeTip,
                      scenarioId: scenario.id,
                      scenarioTitleJa: scenario.titleJa,
                      contextJa: isPatternMode
                        ? `ウォームアップ・パターン「${patternDrill.patternTemplate}」`
                        : 'ウォームアップ例文',
                    });
                  }}
                >
                  <HelpCircleIcon size={13} />
                  解説・質問
                </button>
              )}
            </div>
          </div>

          {evaluating && (
            <div className="typing-indicator" role="status" style={{ alignSelf: 'center', marginTop: 4 }}>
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
                targetEnglish={activeEnglish}
                spokenTranscript={evalResult.userTranscript}
                onSpeakWord={(word) => speak(word, 0.75)}
              />
            </div>
          )}

          {!evalResult && hasPracticed && (
            <div className="warmup-feedback">
              <CheckIcon size={15} />
              ナイス発音！声に出せました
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
            id="warmup-next-btn"
            type="button"
            className="btn-primary"
            onClick={handleNext}
          >
            {isLast
              ? 'ロールプレイをはじめる'
              : isPatternMode
                ? '言えた・次へ'
                : '声に出した・次へ'}
            <ChevronRightIcon size={18} />
          </button>
        </div>
      </main>
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import { buildPatternDrillForScenario } from '../../core/scenarios/patternDrill';
import type { PronunciationEvalResponse, Scenario } from '../../core/types';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, VolumeIcon } from '../components/Icons';
import { PronunciationCard } from '../components/PronunciationCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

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
  const { player, recorder, speechRecognizer, settings, getAiClient, updateSettings } = useApp();
  const [mode, setMode] = useState<'phrases' | 'pattern'>('phrases');
  const [index, setIndex] = useState(0);
  const [patternIndex, setPatternIndex] = useState(0);
  const [practicedIds, setPracticedIds] = useState<string[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<PronunciationEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [audioBusy, setAudioBusy] = useState<'normal' | 'slow' | null>(null);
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
  };

  const handleModeSwitch = (nextMode: 'phrases' | 'pattern') => {
    if (nextMode === mode) return;
    resetCurrentFeedback();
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
    resetCurrentFeedback();

    if (isLast) {
      onComplete();
    } else if (isPatternMode) {
      setPatternIndex((i) => i + 1);
    } else {
      setIndex((i) => i + 1);
    }
  };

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
            </div>
          )}

          <p className="warmup-card__step">
            {isPatternMode
              ? `PATTERN ${patternIndex + 1} / ${patternDrill.items.length} · 「${currentSlot.slotJa}」`
              : `WARMUP ${index + 1} / ${phrases.length}`}
          </p>
          <p className="warmup-card__en">
            {isPatternMode
              ? renderHighlightedSentence(currentSlot.fullEnglish, currentSlot.highlightWord)
              : currentPhrase.english}
          </p>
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
            <strong>ワンポイント：</strong>
            {activeTip}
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

import { useState } from 'react';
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

export function WarmupScreen({ scenario, onBack, onComplete }: WarmupScreenProps) {
  const { player, recorder, speechRecognizer, settings, getAiClient, updateSettings } = useApp();
  const [index, setIndex] = useState(0);
  const [practicedIds, setPracticedIds] = useState<string[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<PronunciationEvalResponse | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string } | null>(null);
  const [recError, setRecError] = useState<string | null>(null);

  const phrases = scenario.warmupPhrases;
  const current = phrases[index];
  const isLast = index === phrases.length - 1;
  const hasPracticed = practicedIds.includes(current.id);
  const progressPct = ((index + 1) / phrases.length) * 100;

  const speak = (text: string, rate: number) => {
    player.unlock?.();
    void player.speakText(text, 'en-US', { rate });
  };

  const handleRecorded = async (audio: RecordedAudio) => {
    setRecError(null);
    setEvaluating(true);
    setLastAudio(audio.base64 ? { base64: audio.base64, mimeType: audio.mimeType } : null);
    setEvalResult(null);

    try {
      const res = await getAiClient().evaluatePronunciation({
        targetEnglish: current.english,
        targetJapanese: current.japanese,
        input: {
          type: 'audio',
          base64: audio.base64,
          mimeType: audio.mimeType,
          durationMs: audio.durationMs,
          transcript: audio.transcript,
        },
      });
      setEvalResult(res);
      setPracticedIds((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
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
    if (recorder.isRecording()) {
      void recorder.cancel();
    }
    player.stop();
    setRecError(null);
    setEvalResult(null);
    setLastAudio(null);

    if (isLast) {
      onComplete();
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
            player.stop();
            void recorder.cancel();
            onComplete();
          }}
        >
          スキップ
        </button>
      </header>

      <main className="warmup-stage">
        <div className="progress-track" aria-label={`フレーズ ${index + 1} / ${phrases.length}`}>
          <div className="progress-track__fill" style={{ width: `${progressPct}%` }} />
        </div>

        <section className="warmup-card" aria-live="polite">
          <p className="warmup-card__step">
            WARMUP {index + 1} / {phrases.length}
          </p>
          <p className="warmup-card__en">{current.english}</p>
          <p className="warmup-card__ja">{current.japanese}</p>

          <div className="warmup-audio-row">
            <button
              id="warmup-play-normal"
              type="button"
              className="btn-secondary"
              style={{ flex: 1 }}
              onClick={() => speak(current.english, settings.speechRate)}
            >
              <VolumeIcon size={17} />
              お手本を聞く
            </button>
            <button
              id="warmup-play-slow"
              type="button"
              className="btn-secondary"
              onClick={() => speak(current.english, 0.75)}
            >
              0.75x
            </button>
          </div>

          <div className="warmup-card__tip">
            <strong>ワンポイント：</strong>
            {current.tipJa}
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
                targetEnglish={current.english}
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
            {isLast ? 'ロールプレイをはじめる' : '声に出した・次へ'}
            <ChevronRightIcon size={18} />
          </button>
        </div>
      </main>
    </div>
  );
}

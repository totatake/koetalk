import { useState } from 'react';
import type { Scenario } from '../../core/types';
import { useApp } from '../context/appContextStore';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, MicIcon, VolumeIcon } from '../components/Icons';

type WarmupScreenProps = {
  scenario: Scenario;
  onBack: () => void;
  onComplete: () => void;
};

export function WarmupScreen({ scenario, onBack, onComplete }: WarmupScreenProps) {
  const { player, recorder, settings } = useApp();
  const [index, setIndex] = useState(0);
  const [practicedIds, setPracticedIds] = useState<string[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  const phrases = scenario.warmupPhrases;
  const current = phrases[index];
  const isLast = index === phrases.length - 1;
  const hasPracticed = practicedIds.includes(current.id);
  const progressPct = ((index + 1) / phrases.length) * 100;

  const speak = (rate: number) => {
    player.unlock?.();
    void player.speakText(current.english, 'en-US', { rate });
  };

  const handleTogglePracticeMic = async () => {
    setRecError(null);
    player.unlock?.();

    if (isRecording) {
      setIsRecording(false);
      try {
        await recorder.stop();
        setPracticedIds((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
      } catch (err) {
        setRecError(err instanceof Error ? err.message : 'もう少し長めに声に出してみましょう。');
      }
      return;
    }

    try {
      await recorder.start();
      setIsRecording(true);
    } catch (err) {
      setRecError(
        err instanceof Error
          ? err.message
          : 'マイクが使えない場合はそのまま声に出して「次へ」を押せます。'
      );
    }
  };

  const handleNext = () => {
    if (isRecording) {
      void recorder.cancel();
      setIsRecording(false);
    }
    player.stop();
    setRecError(null);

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
              onClick={() => speak(settings.speechRate)}
            >
              <VolumeIcon size={17} />
              お手本を聞く
            </button>
            <button
              id="warmup-play-slow"
              type="button"
              className="btn-secondary"
              onClick={() => speak(0.75)}
            >
              0.75x
            </button>
          </div>

          <div className="warmup-card__tip">
            <strong>ワンポイント：</strong>
            {current.tipJa}
          </div>

          {hasPracticed && (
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
          <button
            id="warmup-mic-btn"
            type="button"
            className={`ptt-button ${isRecording ? 'ptt-button--recording' : ''}`}
            onClick={() => void handleTogglePracticeMic()}
            aria-label={isRecording ? '録音を止める' : '声に出して練習する'}
          >
            <MicIcon size={25} />
          </button>
          <p className="ptt-caption">
            {isRecording
              ? '読み終わったらもう一度タップ'
              : 'タップして声に出す練習（スキップして進んでもOK）'}
          </p>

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

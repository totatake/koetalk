import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AudioRecorder, RecordedAudio } from '../../ports/AudioRecorder';
import { HelpCircleIcon, KeyboardIcon, MicIcon, SendIcon, XIcon } from './Icons';

type PushToTalkButtonProps = {
  recorder: AudioRecorder;
  inputMode: 'hold' | 'toggle';
  disabled?: boolean;
  allowTextInput?: boolean;
  showJapaneseHelper?: boolean;
  textPlaceholder?: string;
  onRecorded: (audio: RecordedAudio) => void | Promise<void>;
  onTextSubmit?: (text: string) => void | Promise<void>;
  onError?: (message: string) => void;
  onBeforeRecord?: () => void;
  defaultTextOpen?: boolean;
};

export function PushToTalkButton({
  recorder,
  inputMode,
  disabled = false,
  allowTextInput = true,
  showJapaneseHelper = false,
  textPlaceholder = '英語または日本語で入力...',
  onRecorded,
  onTextSubmit,
  onError,
  onBeforeRecord,
  defaultTextOpen = false,
}: PushToTalkButtonProps) {
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [textOpen, setTextOpen] = useState(defaultTextOpen);
  const [draft, setDraft] = useState('');

  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const startingRef = useRef(false);
  const activePointerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
      if (recorder.isRecording()) {
        void recorder.cancel();
      }
    };
  }, [clearTimer, recorder]);

  const startRecording = useCallback(async () => {
    if (disabled || recording || startingRef.current) return;
    startingRef.current = true;
    onBeforeRecord?.();
    try {
      await recorder.start((nextLevel) => setLevel(nextLevel));
      setRecording(true);
      setElapsedSec(0);
      const started = Date.now();
      clearTimer();
      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - started) / 1000);
      }, 100);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '録音を開始できませんでした。');
    } finally {
      startingRef.current = false;
    }
  }, [clearTimer, disabled, onBeforeRecord, onError, recorder, recording]);

  const stopAndSend = useCallback(async () => {
    if (!recorder.isRecording() && !recording) return;
    clearTimer();
    setRecording(false);
    setLevel(0);
    try {
      const audio = await recorder.stop();
      await onRecorded(audio);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '録音を処理できませんでした。');
    }
  }, [clearTimer, onError, onRecorded, recorder, recording]);

  const cancelRecording = useCallback(async () => {
    clearTimer();
    setRecording(false);
    setLevel(0);
    await recorder.cancel();
  }, [clearTimer, recorder]);

  // Desktop Space key shortcut when not typing in an input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || disabled || textOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      if (inputMode === 'hold') {
        void startRecording();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || inputMode !== 'hold') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (recording) {
        e.preventDefault();
        void stopAndSend();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [disabled, inputMode, recording, startRecording, stopAndSend, textOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (inputMode === 'toggle') return;
    e.preventDefault();
    activePointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    void startRecording();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (inputMode === 'toggle') return;
    if (activePointerRef.current !== null && e.pointerId !== activePointerRef.current) return;
    activePointerRef.current = null;
    if (recording || startingRef.current) {
      void stopAndSend();
    }
  };

  const handleClick = () => {
    if (disabled || inputMode !== 'toggle') return;
    if (recording) {
      void stopAndSend();
    } else {
      void startRecording();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || disabled || !onTextSubmit) return;
    setDraft('');
    await onTextSubmit(cleaned);
  };

  const openJapaneseHelper = () => {
    setTextOpen(true);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const barHeights = [0.45, 0.78, 1.0, 0.68, 0.5].map((multiplier) => {
    const dynamic = recording ? Math.max(6, Math.round(6 + level * 18 * multiplier)) : 6;
    return `${Math.min(22, dynamic)}px`;
  });

  return (
    <div className="ptt-container">
      {recording && (
        <div className="ptt-recording-banner" role="status" aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="ptt-waveform" aria-hidden="true">
              {barHeights.map((h, i) => (
                <span key={i} className="ptt-waveform__bar" style={{ height: h }} />
              ))}
            </div>
            <span>録音中 {elapsedSec.toFixed(1)}s</span>
          </div>
          <button
            type="button"
            className="btn-text"
            onClick={() => void cancelRecording()}
            style={{ color: 'var(--accent-coral)' }}
          >
            <XIcon size={14} />
            キャンセル
          </button>
        </div>
      )}

      {textOpen && allowTextInput && onTextSubmit ? (
        <form className="text-input-form" onSubmit={handleSubmit}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTextOpen(false)}
            aria-label="音声入力に戻る"
            title="音声入力に戻る"
          >
            <MicIcon size={18} />
          </button>
          <input
            ref={inputRef}
            id="ptt-text-input"
            type="text"
            className="text-input-field"
            placeholder={textPlaceholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={disabled}
            autoComplete="off"
          />
          <button
            id="ptt-text-send"
            type="submit"
            className="send-circle-btn"
            disabled={disabled || !draft.trim()}
            aria-label="送信"
          >
            <SendIcon size={17} />
          </button>
        </form>
      ) : (
        <>
          <div className="ptt-row">
            <div className="ptt-left">
              {showJapaneseHelper && allowTextInput && (
                <button
                  id="ptt-ja-helper-btn"
                  type="button"
                  className="helper-ja-pill"
                  onClick={openJapaneseHelper}
                  disabled={disabled}
                >
                  <HelpCircleIcon size={14} />
                  日本語で聞く
                </button>
              )}
            </div>

            <button
              id="ptt-mic-button"
              type="button"
              className={`ptt-button ${recording ? 'ptt-button--recording' : ''}`}
              disabled={disabled}
              aria-label={
                recording
                  ? '録音中。離して送信'
                  : inputMode === 'hold'
                    ? '押している間だけ録音'
                    : 'タップして録音開始・停止'
              }
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onContextMenu={(e) => e.preventDefault()}
              onClick={handleClick}
            >
              <MicIcon size={26} />
            </button>

            <div className="ptt-right">
              {allowTextInput && onTextSubmit && (
                <button
                  id="ptt-keyboard-toggle"
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    setTextOpen(true);
                    setTimeout(() => inputRef.current?.focus(), 40);
                  }}
                  disabled={disabled}
                  aria-label="テキスト入力に切替"
                  title="テキスト入力に切替"
                >
                  <KeyboardIcon size={18} />
                </button>
              )}
            </div>
          </div>
          <p className="ptt-caption">
            {recording
              ? inputMode === 'hold'
                ? '話し終わったら指を離して送信'
                : '話し終わったらもう一度タップして送信'
              : inputMode === 'hold'
                ? '押している間だけ録音（日本語のまま話してもOK）'
                : 'タップして録音開始（日本語のまま話してもOK）'}
          </p>
        </>
      )}
    </div>
  );
}

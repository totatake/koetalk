import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AudioRecorder, RecordedAudio } from '../../ports/AudioRecorder';
import type { SpeechRecognizer } from '../../ports/SpeechRecognizer';
import { HelpCircleIcon, KeyboardIcon, MicIcon, SendIcon, XIcon } from './Icons';

type PushToTalkButtonProps = {
  recorder: AudioRecorder;
  speechRecognizer?: SpeechRecognizer;
  preferSpeechRecognition?: boolean;
  inputMode: 'hold' | 'toggle';
  disabled?: boolean;
  allowTextInput?: boolean;
  showJapaneseHelper?: boolean;
  textPlaceholder?: string;
  onRecorded: (audio: RecordedAudio) => void | Promise<void>;
  onTextSubmit?: (text: string) => void | Promise<void>;
  onError?: (message: string) => void;
  onBeforeRecord?: () => void;
  onChangeInputMode?: (mode: 'hold' | 'toggle') => void;
  defaultTextOpen?: boolean;
  handsFreeEnabled?: boolean;
  handsFreeActive?: boolean;
  handsFreeStatusText?: string | null;
  onToggleHandsFree?: () => void;
};

export function PushToTalkButton({
  recorder,
  speechRecognizer,
  preferSpeechRecognition = false,
  inputMode,
  disabled = false,
  allowTextInput = true,
  showJapaneseHelper = false,
  textPlaceholder = '英語または日本語で入力...',
  onRecorded,
  onTextSubmit,
  onError,
  onBeforeRecord,
  onChangeInputMode,
  defaultTextOpen = false,
  handsFreeEnabled = false,
  handsFreeActive = false,
  handsFreeStatusText = null,
  onToggleHandsFree,
}: PushToTalkButtonProps) {
  const [recording, setRecording] = useState(false);
  const [holding, setHolding] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [textOpen, setTextOpen] = useState(defaultTextOpen);
  const [draft, setDraft] = useState('');

  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const startingRef = useRef(false);
  const releaseRequestedRef = useRef(false);
  const unmountedRef = useRef(false);
  const recordingRef = useRef(false);
  const holdLockActiveRef = useRef(false);
  const activePointerRef = useRef<number | null>(null);
  const sttStartedAtRef = useRef(0);
  const usingSttRef = useRef(false);

  const useStt = Boolean(preferSpeechRecognition && speechRecognizer?.isSupported());
  const showMicButton = !(textOpen && allowTextInput && Boolean(onTextSubmit));

  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const beginHoldLock = useCallback(() => {
    holdLockActiveRef.current = true;
    setHolding(true);
    if (typeof document !== 'undefined') {
      document.body.classList.add('is-ptt-holding');
    }
    if (typeof window !== 'undefined') {
      window.getSelection?.()?.removeAllRanges?.();
    }
  }, []);

  const endHoldLock = useCallback(() => {
    holdLockActiveRef.current = false;
    setHolding(false);
    if (typeof document !== 'undefined') {
      document.body.classList.remove('is-ptt-holding');
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      holdLockActiveRef.current = false;
      if (typeof document !== 'undefined') {
        document.body.classList.remove('is-ptt-holding');
      }
      clearTimer();
      if (usingSttRef.current) {
        speechRecognizer?.cancel();
        usingSttRef.current = false;
      } else if (recorder.isRecording()) {
        void recorder.cancel();
      }
    };
  }, [clearTimer, recorder, speechRecognizer]);

  const startRecording = useCallback(async () => {
    if (disabled || recordingRef.current || startingRef.current) return;
    startingRef.current = true;
    releaseRequestedRef.current = false;
    onBeforeRecord?.();

    if (useStt && speechRecognizer) {
      usingSttRef.current = true;
      sttStartedAtRef.current = Date.now();
      setRecording(true);
      setElapsedSec(0);
      clearTimer();
      const started = sttStartedAtRef.current;
      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - started) / 1000);
        setLevel(0.35 + ((Date.now() - started) % 600) / 1200);
      }, 100);
      startingRef.current = false;

      try {
        const transcript = await speechRecognizer.start('en-US');
        if (unmountedRef.current || !usingSttRef.current) return;
        const durationMs = Date.now() - sttStartedAtRef.current;
        usingSttRef.current = false;
        clearTimer();
        setRecording(false);
        setLevel(0);
        endHoldLock();
        await onRecorded({
          base64: '',
          mimeType: 'audio/webm',
          durationMs,
          transcript,
        });
      } catch (err) {
        usingSttRef.current = false;
        clearTimer();
        setRecording(false);
        setLevel(0);
        endHoldLock();
        if (!unmountedRef.current) {
          onError?.(err instanceof Error ? err.message : '音声認識を開始できませんでした。');
        }
      }
      return;
    }

    try {
      await recorder.start((nextLevel) => setLevel(nextLevel));
      if (unmountedRef.current) {
        void recorder.cancel();
        return;
      }
      if (releaseRequestedRef.current) {
        releaseRequestedRef.current = false;
        await recorder.cancel();
        endHoldLock();
        onError?.('録音が短すぎました。ボタンを押したまま少し長めに話してみてください。');
        return;
      }
      setRecording(true);
      setElapsedSec(0);
      if (
        inputMode === 'hold' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore unsupported vibration errors.
        }
      }
      const started = Date.now();
      clearTimer();
      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - started) / 1000);
      }, 100);
    } catch (err) {
      endHoldLock();
      if (!unmountedRef.current) {
        onError?.(err instanceof Error ? err.message : '録音を開始できませんでした。');
      }
    } finally {
      startingRef.current = false;
    }
  }, [
    clearTimer,
    disabled,
    endHoldLock,
    inputMode,
    onBeforeRecord,
    onError,
    onRecorded,
    recorder,
    speechRecognizer,
    useStt,
  ]);

  const stopAndSend = useCallback(async () => {
    if (usingSttRef.current && speechRecognizer) {
      speechRecognizer.stop();
      return;
    }
    if (!recorder.isRecording() && !recordingRef.current) return;
    clearTimer();
    setRecording(false);
    setLevel(0);
    try {
      const audio = await recorder.stop();
      await onRecorded(audio);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '録音を処理できませんでした。');
    }
  }, [clearTimer, onError, onRecorded, recorder, speechRecognizer]);

  const cancelRecording = useCallback(async () => {
    releaseRequestedRef.current = false;
    endHoldLock();
    clearTimer();
    setRecording(false);
    setLevel(0);
    if (usingSttRef.current && speechRecognizer) {
      usingSttRef.current = false;
      speechRecognizer.cancel();
      return;
    }
    await recorder.cancel();
  }, [clearTimer, endHoldLock, recorder, speechRecognizer]);

  // Global selection & blur guards while holding the mic button.
  useEffect(() => {
    const onSelectStart = (e: Event) => {
      if (holdLockActiveRef.current) {
        e.preventDefault();
      }
    };
    const onWindowBlur = () => {
      if (!holdLockActiveRef.current) return;
      activePointerRef.current = null;
      endHoldLock();
      if (startingRef.current) {
        releaseRequestedRef.current = true;
      } else if (usingSttRef.current || recordingRef.current || recorder.isRecording()) {
        void stopAndSend();
      }
    };
    document.addEventListener('selectstart', onSelectStart);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      document.removeEventListener('selectstart', onSelectStart);
      window.removeEventListener('blur', onWindowBlur);
      holdLockActiveRef.current = false;
      document.body.classList.remove('is-ptt-holding');
    };
  }, [endHoldLock, inputMode, recorder, stopAndSend]);

  // Native non-passive touch listeners to block Android Chrome long-press selection in hold mode.
  useEffect(() => {
    const btn = buttonRef.current;
    if (!btn || !showMicButton) return;

    const preventEvent = (e: Event) => {
      e.preventDefault();
    };
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      window.getSelection?.()?.removeAllRanges?.();
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
    };

    btn.addEventListener('contextmenu', preventEvent);
    btn.addEventListener('selectstart', preventEvent);
    if (inputMode === 'hold') {
      btn.addEventListener('touchstart', onTouchStart, { passive: false });
      btn.addEventListener('touchmove', onTouchMove, { passive: false });
    }
    return () => {
      btn.removeEventListener('contextmenu', preventEvent);
      btn.removeEventListener('selectstart', preventEvent);
      if (inputMode === 'hold') {
        btn.removeEventListener('touchstart', onTouchStart);
        btn.removeEventListener('touchmove', onTouchMove);
      }
    };
  }, [inputMode, showMicButton]);

  // Desktop Space key shortcut when not typing in an input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || disabled || textOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      if (inputMode === 'hold') {
        beginHoldLock();
        void startRecording();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || inputMode !== 'hold') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      endHoldLock();
      if (startingRef.current) {
        e.preventDefault();
        releaseRequestedRef.current = true;
      } else if (recordingRef.current || recorder.isRecording()) {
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
  }, [beginHoldLock, disabled, endHoldLock, inputMode, recorder, startRecording, stopAndSend, textOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || inputMode === 'toggle' || handsFreeEnabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    beginHoldLock();
    activePointerRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore pointer capture failures on unsupported platforms.
    }
    void startRecording();
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (inputMode === 'toggle' || handsFreeEnabled) return;
    if (activePointerRef.current === null || e.pointerId !== activePointerRef.current) return;
    activePointerRef.current = null;
    endHoldLock();
    if (startingRef.current) {
      releaseRequestedRef.current = true;
    } else if (recordingRef.current || recorder.isRecording()) {
      void stopAndSend();
    }
  };

  const handleClick = () => {
    if (disabled) return;
    if (handsFreeEnabled) {
      onToggleHandsFree?.();
      return;
    }
    if (inputMode !== 'toggle') return;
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
      {!showMicButton ? (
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
          <div className="ptt-top-slot">
            {recording ? (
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
            ) : handsFreeEnabled ? (
              <div className="ptt-handsfree-banner" role="status" aria-live="polite">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {handsFreeActive && <span className="ptt-handsfree-dot" aria-hidden="true" />}
                  <span>{handsFreeStatusText || 'ハンズフリー待機中'}</span>
                </span>
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => onToggleHandsFree?.()}
                  style={{ color: 'var(--coach-ink)', fontSize: 11.5, padding: '2px 4px' }}
                >
                  停止
                </button>
              </div>
            ) : (
              <p className="ptt-caption">
                {inputMode === 'hold'
                  ? '押している間だけ録音（日本語のまま話してもOK）'
                  : 'タップして録音開始（日本語のまま話してもOK）'}
              </p>
            )}
          </div>

          <div className="ptt-row">
            <div className="ptt-left">
              {showJapaneseHelper && allowTextInput && (
                <button
                  id="ptt-ja-helper-btn"
                  type="button"
                  className="helper-ja-pill"
                  onClick={openJapaneseHelper}
                  disabled={disabled || recording || handsFreeEnabled}
                >
                  <HelpCircleIcon size={14} />
                  日本語で聞く
                </button>
              )}
            </div>

            <button
              ref={buttonRef}
              id="ptt-mic-button"
              type="button"
              className={`ptt-button ${
                handsFreeEnabled
                  ? 'ptt-button--handsfree'
                  : recording
                    ? 'ptt-button--recording'
                    : holding
                      ? 'ptt-button--pressing'
                      : ''
              }`}
              disabled={disabled}
              aria-label={
                handsFreeEnabled
                  ? 'ハンズフリーを停止'
                  : recording
                    ? '録音中。離して送信'
                    : inputMode === 'hold'
                      ? '押している間だけ録音'
                      : 'タップして録音開始・停止'
              }
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onLostPointerCapture={handlePointerEnd}
              onContextMenu={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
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
                    if (handsFreeEnabled) onToggleHandsFree?.();
                    setTextOpen(true);
                    setTimeout(() => inputRef.current?.focus(), 40);
                  }}
                  disabled={disabled || recording}
                  aria-label="テキスト入力に切替"
                  title="テキスト入力に切替"
                >
                  <KeyboardIcon size={18} />
                </button>
              )}
            </div>
          </div>

          <div className="ptt-bottom-slot">
            {recording ? (
              <p className="ptt-caption ptt-caption--active">
                {inputMode === 'hold'
                  ? '話し終わったら指を離して送信'
                  : '話し終わったらもう一度タップして送信'}
              </p>
            ) : onToggleHandsFree && onChangeInputMode ? (
              <div className="ptt-mode-pills" role="group" aria-label="音声入力モード">
                <button
                  id="ptt-dock-mode-hold"
                  type="button"
                  className={`ptt-mode-pill ${!handsFreeEnabled && inputMode === 'hold' ? 'ptt-mode-pill--active' : ''}`}
                  disabled={disabled}
                  onClick={() => {
                    if (handsFreeEnabled) onToggleHandsFree();
                    onChangeInputMode('hold');
                  }}
                >
                  長押し
                </button>
                <button
                  id="ptt-dock-mode-toggle"
                  type="button"
                  className={`ptt-mode-pill ${!handsFreeEnabled && inputMode === 'toggle' ? 'ptt-mode-pill--active' : ''}`}
                  disabled={disabled}
                  onClick={() => {
                    if (handsFreeEnabled) onToggleHandsFree();
                    onChangeInputMode('toggle');
                  }}
                >
                  タップ
                </button>
                <button
                  id="ptt-dock-mode-handsfree"
                  type="button"
                  className={`ptt-mode-pill ptt-mode-pill--handsfree ${handsFreeEnabled ? 'ptt-mode-pill--active' : ''}`}
                  disabled={disabled}
                  onClick={() => onToggleHandsFree()}
                >
                  ハンズフリー
                </button>
              </div>
            ) : (
              onChangeInputMode && (
                <button
                  id="ptt-mode-switch"
                  type="button"
                  className="ptt-mode-switch"
                  onClick={() => onChangeInputMode(inputMode === 'hold' ? 'toggle' : 'hold')}
                  disabled={disabled}
                >
                  {inputMode === 'hold' ? '押しづらい時は「タップ録音」に切替' : '「長押し録音」に戻す'}
                </button>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}

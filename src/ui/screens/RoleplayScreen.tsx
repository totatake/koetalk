import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyTurnResponse,
  buildHistoryForAi,
  commitPendingTurn,
  createInitialConversationState,
  dismissRetryGuide,
  markConversationCompleted,
  rewindLastUserTurn,
  rewindToUserMessage,
  setConversationError,
  setConversationProcessing,
  setRepeatPracticeMode,
  toSessionRecord,
  type ConversationState,
} from '../../core/conversation/stateMachine';
import {
  createInitialVadState,
  stepVadState,
  type VadState,
} from '../../core/audio/vadSilenceDetector';
import { buildAdaptiveContext } from '../../core/conversation/adaptiveContext';
import { buildSessionSummary } from '../../core/conversation/sessionSummary';
import { createPhraseFromExtracted } from '../../core/phrasebook/phrasebook';
import { FILLER_CHIPS, formatReactionSeconds } from '../../core/spontaneity/metrics';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import type { GrammarFeedback, Scenario, TurnInput } from '../../core/types';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import { ChatMessageItem } from '../components/ChatMessageItem';
import { CoachPanel } from '../components/CoachPanel';
import { HintChipsBar } from '../components/HintChipsBar';
import {
  BookmarkIcon,
  CheckIcon,
  ChevronLeftIcon,
  EyeIcon,
  EyeOffIcon,
  RepeatIcon,
  RotateCcwIcon,
  TranslateIcon,
  VolumeIcon,
  XIcon,
} from '../components/Icons';
import { PendingTurnCard } from '../components/PendingTurnCard';
import { PushToTalkButton } from '../components/PushToTalkButton';

type RoleplayScreenProps = {
  scenario: Scenario;
  onExitHome: () => void;
  onGoToReview: () => void;
};

const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15];

export function RoleplayScreen({
  scenario,
  onExitHome,
  onGoToReview,
}: RoleplayScreenProps) {
  const {
    player,
    recorder,
    speechRecognizer,
    phrases,
    sessions,
    settings,
    isLiveMode,
    getAiClient,
    addOrUpdatePhrase,
    saveCompletedSession,
    updateSettings,
    openSentenceTutor,
  } = useApp();

  const [adaptiveContext] = useState(() => buildAdaptiveContext(phrases, sessions));
  const [state, setState] = useState<ConversationState>(() =>
    createInitialConversationState(scenario)
  );
  const [toastText, setToastText] = useState<string | null>(null);
  const [sessionSaved, setSessionSaved] = useState(false);
  const [subtitleOverrides, setSubtitleOverrides] = useState<Record<string, boolean>>({});
  const [missionExpanded, setMissionExpanded] = useState(false);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [handsFreeStatus, setHandsFreeStatus] = useState<string | null>(null);
  const [spontaneityMode, setSpontaneityMode] = useState(false);
  const [hintDelaySec, setHintDelaySec] = useState(0);
  const [hintDelaySkipped, setHintDelaySkipped] = useState(false);
  const [reactionLatencies, setReactionLatencies] = useState<number[]>([]);

  const timelineRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ConversationState>(state);
  const generationRef = useRef(0);
  const handsFreeEnabledRef = useRef(false);
  const handsFreeTimerRef = useRef<number | null>(null);
  const handsFreeActiveRef = useRef(false);
  const handsFreeProcessingRef = useRef(false);
  const vadStateRef = useRef<VadState | null>(null);
  const startHandsFreeRef = useRef<() => void>(() => {});
  const turnReadyAtRef = useRef(0);
  const reactionLatenciesRef = useRef<number[]>([]);

  const recordReactionLatency = useCallback(() => {
    if (turnReadyAtRef.current <= 0 || stateRef.current.phase === 'coach') return;
    const elapsed = Math.max(150, Math.min(60000, Date.now() - turnReadyAtRef.current));
    turnReadyAtRef.current = 0;
    reactionLatenciesRef.current = [...reactionLatenciesRef.current, elapsed];
    setReactionLatencies(reactionLatenciesRef.current);
  }, []);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    handsFreeEnabledRef.current = handsFreeEnabled;
  }, [handsFreeEnabled]);

  useEffect(() => {
    if (!spontaneityMode || hintDelaySec <= 0 || hintDelaySkipped) return;
    const id = window.setInterval(() => {
      setHintDelaySec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [spontaneityMode, hintDelaySec, hintDelaySkipped]);

  const showToast = useCallback((text: string) => {
    setToastText(text);
    window.setTimeout(() => {
      setToastText((prev) => (prev === text ? null : prev));
    }, 2600);
  }, []);

  const clearHandsFreeTimer = useCallback(() => {
    if (handsFreeTimerRef.current !== null) {
      window.clearTimeout(handsFreeTimerRef.current);
      handsFreeTimerRef.current = null;
    }
  }, []);

  const stopActiveAudioAndRecording = useCallback(() => {
    player.stop();
    void recorder.cancel();
    speechRecognizer?.cancel();
  }, [player, recorder, speechRecognizer]);

  const stopHandsFree = useCallback(() => {
    clearHandsFreeTimer();
    handsFreeEnabledRef.current = false;
    handsFreeActiveRef.current = false;
    handsFreeProcessingRef.current = false;
    vadStateRef.current = null;
    setHandsFreeEnabled(false);
    setHandsFreeStatus(null);
    void recorder.cancel();
    speechRecognizer?.cancel();
  }, [clearHandsFreeTimer, recorder, speechRecognizer]);

  // Auto-play opening message when autoPlayAiVoice is enabled.
  useEffect(() => {
    if (settings.autoPlayAiVoice) {
      void player.speakText(scenario.openingMessageEn, 'en-US', {
        rate: settings.speechRate,
        onEnd: () => {
          turnReadyAtRef.current = Date.now();
        },
      });
    } else {
      turnReadyAtRef.current = Date.now();
    }
    return () => {
      clearHandsFreeTimer();
      handsFreeEnabledRef.current = false;
      handsFreeActiveRef.current = false;
      player.stop();
      void recorder.cancel();
      speechRecognizer?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.id]);

  // Keep latest message and practice cards in view.
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [
    state.messages.length,
    state.isProcessing,
    state.activeCoachAdvice,
    state.pendingTurn,
    state.retryGuide,
  ]);

  const handleCycleSpeed = () => {
    const idx = SPEED_OPTIONS.findIndex((r) => Math.abs(r - settings.speechRate) < 0.03);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    void updateSettings({ speechRate: next });
  };

  const handleSpeak = useCallback(
    (text: string, lang: 'en-US' | 'ja-JP', rate?: number) => {
      player.unlock?.();
      void player.speakText(text, lang, { rate: rate ?? settings.speechRate });
    },
    [player, settings.speechRate]
  );

  const processTurn = useCallback(
    async (input: TurnInput) => {
      const current = stateRef.current;
      if (current.isProcessing || current.phase === 'completed') return;

      const turnGen = generationRef.current;
      player.stop();
      if (handsFreeEnabledRef.current) {
        setHandsFreeStatus('送信中…');
      }
      setState((prev) => setConversationProcessing(prev, true));

      try {
        const client = getAiClient();
        const pendingTarget =
          current.activeCoachAdvice?.naturalOption.english ??
          current.activeCoachAdvice?.simpleOption.english;

        const response = await client.sendTurn({
          scenario: current.scenario,
          history: buildHistoryForAi(current.messages),
          input,
          currentMode: current.phase === 'coach' ? 'coach' : 'roleplay',
          pendingCoachTarget: pendingTarget,
          adaptiveContext,
        });

        if (turnGen !== generationRef.current) return;

        let savedPhraseId: string | undefined;
        if (response.extractedPhrase) {
          const item = createPhraseFromExtracted(
            response.extractedPhrase,
            current.scenario,
            response.mode === 'coach' ? 'coach' : 'feedback'
          );
          const { saved, isNew } = await addOrUpdatePhrase(item);
          if (turnGen !== generationRef.current) return;
          savedPhraseId = saved.id;
          showToast(
            isNew
              ? '詰まった表現をフレーズ帳に自動保存しました'
              : 'フレーズ帳の復習リストを更新しました'
          );
        }

        const nextState = applyTurnResponse(stateRef.current, response, {
          savedPhraseId,
          inputKind: input.type,
          recordedAudio:
            input.type === 'audio' && input.base64
              ? { base64: input.base64, mimeType: input.mimeType }
              : undefined,
        });
        stateRef.current = nextState;
        setState(nextState);

        if (response.mode !== 'coach' && !nextState.pendingTurn) {
          setHintDelaySkipped(false);
          setHintDelaySec(3);
        }

        if (settings.autoPlayAiVoice && !nextState.pendingTurn) {
          const speakLang = response.mode === 'coach' ? 'ja-JP' : 'en-US';
          if (handsFreeEnabledRef.current) {
            setHandsFreeStatus('AIの返答中…');
          }
          await player.speakText(response.aiMessage, speakLang, {
            rate: response.mode === 'coach' ? 1.0 : settings.speechRate,
            onEnd: () => {
              if (response.mode !== 'coach') {
                turnReadyAtRef.current = Date.now();
              }
            },
          });
        } else if (response.mode !== 'coach' && !nextState.pendingTurn) {
          turnReadyAtRef.current = Date.now();
        }

        if (
          turnGen === generationRef.current &&
          handsFreeEnabledRef.current &&
          !nextState.pendingTurn &&
          nextState.phase !== 'completed'
        ) {
          clearHandsFreeTimer();
          handsFreeTimerRef.current = window.setTimeout(() => {
            startHandsFreeRef.current();
          }, 350);
        }
      } catch (err) {
        if (turnGen !== generationRef.current) return;
        const message =
          err instanceof Error
            ? err.message
            : '応答を取得できませんでした。もう一度お試しください。';
        setState((prev) => setConversationError(prev, message));
        if (handsFreeEnabledRef.current) {
          stopHandsFree();
        }
      }
    },
    [
      adaptiveContext,
      addOrUpdatePhrase,
      clearHandsFreeTimer,
      getAiClient,
      player,
      settings.autoPlayAiVoice,
      settings.speechRate,
      showToast,
      stopHandsFree,
    ]
  );

  const handleRecorded = useCallback(
    async (audio: RecordedAudio) => {
      await processTurn({
        type: 'audio',
        base64: audio.base64,
        mimeType: audio.mimeType,
        durationMs: audio.durationMs,
        transcript: audio.transcript,
      });
    },
    [processTurn]
  );

  const startHandsFreeListening = useCallback(async () => {
    if (
      !handsFreeEnabledRef.current ||
      handsFreeActiveRef.current ||
      handsFreeProcessingRef.current ||
      stateRef.current.isProcessing ||
      stateRef.current.pendingTurn ||
      stateRef.current.phase === 'completed'
    ) {
      return;
    }

    player.stop();
    handsFreeActiveRef.current = true;
    setHandsFreeStatus('話しかけてください…');

    if (settings.aiProvider === 'local' && speechRecognizer?.isSupported()) {
      const startedAt = Date.now();
      try {
        const transcript = await speechRecognizer.start('en-US');
        handsFreeActiveRef.current = false;
        if (!handsFreeEnabledRef.current) return;
        await handleRecorded({
          base64: '',
          mimeType: 'audio/webm',
          durationMs: Date.now() - startedAt,
          transcript,
        });
      } catch (err) {
        handsFreeActiveRef.current = false;
        if (handsFreeEnabledRef.current) {
          stopHandsFree();
          setState((prev) =>
            setConversationError(
              prev,
              err instanceof Error ? err.message : 'ハンズフリー音声認識を停止しました。'
            )
          );
        }
      }
      return;
    }

    vadStateRef.current = createInitialVadState(Date.now());
    try {
      await recorder.start((level) => {
        if (!handsFreeEnabledRef.current || handsFreeProcessingRef.current || !vadStateRef.current) {
          return;
        }
        const prevPhase = vadStateRef.current.phase;
        const nextVad = stepVadState(vadStateRef.current, level, Date.now());
        vadStateRef.current = nextVad;

        if (nextVad.phase !== prevPhase) {
          if (nextVad.phase === 'speaking') {
            setHandsFreeStatus('聞き取り中…');
          } else if (nextVad.phase === 'trailing_silence') {
            setHandsFreeStatus('無音を検知中…（自動送信）');
          } else if (nextVad.phase === 'trigger_send') {
            handsFreeProcessingRef.current = true;
            handsFreeActiveRef.current = false;
            setHandsFreeStatus('送信中…');
            void recorder
              .stop()
              .then((audio) => handleRecorded(audio))
              .catch((err) => {
                setState((prev) =>
                  setConversationError(
                    prev,
                    err instanceof Error ? err.message : '録音を送信できませんでした。'
                  )
                );
                stopHandsFree();
              })
              .finally(() => {
                handsFreeProcessingRef.current = false;
              });
          } else if (nextVad.phase === 'timeout_silent') {
            stopHandsFree();
            showToast('無音が続いたためハンズフリーを停止しました');
          }
        }
      });
    } catch (err) {
      handsFreeActiveRef.current = false;
      stopHandsFree();
      setState((prev) =>
        setConversationError(
          prev,
          err instanceof Error ? err.message : 'マイクを開始できませんでした。'
        )
      );
    }
  }, [handleRecorded, player, recorder, settings.aiProvider, showToast, speechRecognizer, stopHandsFree]);

  useEffect(() => {
    startHandsFreeRef.current = () => {
      void startHandsFreeListening();
    };
  }, [startHandsFreeListening]);

  const handleToggleHandsFree = useCallback(() => {
    if (handsFreeEnabledRef.current) {
      stopHandsFree();
      showToast('ハンズフリーを停止しました');
      return;
    }
    if (stateRef.current.isProcessing || stateRef.current.phase === 'completed') return;
    if (stateRef.current.pendingTurn) {
      showToast('「この内容で次へ進む」を押してから開始してください');
      return;
    }
    player.unlock?.();
    player.stop();
    handsFreeEnabledRef.current = true;
    setHandsFreeEnabled(true);
    setHandsFreeStatus('話しかけてください…');
    void startHandsFreeListening();
  }, [player, showToast, startHandsFreeListening, stopHandsFree]);

  const handleTextSubmit = useCallback(
    async (text: string) => {
      recordReactionLatency();
      await processTurn({ type: 'text', text });
    },
    [processTurn, recordReactionLatency]
  );

  const handleSaveFeedbackPhrase = useCallback(
    async (fb: GrammarFeedback) => {
      const targetEn = fb.naturalAlternative || fb.corrected;
      if (!targetEn) return;
      const item = createPhraseFromExtracted(
        {
          english: targetEn,
          japanese: fb.original,
          nuanceNote: fb.explanationJa,
        },
        scenario,
        'feedback'
      );
      const { saved } = await addOrUpdatePhrase(item);
      setState((prev) => ({
        ...prev,
        savedPhraseIds: prev.savedPhraseIds.includes(saved.id)
          ? prev.savedPhraseIds
          : [...prev.savedPhraseIds, saved.id],
      }));
      showToast('フレーズ帳に保存しました');
    },
    [addOrUpdatePhrase, scenario, showToast]
  );

  const handleToggleRepeatMode = useCallback(() => {
    const current = stateRef.current;
    if (current.isProcessing || current.phase === 'completed') return;
    const enabling = !current.repeatPracticeMode;
    const hadPending = current.repeatPracticeMode ? current.pendingTurn : null;
    if (enabling && handsFreeEnabledRef.current) {
      stopHandsFree();
    }
    const nextState = setRepeatPracticeMode(current, enabling);
    stateRef.current = nextState;
    setState(nextState);

    if (hadPending && settings.autoPlayAiVoice) {
      void player.speakText(hadPending.assistantMessage.text, 'en-US', {
        rate: settings.speechRate,
      });
    }

    showToast(
      enabling
        ? '反復練習ON：発言しても次へ進まず、同じ場面を言い直せます'
        : '反復練習OFF：会話が自動で進みます'
    );
  }, [player, settings.autoPlayAiVoice, settings.speechRate, showToast, stopHandsFree]);

  const handleRetryFromMessage = useCallback(
    (messageId: string) => {
      if (stateRef.current.isProcessing) return;
      stopHandsFree();
      generationRef.current += 1;
      stopActiveAudioAndRecording();
      const nextState = rewindToUserMessage(stateRef.current, messageId);
      if (nextState === stateRef.current) return;
      stateRef.current = nextState;
      setState(nextState);
      showToast('この場面に戻しました。もう一度話してみましょう！');
    },
    [showToast, stopActiveAudioAndRecording, stopHandsFree]
  );

  const handleRewindLastTurn = useCallback(() => {
    if (stateRef.current.isProcessing) return;
    stopHandsFree();
    generationRef.current += 1;
    stopActiveAudioAndRecording();
    const nextState = rewindLastUserTurn(stateRef.current);
    if (nextState === stateRef.current) return;
    stateRef.current = nextState;
    setState(nextState);
    showToast('直前の場面に戻しました。もう一度話してみましょう！');
  }, [showToast, stopActiveAudioAndRecording, stopHandsFree]);

  const handleAdvancePendingTurn = useCallback(() => {
    const current = stateRef.current;
    if (!current.pendingTurn || current.isProcessing) return;
    const pending = current.pendingTurn;
    const nextState = commitPendingTurn(current);
    stateRef.current = nextState;
    setState(nextState);
    setHintDelaySkipped(false);
    setHintDelaySec(3);
    if (settings.autoPlayAiVoice) {
      player.unlock?.();
      void player.speakText(pending.assistantMessage.text, 'en-US', {
        rate: settings.speechRate,
        onEnd: () => {
          turnReadyAtRef.current = Date.now();
        },
      });
    } else {
      turnReadyAtRef.current = Date.now();
    }
  }, [player, settings.autoPlayAiVoice, settings.speechRate]);

  const handleRestartScenario = useCallback(() => {
    stopHandsFree();
    stopActiveAudioAndRecording();
    generationRef.current += 1;
    const reset = createInitialConversationState(scenario, Date.now(), {
      repeatPracticeMode: stateRef.current.repeatPracticeMode,
    });
    stateRef.current = reset;
    setState(reset);
    setSessionSaved(false);
    setSubtitleOverrides({});
    reactionLatenciesRef.current = [];
    setReactionLatencies([]);
    setHintDelaySkipped(false);
    setHintDelaySec(3);
    showToast('最初からやり直します');
    if (settings.autoPlayAiVoice) {
      player.unlock?.();
      void player.speakText(scenario.openingMessageEn, 'en-US', {
        rate: settings.speechRate,
        onEnd: () => {
          turnReadyAtRef.current = Date.now();
        },
      });
    } else {
      turnReadyAtRef.current = Date.now();
    }
  }, [player, scenario, settings.autoPlayAiVoice, settings.speechRate, showToast, stopActiveAudioAndRecording, stopHandsFree]);

  const handleFinishSession = async () => {
    stopHandsFree();
    stopActiveAudioAndRecording();
    generationRef.current += 1;
    const completed = markConversationCompleted(stateRef.current);
    stateRef.current = completed;
    setState(completed);
    if (completed.userTurnCount > 0 && !sessionSaved) {
      await saveCompletedSession(toSessionRecord(completed));
      setSessionSaved(true);
    }
  };

  const handleOpenTutor = useCallback(
    (target: SentenceTutorTarget) => {
      stopHandsFree();
      openSentenceTutor({
        ...target,
        scenarioId: scenario.id,
        scenarioTitleJa: scenario.titleJa,
      });
    },
    [openSentenceTutor, scenario.id, scenario.titleJa, stopHandsFree]
  );

  const isCoach = state.phase === 'coach';
  const hasUserTurn = state.messages.some((msg) => msg.sender === 'user');
  const latestPromptMessage = state.messages[state.messages.length - 1];
  const missionDoneCount = state.completedMissionIndices.length;
  const missionTotal = state.missions.length;
  const allMissionsDone = missionTotal > 0 && missionDoneCount >= missionTotal;
  const nextMissionIndex = state.missions.findIndex(
    (_, idx) => !state.completedMissionIndices.includes(idx)
  );
  const nextMissionLabel =
    nextMissionIndex >= 0 ? state.missions[nextMissionIndex] : '';
  const sessionSummary =
    state.phase === 'completed'
      ? buildSessionSummary(
          state.messages,
          scenario,
          state.completedMissionIndices,
          reactionLatencies
        )
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
      <header className="top-bar">
        <button
          id="roleplay-finish-btn"
          type="button"
          className="icon-btn"
          onClick={() => void handleFinishSession()}
          aria-label="会話を終了してまとめを見る"
          title="終了"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">{scenario.titleJa}</h1>
          <div className="top-bar__meta">
            <span
              id="roleplay-mode-badge"
              className={`mode-tag ${isCoach ? 'mode-tag--coach' : 'mode-tag--roleplay'}`}
            >
              {isCoach ? 'コーチモード' : 'ロールプレイ'}
            </span>
            {!isLiveMode && (
              <span className="mode-tag mode-tag--demo">デモ</span>
            )}
          </div>
        </div>

        <button
          id="toggle-subtitles-btn"
          type="button"
          className={`icon-btn ${settings.showSubtitles ? '' : 'icon-btn--active'}`}
          onClick={() => {
            setSubtitleOverrides({});
            void updateSettings({ showSubtitles: !settings.showSubtitles });
          }}
          aria-label={settings.showSubtitles ? '字幕を隠す' : '字幕を表示'}
          title={settings.showSubtitles ? '字幕を隠す' : '字幕を表示'}
        >
          {settings.showSubtitles ? <EyeIcon size={17} /> : <EyeOffIcon size={17} />}
        </button>

        <button
          id="toggle-translation-btn"
          type="button"
          className={`icon-btn ${settings.showJapaneseTranslation ? 'icon-btn--active' : ''}`}
          onClick={() =>
            void updateSettings({
              showJapaneseTranslation: !settings.showJapaneseTranslation,
            })
          }
          aria-label={settings.showJapaneseTranslation ? '日本語訳を隠す' : '日本語訳を表示'}
          title={settings.showJapaneseTranslation ? '日本語訳を隠す' : '日本語訳を表示'}
        >
          <TranslateIcon size={16} />
        </button>

        <button
          id="cycle-speed-btn"
          type="button"
          className="speed-pill"
          onClick={handleCycleSpeed}
          aria-label={`再生速度 ${settings.speechRate}倍`}
        >
          {Number.isInteger(settings.speechRate)
            ? settings.speechRate.toFixed(1)
            : String(settings.speechRate)}x
        </button>
      </header>

      <div className="roleplay-subbar" role="region" aria-label="言い直し・反復練習コントロール">
        <button
          id="toggle-repeat-mode-btn"
          type="button"
          className={`repeat-toggle-pill ${state.repeatPracticeMode ? 'repeat-toggle-pill--active' : ''}`}
          onClick={handleToggleRepeatMode}
          disabled={state.isProcessing || state.phase === 'completed'}
          aria-pressed={state.repeatPracticeMode}
        >
          <RepeatIcon size={13} />
          {state.repeatPracticeMode ? '反復練習 ON' : '反復練習 OFF'}
        </button>

        <button
          id="toggle-spontaneity-mode-btn"
          type="button"
          className={`repeat-toggle-pill ${spontaneityMode ? 'repeat-toggle-pill--active' : ''}`}
          onClick={() => {
            setSpontaneityMode((prev) => {
              const next = !prev;
              if (next) {
                setHintDelaySkipped(false);
                setHintDelaySec(3);
              } else {
                setHintDelaySec(0);
              }
              return next;
            });
          }}
          disabled={state.isProcessing || state.phase === 'completed'}
          aria-pressed={spontaneityMode}
        >
          {spontaneityMode ? '瞬発 ON' : '瞬発 OFF'}
        </button>

        {hasUserTurn && !state.pendingTurn ? (
          <button
            id="roleplay-rewind-last-btn"
            type="button"
            className="subbar-rewind-btn"
            onClick={handleRewindLastTurn}
            disabled={state.isProcessing || state.phase === 'completed'}
          >
            <RotateCcwIcon size={12} />
            直前を言い直す
          </button>
        ) : state.pendingTurn ? (
          <span className="subbar-status">言い直し待機中</span>
        ) : (
          <span className="subbar-hint">話した後に言い直しできます</span>
        )}
      </div>

      {missionTotal > 0 && (
        <div className="mission-strip" aria-label="会話ミッション">
          <button
            id="mission-strip-toggle"
            type="button"
            className="mission-strip__bar"
            aria-expanded={missionExpanded}
            onClick={() => setMissionExpanded((open) => !open)}
          >
            <span className="mission-strip__left">
              <span className="mission-strip__dots" aria-hidden="true">
                {state.missions.map((_, idx) => (
                  <span
                    key={idx}
                    className={`mission-dot ${
                      state.completedMissionIndices.includes(idx) ? 'mission-dot--done' : ''
                    }`}
                  />
                ))}
              </span>
              <span
                className={`mission-strip__text ${allMissionsDone ? 'mission-strip__text--all-done' : ''}`}
              >
                {allMissionsDone
                  ? `✓ ミッション達成！終了してまとめを見る`
                  : `目標 ${missionDoneCount}/${missionTotal}：${nextMissionLabel}`}
              </span>
            </span>
            <span style={{ fontSize: 11, color: 'var(--ink-tertiary)', flexShrink: 0 }}>
              {missionExpanded ? '閉じる' : '一覧'}
            </span>
          </button>

          {missionExpanded && (
            <div id="mission-dropdown" className="mission-dropdown">
              {state.missions.map((mission, idx) => {
                const done = state.completedMissionIndices.includes(idx);
                return (
                  <div
                    key={mission}
                    className={`mission-item ${done ? 'mission-item--done' : ''}`}
                  >
                    <span className={`mission-check ${done ? 'mission-check--done' : ''}`}>
                      {done && <CheckIcon size={10} />}
                    </span>
                    <span>{mission}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {toastText && (
        <div className="toast" role="status" aria-live="polite">
          <CheckIcon size={14} style={{ color: '#6ee7b7' }} />
          {toastText}
        </div>
      )}

      <div ref={timelineRef} className="chat-timeline">
        {state.messages.map((msg) => {
          const isSubtitleVisible = subtitleOverrides[msg.id] ?? settings.showSubtitles;
          return (
            <ChatMessageItem
              key={msg.id}
              message={msg}
              showSubtitles={isSubtitleVisible}
              globalShowSubtitles={settings.showSubtitles}
              showJapaneseTranslation={settings.showJapaneseTranslation}
              speechRate={settings.speechRate}
              savedPhraseIds={state.savedPhraseIds}
              disableActions={state.isProcessing}
              onSpeak={handleSpeak}
              onPlayRecording={(audio) => {
                player.unlock?.();
                void player.play(audio);
              }}
              onSaveFeedbackPhrase={(fb) => void handleSaveFeedbackPhrase(fb)}
              onRetryFromMessage={handleRetryFromMessage}
              onExplainSentence={handleOpenTutor}
              onToggleSubtitle={
                msg.sender === 'ai'
                  ? () =>
                      setSubtitleOverrides((prev) => ({
                        ...prev,
                        [msg.id]: !(prev[msg.id] ?? settings.showSubtitles),
                      }))
                  : undefined
              }
            />
          );
        })}

        {state.pendingTurn && (
          <PendingTurnCard
            pendingTurn={state.pendingTurn}
            savedPhraseIds={state.savedPhraseIds}
            disabled={state.isProcessing}
            onSpeak={handleSpeak}
            onPlayRecording={(audio) => {
              player.unlock?.();
              void player.play(audio);
            }}
            onSaveFeedbackPhrase={(fb) => void handleSaveFeedbackPhrase(fb)}
            onAdvance={handleAdvancePendingTurn}
            onExplainSentence={handleOpenTutor}
            onReplayPrompt={() => {
              if (latestPromptMessage) {
                handleSpeak(
                  latestPromptMessage.text,
                  latestPromptMessage.sender === 'coach' ? 'ja-JP' : 'en-US',
                  latestPromptMessage.sender === 'coach' ? 1.0 : settings.speechRate
                );
              }
            }}
          />
        )}

        {state.retryGuide && !state.pendingTurn && (
          <section
            id="retry-guide-card"
            className="retry-guide-card"
            aria-label="言い直し練習ガイド"
          >
            <div className="retry-guide-card__head">
              <span className="retry-guide-card__title">
                <RotateCcwIcon size={13} />
                言い直し練習（{state.retryGuide.attemptNumber}回目）
              </span>
              <button
                id="retry-guide-dismiss-btn"
                type="button"
                className="retry-guide-card__dismiss"
                onClick={() => {
                  const next = dismissRetryGuide(stateRef.current);
                  stateRef.current = next;
                  setState(next);
                }}
                aria-label="言い直しガイドを閉じる"
              >
                <XIcon size={14} />
              </button>
            </div>

            <div className="retry-guide-card__row">
              <span className="retry-guide-card__label">前回</span>
              <span>{state.retryGuide.previousAttempt}</span>
              {typeof state.retryGuide.pronunciationScore === 'number' && (
                <span className="retry-guide-card__score">
                  発音 {state.retryGuide.pronunciationScore}点
                </span>
              )}
            </div>

            {state.retryGuide.targetExample && (
              <div className="retry-guide-card__target">
                <div className="row-between">
                  <span className="retry-guide-card__label">お手本</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      type="button"
                      className="btn-text"
                      style={{ fontSize: 11.5 }}
                      onClick={() =>
                        handleSpeak(state.retryGuide!.targetExample!, 'en-US', settings.speechRate)
                      }
                    >
                      <VolumeIcon size={13} />
                      再生
                    </button>
                    <button
                      type="button"
                      className="btn-text"
                      style={{ fontSize: 11.5 }}
                      onClick={() => handleSpeak(state.retryGuide!.targetExample!, 'en-US', 0.75)}
                    >
                      0.75x
                    </button>
                  </div>
                </div>
                <p className="retry-guide-card__target-text">{state.retryGuide.targetExample}</p>
              </div>
            )}

            {state.retryGuide.tipJa && (
              <p className="retry-guide-card__tip">{state.retryGuide.tipJa}</p>
            )}

            <div className="retry-guide-card__footer">
              {latestPromptMessage && (
                <button
                  type="button"
                  className="msg-audio-btn"
                  onClick={() =>
                    handleSpeak(
                      latestPromptMessage.text,
                      latestPromptMessage.sender === 'coach' ? 'ja-JP' : 'en-US',
                      latestPromptMessage.sender === 'coach' ? 1.0 : settings.speechRate
                    )
                  }
                >
                  <VolumeIcon size={13} />
                  相手のセリフをもう一度聞く
                </button>
              )}
              {!state.repeatPracticeMode && (
                <button
                  id="retry-enable-repeat-btn"
                  type="button"
                  className="retry-enable-repeat-btn"
                  onClick={handleToggleRepeatMode}
                >
                  <RepeatIcon size={12} />
                  反復練習ON（次へ進まず連続練習）
                </button>
              )}
            </div>
          </section>
        )}

        {isCoach && state.activeCoachAdvice && (
          <CoachPanel
            advice={state.activeCoachAdvice}
            speechRate={settings.speechRate}
            disabled={state.isProcessing}
            showQuickTry={!isLiveMode}
            onSpeak={(text, rate) => handleSpeak(text, 'en-US', rate)}
            onQuickTryPhrase={(english) => void handleTextSubmit(english)}
            onExplainSentence={handleOpenTutor}
          />
        )}

        {state.isProcessing && (
          <div className="typing-indicator" role="status" aria-live="polite">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span style={{ marginLeft: 4 }}>聞き取っています...</span>
          </div>
        )}

        {state.error && (
          <div className="error-banner" role="alert">
            <span>{state.error}</span>
            <button
              type="button"
              onClick={() => setState((prev) => setConversationError(prev, null))}
              aria-label="エラーを閉じる"
            >
              <XIcon size={15} />
            </button>
          </div>
        )}
      </div>

      <footer className="roleplay-dock">
        {!isCoach && spontaneityMode && (
          <div id="filler-chips-bar" className="filler-strip" aria-label="1秒つなぎ言葉">
            {FILLER_CHIPS.map((chip) => (
              <button
                key={chip.english}
                type="button"
                className="filler-chip"
                onClick={() => handleSpeak(chip.english, 'en-US', settings.speechRate)}
                title={chip.japanese}
              >
                {chip.english}
              </button>
            ))}
          </div>
        )}

        {!isCoach &&
          (spontaneityMode && hintDelaySec > 0 && !hintDelaySkipped ? (
            <button
              id="spontaneity-hint-delay-btn"
              type="button"
              className="hint-delay-pill"
              onClick={() => setHintDelaySkipped(true)}
            >
              3秒自力チャレンジ中（あと{hintDelaySec}秒・タップでヒント）
            </button>
          ) : (
            <HintChipsBar
              hints={state.suggestedResponses}
              speechRate={settings.speechRate}
              onPlayHint={(english, rate) => handleSpeak(english, 'en-US', rate)}
              onExplainSentence={handleOpenTutor}
            />
          ))}

        <PushToTalkButton
          recorder={recorder}
          speechRecognizer={speechRecognizer}
          preferSpeechRecognition={settings.aiProvider === 'local'}
          inputMode={settings.pttInputMode}
          disabled={state.isProcessing || state.phase === 'completed'}
          showJapaneseHelper={!isCoach}
          textPlaceholder={
            isCoach
              ? '上の英語表現をリピートして入力...'
              : '英語で返信、または言いたい日本語を入力...'
          }
          onBeforeRecord={() => {
            recordReactionLatency();
            player.unlock?.();
            player.stop();
          }}
          onRecorded={handleRecorded}
          onTextSubmit={handleTextSubmit}
          onError={(msg) => setState((prev) => setConversationError(prev, msg))}
          onChangeInputMode={(mode) => void updateSettings({ pttInputMode: mode })}
          handsFreeEnabled={handsFreeEnabled}
          handsFreeActive={handsFreeEnabled && !state.isProcessing}
          handsFreeStatusText={handsFreeStatus}
          onToggleHandsFree={handleToggleHandsFree}
        />
      </footer>

      {state.phase === 'completed' && sessionSummary && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="summary-title">
          <div className="summary-sheet summary-sheet--scrollable">
            <div>
              <p className="review-hero__eyebrow">SESSION COMPLETE</p>
              <h2 id="summary-title" className="review-hero__title" style={{ fontSize: 21 }}>
                お疲れさまでした！
              </h2>
              <p className="review-hero__desc">
                「{scenario.titleJa}」の会話をやりきりました。
              </p>
              <span className="summary-mission-pill">
                <CheckIcon size={12} />
                ミッション {sessionSummary.missionDoneCount} / {sessionSummary.missions.length} 達成
              </span>
            </div>

            <div className="summary-stats">
              <div className="stat-tile">
                <strong>{state.userTurnCount}</strong>
                <span>発話ターン</span>
              </div>
              <div className="stat-tile">
                <strong>{state.coachHelpCount}</strong>
                <span>日本語ヘルプ</span>
              </div>
              <div className="stat-tile">
                <strong>{state.savedPhraseIds.length}</strong>
                <span>保存フレーズ</span>
              </div>
            </div>

            {sessionSummary.avgReactionMs !== null && (
              <div className="summary-section" aria-label="反応スピード">
                <p className="summary-section__title">反応スピード</p>
                <p style={{ fontSize: 12.5, color: 'var(--ink-primary)', lineHeight: 1.45 }}>
                  <strong>平均 {formatReactionSeconds(sessionSummary.avgReactionMs)}</strong>
                  {sessionSummary.reactionSummaryJa
                    ? ` · ${sessionSummary.reactionSummaryJa}`
                    : ''}
                </p>
              </div>
            )}

            {sessionSummary.bestRephrases.length > 0 && (
              <div className="summary-section" aria-label="今日の言い換えベスト3">
                <p className="summary-section__title">今日の言い換えベスト{sessionSummary.bestRephrases.length}</p>
                {sessionSummary.bestRephrases.map((item, idx) => (
                  <div key={`${item.better}-${idx}`} className="rephrase-item">
                    {!item.isGreat && item.original && item.original !== item.better && (
                      <p className="rephrase-item__orig">{item.original}</p>
                    )}
                    <div className="row-between" style={{ gap: 6 }}>
                      <p className="rephrase-item__better">{item.better}</p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn-text"
                          style={{ padding: 4 }}
                          aria-label="お手本を再生"
                          onClick={() => handleSpeak(item.better, 'en-US', 0.9)}
                        >
                          <VolumeIcon size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn-text"
                          style={{ padding: 4, color: 'var(--accent-coral)' }}
                          aria-label="フレーズ帳に保存"
                          onClick={() =>
                            void handleSaveFeedbackPhrase({
                              original: item.original,
                              corrected: item.better,
                              naturalAlternative: item.better,
                              explanationJa: item.explanationJa,
                              isGreat: item.isGreat,
                            })
                          }
                        >
                          <BookmarkIcon size={13} />
                        </button>
                      </div>
                    </div>
                    {item.explanationJa && (
                      <p style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        {item.explanationJa}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {sessionSummary.pronunciationSummaryJa && (
              <div className="summary-section" aria-label="発音ワンポイント">
                <p className="summary-section__title">発音ワンポイント</p>
                <p style={{ fontSize: 12.5, color: 'var(--ink-primary)', lineHeight: 1.45 }}>
                  {sessionSummary.pronunciationSummaryJa}
                </p>
              </div>
            )}

            <div className="stack-sm">
              {state.savedPhraseIds.length > 0 && (
                <button
                  id="summary-go-review-btn"
                  type="button"
                  className="btn-primary"
                  onClick={onGoToReview}
                >
                  保存した表現で3分復習する
                </button>
              )}
              <button
                id="summary-restart-btn"
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                onClick={handleRestartScenario}
              >
                <RotateCcwIcon size={15} />
                同じシーンを最初から練習する
              </button>
              <button
                id="summary-go-home-btn"
                type="button"
                className={state.savedPhraseIds.length > 0 ? 'btn-secondary' : 'btn-primary'}
                style={{ width: '100%' }}
                onClick={onExitHome}
              >
                ホームに戻る
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

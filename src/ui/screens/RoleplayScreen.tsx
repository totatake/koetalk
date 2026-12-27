import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyTurnResponse,
  buildHistoryForAi,
  createInitialConversationState,
  markConversationCompleted,
  setConversationError,
  setConversationProcessing,
  toSessionRecord,
  type ConversationState,
} from '../../core/conversation/stateMachine';
import { createPhraseFromExtracted } from '../../core/phrasebook/phrasebook';
import type { GrammarFeedback, Scenario, TurnInput } from '../../core/types';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import { ChatMessageItem } from '../components/ChatMessageItem';
import { CoachPanel } from '../components/CoachPanel';
import { HintChipsBar } from '../components/HintChipsBar';
import {
  CheckIcon,
  ChevronLeftIcon,
  EyeIcon,
  EyeOffIcon,
  TranslateIcon,
  XIcon,
} from '../components/Icons';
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
    settings,
    isLiveMode,
    getAiClient,
    addOrUpdatePhrase,
    saveCompletedSession,
    updateSettings,
  } = useApp();

  const [state, setState] = useState<ConversationState>(() =>
    createInitialConversationState(scenario)
  );
  const [toastText, setToastText] = useState<string | null>(null);
  const [sessionSaved, setSessionSaved] = useState(false);

  const timelineRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ConversationState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const showToast = useCallback((text: string) => {
    setToastText(text);
    window.setTimeout(() => {
      setToastText((prev) => (prev === text ? null : prev));
    }, 2600);
  }, []);

  // Auto-play opening message when autoPlayAiVoice is enabled.
  useEffect(() => {
    if (settings.autoPlayAiVoice) {
      void player.speakText(scenario.openingMessageEn, 'en-US', {
        rate: settings.speechRate,
      });
    }
    return () => {
      player.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.id]);

  // Keep latest message in view.
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [state.messages.length, state.isProcessing, state.activeCoachAdvice]);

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

      player.stop();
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
        });

        let savedPhraseId: string | undefined;
        if (response.extractedPhrase) {
          const item = createPhraseFromExtracted(
            response.extractedPhrase,
            current.scenario,
            response.mode === 'coach' ? 'coach' : 'feedback'
          );
          const { saved, isNew } = await addOrUpdatePhrase(item);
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

        if (settings.autoPlayAiVoice) {
          const speakLang = response.mode === 'coach' ? 'ja-JP' : 'en-US';
          void player.speakText(response.aiMessage, speakLang, {
            rate: response.mode === 'coach' ? 1.0 : settings.speechRate,
          });
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : '応答を取得できませんでした。もう一度お試しください。';
        setState((prev) => setConversationError(prev, message));
      }
    },
    [addOrUpdatePhrase, getAiClient, player, settings.autoPlayAiVoice, settings.speechRate, showToast]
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

  const handleTextSubmit = useCallback(
    async (text: string) => {
      await processTurn({ type: 'text', text });
    },
    [processTurn]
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

  const handleFinishSession = async () => {
    player.stop();
    await recorder.cancel();
    const completed = markConversationCompleted(stateRef.current);
    setState(completed);
    if (completed.userTurnCount > 0 && !sessionSaved) {
      await saveCompletedSession(toSessionRecord(completed));
      setSessionSaved(true);
    }
  };

  const isCoach = state.phase === 'coach';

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
          onClick={() => void updateSettings({ showSubtitles: !settings.showSubtitles })}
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

      {toastText && (
        <div className="toast" role="status" aria-live="polite">
          <CheckIcon size={14} style={{ color: '#6ee7b7' }} />
          {toastText}
        </div>
      )}

      <div ref={timelineRef} className="chat-timeline">
        {state.messages.map((msg) => (
          <ChatMessageItem
            key={msg.id}
            message={msg}
            showSubtitles={settings.showSubtitles}
            showJapaneseTranslation={settings.showJapaneseTranslation}
            speechRate={settings.speechRate}
            savedPhraseIds={state.savedPhraseIds}
            onSpeak={handleSpeak}
            onPlayRecording={(audio) => {
              player.unlock?.();
              void player.play(audio);
            }}
            onSaveFeedbackPhrase={(fb) => void handleSaveFeedbackPhrase(fb)}
          />
        ))}

        {isCoach && state.activeCoachAdvice && (
          <CoachPanel
            advice={state.activeCoachAdvice}
            speechRate={settings.speechRate}
            disabled={state.isProcessing}
            showQuickTry={!isLiveMode}
            onSpeak={(text, rate) => handleSpeak(text, 'en-US', rate)}
            onQuickTryPhrase={(english) => void handleTextSubmit(english)}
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
        {!isCoach && (
          <HintChipsBar
            hints={state.suggestedResponses}
            speechRate={settings.speechRate}
            onPlayHint={(english, rate) => handleSpeak(english, 'en-US', rate)}
          />
        )}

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
            player.unlock?.();
            player.stop();
          }}
          onRecorded={handleRecorded}
          onTextSubmit={handleTextSubmit}
          onError={(msg) => setState((prev) => setConversationError(prev, msg))}
          onChangeInputMode={(mode) => void updateSettings({ pttInputMode: mode })}
        />
      </footer>

      {state.phase === 'completed' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="summary-title">
          <div className="summary-sheet">
            <div>
              <p className="review-hero__eyebrow">SESSION COMPLETE</p>
              <h2 id="summary-title" className="review-hero__title" style={{ fontSize: 21 }}>
                お疲れさまでした！
              </h2>
              <p className="review-hero__desc">
                「{scenario.titleJa}」の会話をやりきりました。
              </p>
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

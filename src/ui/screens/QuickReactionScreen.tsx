import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildLocalQuickReactionSummary,
  createQuickReactionSessionRecord,
  pickQuickReactionSet,
  type QuickReactionAttempt,
  type QuickReactionPrompt,
  type QuickReactionSummaryResult,
} from '../../core/spontaneity/quickReaction';
import { formatReactionSeconds } from '../../core/spontaneity/metrics';
import { createPhraseFromExtracted } from '../../core/phrasebook/phrasebook';
import { SCENARIOS } from '../../core/scenarios/scenarios';
import type { RecordedAudio } from '../../ports/AudioRecorder';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  HelpCircleIcon,
  SparklesIcon,
  VolumeIcon,
} from '../components/Icons';
import { PushToTalkButton } from '../components/PushToTalkButton';

type QuickReactionScreenProps = {
  onBack: () => void;
};

type ScreenPhase = 'ready' | 'active' | 'evaluating' | 'summary';

const TARGET_REACTION_MS = 3000;

export function QuickReactionScreen({ onBack }: QuickReactionScreenProps) {
  const {
    player,
    recorder,
    speechRecognizer,
    phrases,
    settings,
    getAiClient,
    addOrUpdatePhrase,
    saveCompletedSession,
    updateSettings,
    openSentenceTutor,
  } = useApp();

  const [prompts, setPrompts] = useState<QuickReactionPrompt[]>(() => pickQuickReactionSet(5));
  const [phase, setPhase] = useState<ScreenPhase>('ready');
  const [index, setIndex] = useState(0);
  const [peekText, setPeekText] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [countdownMs, setCountdownMs] = useState(TARGET_REACTION_MS);
  const [counting, setCounting] = useState(false);
  const [attempts, setAttempts] = useState<QuickReactionAttempt[]>([]);
  const [summary, setSummary] = useState<QuickReactionSummaryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());

  const promptReadyAtRef = useRef(0);
  const activeReactionMsRef = useRef<number | null>(null);
  const playSeqRef = useRef(0);

  const savedPhraseKeys = useMemo(
    () => new Set(phrases.map((p) => p.english.trim().toLowerCase())),
    [phrases]
  );

  const currentPrompt = prompts[index];
  const progressPct =
    phase === 'summary'
      ? 100
      : phase === 'ready'
        ? 0
        : ((index + 1) / Math.max(1, prompts.length)) * 100;

  // Countdown after prompt audio ends.
  useEffect(() => {
    if (phase !== 'active' || !counting) return;
    const id = window.setInterval(() => {
      const elapsed = Date.now() - promptReadyAtRef.current;
      const left = Math.max(0, TARGET_REACTION_MS - elapsed);
      setCountdownMs(left);
      if (left === 0) {
        setCounting(false);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, counting]);

  useEffect(() => {
    return () => {
      playSeqRef.current += 1;
      player.stop();
      void recorder.cancel();
      speechRecognizer?.cancel();
    };
  }, [player, recorder, speechRecognizer]);

  const playPromptAudio = useCallback(
    (prompt: QuickReactionPrompt) => {
      const seq = ++playSeqRef.current;
      setAudioPlaying(true);
      setCounting(false);
      setCountdownMs(TARGET_REACTION_MS);
      promptReadyAtRef.current = 0;

      void player
        .speakText(prompt.promptEn, 'en-US', {
          rate: settings.speechRate,
          onEnd: () => {
            if (playSeqRef.current !== seq) return;
            setAudioPlaying(false);
            promptReadyAtRef.current = Date.now();
            setCounting(true);
          },
        })
        .finally(() => {
          if (playSeqRef.current !== seq) return;
          setAudioPlaying(false);
          if (promptReadyAtRef.current === 0) {
            promptReadyAtRef.current = Date.now();
            setCounting(true);
          }
        });
    },
    [player, settings.speechRate]
  );

  const handleStartSet = () => {
    player.unlock?.();
    const nextPrompts = phase === 'summary' ? pickQuickReactionSet(5) : prompts;
    if (phase === 'summary') {
      setPrompts(nextPrompts);
    }
    setIndex(0);
    setAttempts([]);
    setSummary(null);
    setPeekText(false);
    setError(null);
    setStartedAt(Date.now());
    activeReactionMsRef.current = null;
    setPhase('active');
    if (nextPrompts[0]) {
      playPromptAudio(nextPrompts[0]);
    }
  };

  const captureReactionMs = (): number => {
    if (activeReactionMsRef.current !== null) {
      return activeReactionMsRef.current;
    }
    if (promptReadyAtRef.current <= 0) {
      return 1000;
    }
    return Math.max(150, Math.min(60000, Date.now() - promptReadyAtRef.current));
  };

  const finalizeSet = async (finalAttempts: QuickReactionAttempt[]) => {
    playSeqRef.current += 1;
    player.stop();
    setCounting(false);
    setPhase('evaluating');

    let result: QuickReactionSummaryResult;
    try {
      const client = getAiClient();
      result = client.evaluateQuickReactions
        ? await client.evaluateQuickReactions({ attempts: finalAttempts })
        : buildLocalQuickReactionSummary(finalAttempts);
    } catch {
      result = buildLocalQuickReactionSummary(finalAttempts);
    }

    setSummary(result);
    setPhase('summary');
    await saveCompletedSession(
      createQuickReactionSessionRecord({
        startedAt,
        endedAt: Date.now(),
        attempts: finalAttempts,
      })
    );
  };

  const recordAttemptAndAdvance = async (userResponse: string) => {
    if (!currentPrompt) return;
    playSeqRef.current += 1;
    player.stop();
    setCounting(false);
    setError(null);

    const nextAttempt: QuickReactionAttempt = {
      promptId: currentPrompt.id,
      promptEn: currentPrompt.promptEn,
      promptJa: currentPrompt.promptJa,
      userResponse: userResponse.trim(),
      reactionMs: captureReactionMs(),
      sampleReply: currentPrompt.sampleReply,
    };
    const nextAttempts = [...attempts, nextAttempt];
    setAttempts(nextAttempts);
    activeReactionMsRef.current = null;
    setPeekText(false);

    if (index + 1 >= prompts.length) {
      await finalizeSet(nextAttempts);
      return;
    }

    const nextIdx = index + 1;
    setIndex(nextIdx);
    playPromptAudio(prompts[nextIdx]);
  };

  const handleRecorded = async (audio: RecordedAudio) => {
    const text = audio.transcript?.trim() || (audio.base64 ? '（音声回答あり）' : '');
    await recordAttemptAndAdvance(text);
  };

  const handleSaveReply = async (
    english: string,
    promptJa: string,
    promptEn: string,
    note: string
  ) => {
    const dummyScenario = {
      ...SCENARIOS[0],
      id: 'quick-reaction',
      titleJa: '英語3秒リアクション',
    };
    await addOrUpdatePhrase(
      createPhraseFromExtracted(
        {
          english,
          japanese: promptJa,
          nuanceNote: note,
          reviewKind: 'reaction',
          promptEn,
        },
        dummyScenario,
        'feedback'
      )
    );
  };

  const countdownPct = Math.max(0, Math.min(100, (countdownMs / TARGET_REACTION_MS) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="quick-reaction-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => {
            playSeqRef.current += 1;
            player.stop();
            void recorder.cancel();
            speechRecognizer?.cancel();
            onBack();
          }}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">英語3秒リアクション</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--roleplay">英語→英語・5連発</span>
          </div>
        </div>
      </header>

      <main className="warmup-stage">
        <div className="progress-track">
          <div className="progress-track__fill" style={{ width: `${progressPct}%` }} />
        </div>

        {phase === 'ready' && (
          <section className="warmup-card" style={{ textAlign: 'center', gap: 14 }}>
            <p className="warmup-card__step">ENGLISH-TO-ENGLISH REFLEX</p>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0, color: 'var(--ink-primary)' }}>
              字幕なしの英語に3秒以内で即返し！
            </h2>
            <p className="warmup-card__ja" style={{ fontSize: 13 }}>
              短い英語の問いかけを 5 問ノンストップで流します。途中の待ち時間はゼロで、最後にまとめて振り返ります。
            </p>
            <button
              id="quick-reaction-start-btn"
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={handleStartSet}
            >
              <SparklesIcon size={16} />
              5連発をスタート
            </button>
          </section>
        )}

        {phase === 'active' && currentPrompt && (
          <>
            <section className="warmup-card" aria-live="polite" style={{ textAlign: 'center', gap: 12 }}>
              <p className="warmup-card__step" style={{ margin: 0 }}>
                REACTION {index + 1} / {prompts.length}
              </p>

              <div className="relay-countdown">
                <strong className="relay-countdown__num">
                  {audioPlaying ? '👂' : (countdownMs / 1000).toFixed(1)}
                </strong>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {audioPlaying
                    ? '英語を聴き取り中…'
                    : countdownMs > 0
                      ? '秒以内に短い英語で返そう！'
                      : 'いつでもOK！まずは一言出してみよう'}
                </span>
                {!audioPlaying && (
                  <div className="pattern-sprint-progress" style={{ marginTop: 4 }}>
                    <div
                      className="pattern-sprint-progress__fill"
                      style={{
                        width: `${countdownPct}%`,
                        background: countdownMs <= 1000 ? 'var(--accent-coral)' : 'var(--coach-ink)',
                      }}
                    />
                  </div>
                )}
              </div>

              {peekText ? (
                <div className="pattern-veil-box" style={{ borderStyle: 'solid' }}>
                  <p className="warmup-card__en" style={{ fontSize: 18, margin: 0 }}>
                    {currentPrompt.promptEn}
                  </p>
                  <p className="warmup-card__ja" style={{ fontSize: 12.5, margin: 0 }}>
                    {currentPrompt.promptJa}
                  </p>
                </div>
              ) : (
                <p style={{ fontSize: 12.5, color: 'var(--ink-tertiary)', margin: 0 }}>
                  音声だけで答えるのがおすすめ（困ったら下で確認）
                </p>
              )}

              <div className="warmup-audio-row">
                <button
                  id="quick-reaction-replay-btn"
                  type="button"
                  className="btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => {
                    player.unlock?.();
                    playPromptAudio(currentPrompt);
                  }}
                >
                  <VolumeIcon size={16} />
                  もう一度聞く
                </button>
                <button
                  id="quick-reaction-peek-btn"
                  type="button"
                  className="btn-secondary"
                  onClick={() => setPeekText((v) => !v)}
                >
                  {peekText ? '英文を隠す' : '英文を見る'}
                </button>
              </div>

              {error && <p style={{ fontSize: 12, color: 'var(--warn-ink)', margin: 0 }}>{error}</p>}
            </section>

            <div className="warmup-bottom">
              <PushToTalkButton
                recorder={recorder}
                speechRecognizer={speechRecognizer}
                preferSpeechRecognition={Boolean(speechRecognizer?.isSupported())}
                inputMode={settings.pttInputMode}
                allowTextInput={true}
                textPlaceholder="短い英語で即答を入力..."
                onBeforeRecord={() => {
                  activeReactionMsRef.current = captureReactionMs();
                  setCounting(false);
                  player.unlock?.();
                  player.stop();
                }}
                onRecorded={handleRecorded}
                onTextSubmit={(text) => recordAttemptAndAdvance(text)}
                onError={(msg) => setError(msg)}
                onChangeInputMode={(mode) => void updateSettings({ pttInputMode: mode })}
              />

              <button
                id="quick-reaction-skip-btn"
                type="button"
                className="btn-text"
                style={{ alignSelf: 'center', fontSize: 12.5 }}
                onClick={() => void recordAttemptAndAdvance('')}
              >
                パスして次へ
              </button>
            </div>
          </>
        )}

        {phase === 'evaluating' && (
          <section className="warmup-card" style={{ textAlign: 'center', gap: 12 }}>
            <div className="typing-indicator" role="status" style={{ alignSelf: 'center' }}>
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span style={{ marginLeft: 4 }}>5問まとめて振り返り中...</span>
            </div>
          </section>
        )}

        {phase === 'summary' && summary && (
          <section className="warmup-card" style={{ gap: 12 }}>
            <div className="row-between" style={{ width: '100%' }}>
              <p className="warmup-card__step" style={{ margin: 0 }}>
                5-SET SUMMARY
              </p>
              <span
                className={`insight-source-tag ${
                  summary.source === 'local' ? 'insight-source-tag--local' : ''
                }`}
              >
                {summary.source === 'ai' ? 'AI振り返り' : 'ローカル振り返り'}
              </span>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--ink-primary)', lineHeight: 1.5, margin: 0 }}>
              {summary.summaryJa}
            </p>

            <div className="stack-sm" style={{ width: '100%' }}>
              {summary.items.map((item, idx) => {
                const alreadySaved = savedPhraseKeys.has(item.betterReply.trim().toLowerCase());
                return (
                  <div key={`${item.promptEn}-${idx}`} className="insight-item">
                    <div className="row-between" style={{ gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-tertiary)' }}>
                        Q{idx + 1}: {item.promptEn}
                      </span>
                      <span
                        className={`reaction-pill ${item.reactionMs <= 3000 ? 'reaction-pill--fast' : ''}`}
                      >
                        {formatReactionSeconds(item.reactionMs)}
                      </span>
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--ink-secondary)', margin: 0 }}>
                      あなた: {item.userResponse}
                    </p>
                    <p className="insight-item__en">{item.betterReply}</p>
                    <p className="hotspot-row__tip">{item.commentJa}</p>
                    <div className="insight-actions">
                      <button
                        type="button"
                        className="msg-audio-btn"
                        onClick={() => {
                          player.unlock?.();
                          void player.speakText(item.betterReply, 'en-US', {
                            rate: settings.speechRate,
                          });
                        }}
                      >
                        <VolumeIcon size={12} />
                        聞く
                      </button>
                      <button
                        type="button"
                        data-qr-tutor={idx}
                        className="msg-audio-btn msg-tutor-btn"
                        onClick={() =>
                          openSentenceTutor({
                            english: item.betterReply,
                            tipJa: item.commentJa,
                            userUtterance: item.userResponse,
                            contextJa: `英語3秒リアクションの返答例（相手: "${item.promptEn}" / ${item.promptJa}）`,
                          })
                        }
                      >
                        <HelpCircleIcon size={12} />
                        解説・質問
                      </button>
                      <button
                        type="button"
                        className={alreadySaved ? 'hotspot-badge--improving' : 'hotspot-drill-btn'}
                        style={alreadySaved ? { border: 'none', padding: '5px 10px' } : undefined}
                        disabled={alreadySaved}
                        onClick={() =>
                          void handleSaveReply(
                            item.betterReply,
                            item.promptJa,
                            item.promptEn,
                            item.commentJa
                          )
                        }
                      >
                        {alreadySaved ? (
                          <>
                            <CheckIcon size={12} /> 保存済み
                          </>
                        ) : (
                          'フレーズ帳に保存'
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="stack-sm" style={{ width: '100%', marginTop: 4 }}>
              <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={handleStartSet}>
                もう1セット
              </button>
              <button type="button" className="btn-secondary" style={{ width: '100%' }} onClick={onBack}>
                ホームへ戻る
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

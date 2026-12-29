import { useEffect, useRef, useState } from 'react';
import {
  buildCompressedSpeakingSummary,
  COMPRESSED_ROUND_SECONDS,
  COMPRESSED_TOPICS,
  createCompressedSpeakingSessionRecord,
  type CompressedRoundResult,
} from '../../core/spontaneity/compressedSpeaking';
import { useApp } from '../context/appContextStore';
import { ChevronLeftIcon, ChevronRightIcon, MicIcon, VolumeIcon } from '../components/Icons';

type CompressedSpeakingScreenProps = {
  onBack: () => void;
};

type CaptureMode = 'recorder' | 'stt' | 'text';
type ScreenPhase = 'setup' | 'running' | 'between' | 'summary';

type StoredRound = CompressedRoundResult & {
  audio?: { base64: string; mimeType: string };
};

export function CompressedSpeakingScreen({ onBack }: CompressedSpeakingScreenProps) {
  const { recorder, speechRecognizer, player, saveCompletedSession } = useApp();

  const canRecord = recorder.isSupported();
  const canStt = Boolean(speechRecognizer?.isSupported());
  const [captureMode, setCaptureMode] = useState<CaptureMode>(() =>
    canRecord ? 'recorder' : canStt ? 'stt' : 'text'
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string>(COMPRESSED_TOPICS[0].id);
  const [customTopic, setCustomTopic] = useState('');
  const [phase, setPhase] = useState<ScreenPhase>('setup');
  const [roundIdx, setRoundIdx] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number>(COMPRESSED_ROUND_SECONDS[0] * 1000);
  const [textDraft, setTextDraft] = useState('');
  const [rounds, setRounds] = useState<StoredRound[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState(() => Date.now());
  const [isFinishingRound, setIsFinishingRound] = useState(false);

  const roundStartedAtRef = useRef(0);
  const finishingRef = useRef(false);
  const sttPromiseRef = useRef<Promise<string> | null>(null);
  const savedRef = useRef(false);
  const stopActiveRoundRef = useRef<() => Promise<void>>(async () => {});

  const selectedTopic =
    COMPRESSED_TOPICS.find((t) => t.id === selectedTopicId) ?? COMPRESSED_TOPICS[0];
  const topicTitleJa = customTopic.trim() || selectedTopic.titleJa;
  const targetSec = COMPRESSED_ROUND_SECONDS[roundIdx] ?? 20;

  const completeRoundData = async (data: StoredRound) => {
    const nextRounds = [...rounds, data];
    setRounds(nextRounds);
    setTextDraft('');
    setIsFinishingRound(false);
    finishingRef.current = false;

    if (roundIdx + 1 >= COMPRESSED_ROUND_SECONDS.length) {
      setPhase('summary');
      if (!savedRef.current) {
        savedRef.current = true;
        await saveCompletedSession(
          createCompressedSpeakingSessionRecord({
            topicJa: topicTitleJa,
            startedAt: sessionStartedAt,
            endedAt: Date.now(),
            rounds: nextRounds,
          })
        );
      }
      return;
    }

    setRoundIdx((i) => i + 1);
    setRemainingMs(COMPRESSED_ROUND_SECONDS[roundIdx + 1] * 1000);
    setPhase('between');
  };

  const stopActiveRound = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setIsFinishingRound(true);

    const elapsedMs = Math.max(1000, Date.now() - roundStartedAtRef.current);

    if (captureMode === 'recorder') {
      try {
        const audio = await recorder.stop();
        await completeRoundData({
          targetSeconds: targetSec,
          durationMs: audio.durationMs || elapsedMs,
          audio: audio.base64 ? { base64: audio.base64, mimeType: audio.mimeType } : undefined,
        });
      } catch {
        await completeRoundData({
          targetSeconds: targetSec,
          durationMs: elapsedMs,
        });
      }
      return;
    }

    if (captureMode === 'stt') {
      speechRecognizer?.stop();
      let transcript = '';
      if (sttPromiseRef.current) {
        try {
          transcript = await sttPromiseRef.current;
        } catch {
          transcript = '';
        }
        sttPromiseRef.current = null;
      }
      await completeRoundData({
        targetSeconds: targetSec,
        durationMs: elapsedMs,
        transcript,
      });
      return;
    }

    await completeRoundData({
      targetSeconds: targetSec,
      durationMs: elapsedMs,
      transcript: textDraft.trim(),
    });
  };

  useEffect(() => {
    stopActiveRoundRef.current = stopActiveRound;
  });

  // Countdown tick during running round.
  useEffect(() => {
    if (phase !== 'running' || isFinishingRound) return;
    const deadline = roundStartedAtRef.current + targetSec * 1000;
    const id = window.setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      setRemainingMs(left);
      if (left === 0) {
        window.clearInterval(id);
        void stopActiveRoundRef.current();
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, isFinishingRound, targetSec]);

  // Cleanup active capture on unmount.
  useEffect(() => {
    return () => {
      player.stop();
      void recorder.cancel();
      speechRecognizer?.cancel();
    };
  }, [player, recorder, speechRecognizer]);

  const startRound = async (targetIdx: number) => {
    setError(null);
    finishingRef.current = false;
    setIsFinishingRound(false);
    player.unlock?.();
    player.stop();

    const seconds = COMPRESSED_ROUND_SECONDS[targetIdx] ?? 20;
    setRemainingMs(seconds * 1000);
    roundStartedAtRef.current = Date.now();

    if (captureMode === 'recorder') {
      try {
        await recorder.start();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'マイクを開始できませんでした。テキストモードで試せます。'
        );
        return;
      }
    } else if (captureMode === 'stt' && speechRecognizer?.isSupported()) {
      sttPromiseRef.current = speechRecognizer.start('en-US', { continuous: true });
    }

    setPhase('running');
  };

  const handleStartFirstRound = () => {
    setRounds([]);
    setRoundIdx(0);
    setSessionStartedAt(Date.now());
    savedRef.current = false;
    void startRound(0);
  };

  const handleResetToSetup = () => {
    void recorder.cancel();
    speechRecognizer?.cancel();
    player.stop();
    setPhase('setup');
    setRounds([]);
    setRoundIdx(0);
    setError(null);
    setTextDraft('');
    savedRef.current = false;
  };

  const summary =
    phase === 'summary' ? buildCompressedSpeakingSummary(topicTitleJa, rounds) : null;
  const ringPct = Math.max(0, Math.min(100, (remainingMs / (targetSec * 1000)) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <header className="top-bar">
        <button
          id="compressed-back-btn"
          type="button"
          className="icon-btn"
          onClick={() => {
            void recorder.cancel();
            speechRecognizer?.cancel();
            player.stop();
            onBack();
          }}
          aria-label="戻る"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div className="top-bar__title-group">
          <h1 className="top-bar__title">45→30→20秒 圧縮トーク</h1>
          <div className="top-bar__meta">
            <span className="mode-tag mode-tag--coach">流暢さ・瞬発力ドリル</span>
          </div>
        </div>
      </header>

      <main className="warmup-stage">
        {phase === 'setup' && (
          <section className="warmup-card" style={{ gap: 12 }}>
            <p className="warmup-card__step" style={{ margin: 0 }}>
              4/3/2 TECHNIQUE · 45秒 → 30秒 → 20秒
            </p>
            <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.5 }}>
              同じお題を 3 回連続で、制限時間を短くしながら話し切ります。2〜3 回目で文法を考えずに英語の塊で出す感覚が鍛えられます。
            </p>

            <div className="stack-sm" style={{ width: '100%' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                テーマを選ぶ
              </span>
              <div className="custom-preset-row">
                {COMPRESSED_TOPICS.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    className={`custom-preset-chip ${
                      !customTopic.trim() && selectedTopicId === topic.id
                        ? 'chip-tab--active'
                        : ''
                    }`}
                    onClick={() => {
                      setSelectedTopicId(topic.id);
                      setCustomTopic('');
                    }}
                  >
                    {topic.titleJa}
                  </button>
                ))}
              </div>
              <input
                id="compressed-topic-input"
                type="text"
                className="field-input"
                placeholder="または自由テーマを1行で入力（任意）"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
              />
            </div>

            <div className="stack-sm" style={{ width: '100%' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                記録方法
              </span>
              <div
                className="segmented-control"
                style={{ gridTemplateColumns: `repeat(${(canRecord ? 1 : 0) + (canStt ? 1 : 0) + 1}, 1fr)` }}
              >
                {canRecord && (
                  <button
                    type="button"
                    className={`segmented-control__item ${captureMode === 'recorder' ? 'segmented-control__item--active' : ''}`}
                    onClick={() => setCaptureMode('recorder')}
                  >
                    録音聞き比べ
                  </button>
                )}
                {canStt && (
                  <button
                    type="button"
                    className={`segmented-control__item ${captureMode === 'stt' ? 'segmented-control__item--active' : ''}`}
                    onClick={() => setCaptureMode('stt')}
                  >
                    WPM計測
                  </button>
                )}
                <button
                  type="button"
                  className={`segmented-control__item ${captureMode === 'text' ? 'segmented-control__item--active' : ''}`}
                  onClick={() => setCaptureMode('text')}
                >
                  テキスト
                </button>
              </div>
            </div>

            {error && <p style={{ fontSize: 12, color: 'var(--warn-ink)', margin: 0 }}>{error}</p>}

            <button
              id="compressed-start-btn"
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={handleStartFirstRound}
            >
              Round 1（45秒）をはじめる
              <ChevronRightIcon size={18} />
            </button>
          </section>
        )}

        {phase === 'running' && (
          <>
            <section className="warmup-card" aria-live="polite" style={{ textAlign: 'center', gap: 12 }}>
              <p className="warmup-card__step" style={{ margin: 0 }}>
                ROUND {roundIdx + 1} / 3 · 制限 {targetSec}秒
              </p>
              <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: 'var(--ink-primary)' }}>
                {topicTitleJa}
              </h2>
              {!customTopic.trim() && (
                <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', margin: 0 }}>
                  {selectedTopic.promptJa}
                </p>
              )}

              <div className="compressed-timer-ring">
                <strong className="relay-countdown__num">
                  {Math.ceil(remainingMs / 1000)}
                </strong>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {captureMode === 'text' ? '秒以内にメモ入力してみよう' : '秒・止まらずに話し切ろう！'}
                </span>
                <div className="pattern-sprint-progress" style={{ marginTop: 4 }}>
                  <div
                    className="pattern-sprint-progress__fill"
                    style={{
                      width: `${ringPct}%`,
                      background: remainingMs <= 5000 ? 'var(--accent-coral)' : 'var(--coach-ink)',
                    }}
                  />
                </div>
              </div>

              {!customTopic.trim() && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                  {selectedTopic.keywordsEn.map((kw) => (
                    <span key={kw} className="level-badge">
                      {kw}
                    </span>
                  ))}
                </div>
              )}

              {captureMode === 'text' ? (
                <textarea
                  className="field-input"
                  rows={3}
                  placeholder="英語で言いたい内容をそのまま入力..."
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                />
              ) : (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--accent-coral)', fontWeight: 700 }}>
                  <MicIcon size={15} />
                  {captureMode === 'recorder' ? '録音中…' : '音声認識中（WPM計測）…'}
                </div>
              )}
            </section>

            <div className="warmup-bottom">
              <button
                id="compressed-stop-btn"
                type="button"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={isFinishingRound}
                onClick={() => void stopActiveRound()}
              >
                {isFinishingRound ? '保存中...' : '話し終えた'}
              </button>
            </div>
          </>
        )}

        {phase === 'between' && (
          <section className="warmup-card" style={{ textAlign: 'center', gap: 12 }}>
            <p className="warmup-card__step" style={{ margin: 0 }}>
              ROUND {roundIdx} 完了！
            </p>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
              次は同じ内容を {targetSec}秒 で！
            </h2>
            <p className="warmup-card__ja" style={{ fontSize: 13 }}>
              要点だけに絞って、さらにテンポよく口を動かしてみましょう。
            </p>
            {error && <p style={{ fontSize: 12, color: 'var(--warn-ink)', margin: 0 }}>{error}</p>}
            <button
              id="compressed-next-round-btn"
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => void startRound(roundIdx)}
            >
              Round {roundIdx + 1}（{targetSec}秒）をスタート
              <ChevronRightIcon size={18} />
            </button>
          </section>
        )}

        {phase === 'summary' && summary && (
          <section className="warmup-card" style={{ gap: 12 }}>
            <p className="warmup-card__step" style={{ margin: 0 }}>
              COMPRESSED SPEAKING COMPLETE
            </p>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
              「{summary.topicJa}」3周達成！
            </h2>
            <p style={{ fontSize: 13, color: 'var(--ink-primary)', lineHeight: 1.5, margin: 0 }}>
              {summary.messageJa}
            </p>

            <div className="stack-sm" style={{ width: '100%' }}>
              {summary.rounds.map((r, idx) => {
                const stored = rounds[idx];
                return (
                  <div key={`${r.targetSeconds}-${idx}`} className="insight-item">
                    <div className="row-between" style={{ gap: 8 }}>
                      <strong className="hotspot-row__label">
                        Round {idx + 1}（{r.targetSeconds}秒）
                      </strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                          実測 {r.durationSec.toFixed(1)}秒
                          {r.wpm !== null ? ` · ${r.wpm} WPM` : ''}
                        </span>
                        {stored?.audio && (
                          <button
                            type="button"
                            className="msg-audio-btn"
                            onClick={() => {
                              player.unlock?.();
                              void player.play(stored.audio!);
                            }}
                          >
                            <VolumeIcon size={12} />
                            再生
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="stack-sm" style={{ width: '100%' }}>
              <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={handleResetToSetup}>
                別のテーマで練習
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

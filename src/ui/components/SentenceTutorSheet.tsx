import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPhraseFromExtracted } from '../../core/phrasebook/phrasebook';
import { SCENARIOS } from '../../core/scenarios/scenarios';
import {
  buildLocalSentenceExplanation,
  buildLocalSentenceQuestionAnswer,
  buildTutorCacheKey,
  TUTOR_QUICK_QUESTIONS,
  type SentenceExplanation,
  type SentenceQuestionAnswer,
  type SentenceTutorTarget,
} from '../../core/tutor/sentenceTutor';
import { useApp } from '../context/appContextStore';
import { CheckIcon, SendIcon, SparklesIcon, VolumeIcon, XIcon } from './Icons';

type SentenceTutorSheetProps = {
  target: SentenceTutorTarget;
  onClose: () => void;
};

const TUTOR_CACHE_STORAGE_KEY = 'lingopace_tutor_cache_v1';
const TUTOR_CACHE_MAX = 60;

const memoryCache = new Map<string, SentenceExplanation>();
let storageLoaded = false;

function loadStorageCache(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = window.localStorage.getItem(TUTOR_CACHE_STORAGE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as Array<[string, SentenceExplanation]>;
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'string' &&
        entry[1] &&
        typeof entry[1] === 'object'
      ) {
        memoryCache.set(entry[0], entry[1]);
      }
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }
}

function persistStorageCache(): void {
  try {
    const entries = Array.from(memoryCache.entries()).slice(-TUTOR_CACHE_MAX);
    window.localStorage.setItem(TUTOR_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota or storage errors.
  }
}

function readCachedExplanation(
  target: SentenceTutorTarget,
  isLiveMode: boolean
): SentenceExplanation | null {
  loadStorageCache();
  const key = buildTutorCacheKey(target);
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (hit.source === 'ai' || !isLiveMode) {
    // Move to most-recently-used position.
    memoryCache.delete(key);
    memoryCache.set(key, hit);
    return hit;
  }
  return null;
}

function writeCachedExplanation(
  target: SentenceTutorTarget,
  explanation: SentenceExplanation
): void {
  loadStorageCache();
  const key = buildTutorCacheKey(target);
  memoryCache.delete(key);
  memoryCache.set(key, explanation);
  while (memoryCache.size > TUTOR_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
  persistStorageCache();
}

function normalizePhraseKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function SentenceTutorSheet({ target, onClose }: SentenceTutorSheetProps) {
  const {
    player,
    phrases,
    settings,
    isLiveMode,
    providerLabel,
    getAiClient,
    addOrUpdatePhrase,
  } = useApp();

  const [initialCached] = useState<SentenceExplanation | null>(() =>
    readCachedExplanation(target, isLiveMode)
  );
  const [explanation, setExplanation] = useState<SentenceExplanation | null>(initialCached);
  const [loading, setLoading] = useState<boolean>(initialCached === null);
  const [error, setError] = useState<string | null>(null);
  const [fetchVersion, setFetchVersion] = useState(0);

  const [qaEntries, setQaEntries] = useState<
    Array<{ question: string; answer: SentenceQuestionAnswer }>
  >([]);
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const savedPhraseKeys = useMemo(
    () => new Set(phrases.map((p) => normalizePhraseKey(p.english))),
    [phrases]
  );

  // Close sheet on Escape key.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Fetch explanation on mount when not cached, or when user taps regenerate/retry.
  useEffect(() => {
    if (fetchVersion === 0 && initialCached !== null) {
      return;
    }

    let cancelled = false;
    const run = async () => {
      try {
        const client = getAiClient();
        const result = client.explainSentence
          ? await client.explainSentence({ target })
          : buildLocalSentenceExplanation(target);
        if (cancelled) return;
        setExplanation(result);
        setError(null);
        writeCachedExplanation(target, result);
      } catch (err) {
        if (cancelled) return;
        setExplanation(buildLocalSentenceExplanation(target));
        setError(
          err instanceof Error
            ? `AI解説を取得できなかったため簡易解説を表示しています（${err.message}）`
            : 'AI解説を取得できなかったため簡易解説を表示しています。'
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [fetchVersion, getAiClient, initialCached, target]);

  const handleRegenerate = () => {
    setError(null);
    setLoading(true);
    setFetchVersion((v) => v + 1);
  };

  const handleSpeak = (text: string, rate = settings.speechRate) => {
    player.unlock?.();
    void player.speakText(text, 'en-US', { rate });
  };

  const handleSavePhrase = async (english: string, japanese: string, nuanceNote: string) => {
    const matchedScenario =
      SCENARIOS.find((s) => s.id === target.scenarioId) ?? {
        ...SCENARIOS[0],
        id: target.scenarioId || 'tutor-saved',
        titleJa: target.scenarioTitleJa || target.contextJa || '解説・AI質問',
      };
    await addOrUpdatePhrase(
      createPhraseFromExtracted(
        {
          english,
          japanese: japanese || target.japanese || english,
          nuanceNote,
        },
        matchedScenario,
        'feedback'
      )
    );
  };

  const submitQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || asking) return;
    setAsking(true);
    setAskError(null);
    setQuestionInput('');

    const history = qaEntries.map((entry) => ({
      question: entry.question,
      answerJa: entry.answer.answerJa,
    }));

    try {
      const client = getAiClient();
      const answer = client.askSentenceQuestion
        ? await client.askSentenceQuestion({ target, question, history })
        : buildLocalSentenceQuestionAnswer({ target, question, history });
      setQaEntries((prev) => [...prev, { question, answer }]);
    } catch (err) {
      setAskError(
        err instanceof Error
          ? `質問への回答取得に失敗しました（${err.message}）`
          : '質問への回答取得に失敗しました。もう一度お試しください。'
      );
      setQaEntries((prev) => [
        ...prev,
        {
          question,
          answer: buildLocalSentenceQuestionAnswer({ target, question, history }),
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion(questionInput);
  };

  const targetSaved = savedPhraseKeys.has(normalizePhraseKey(target.english));
  const altSaved = explanation?.casualAlternative
    ? savedPhraseKeys.has(normalizePhraseKey(explanation.casualAlternative.english))
    : false;

  return (
    <div
      className="tutor-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        id="sentence-tutor-sheet"
        className="tutor-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="文法・意味の解説とAI質問"
      >
        <header className="tutor-sheet__header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <SparklesIcon size={16} style={{ color: 'var(--accent-coral)', flexShrink: 0 }} />
            <h2 className="tutor-sheet__title">解説・AI質問</h2>
            {explanation && (
              <span
                className={`insight-source-tag ${
                  explanation.source === 'local' ? 'insight-source-tag--local' : ''
                }`}
              >
                {explanation.source === 'ai' ? 'AI解説' : '簡易解説'}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {isLiveMode && explanation && !loading && (
              <button
                id="tutor-regenerate-btn"
                type="button"
                className="btn-text"
                style={{ fontSize: 11.5 }}
                onClick={handleRegenerate}
              >
                再生成
              </button>
            )}
            <button
              id="tutor-sheet-close-btn"
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={onClose}
              aria-label="解説シートを閉じる"
            >
              <XIcon size={16} />
            </button>
          </div>
        </header>

        <div className="tutor-sheet__body">
          {/* Target Sentence Card */}
          <div className="tutor-sheet__target">
            {target.contextJa && <span className="level-badge">{target.contextJa}</span>}
            <p className="tutor-sheet__en">{target.english}</p>
            {target.japanese && <p className="tutor-sheet__ja">{target.japanese}</p>}
            <div className="tutor-sheet__actions">
              <button
                type="button"
                className="msg-audio-btn"
                onClick={() => handleSpeak(target.english, settings.speechRate)}
              >
                <VolumeIcon size={12} />
                聞く
              </button>
              <button
                type="button"
                className="msg-audio-btn"
                onClick={() => handleSpeak(target.english, 0.75)}
              >
                0.75x
              </button>
              <button
                type="button"
                className={targetSaved ? 'hotspot-badge--improving' : 'hotspot-drill-btn'}
                style={targetSaved ? { border: 'none', padding: '4px 9px' } : { padding: '4px 9px' }}
                disabled={targetSaved}
                onClick={() =>
                  void handleSavePhrase(
                    target.english,
                    target.japanese || target.english,
                    explanation?.summaryJa || target.tipJa || '解説シートから保存'
                  )
                }
              >
                {targetSaved ? (
                  <>
                    <CheckIcon size={11} />
                    保存済み
                  </>
                ) : (
                  'フレーズ帳に保存'
                )}
              </button>
            </div>
          </div>

          {/* Explanation Section */}
          {loading ? (
            <div className="typing-indicator" role="status" style={{ alignSelf: 'flex-start' }}>
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span style={{ marginLeft: 4 }}>意味と文法を分解しています...</span>
            </div>
          ) : (
            explanation && (
              <div className="tutor-section">
                {error && (
                  <div className="alert-box alert-box--err" role="status">
                    {error}
                    {isLiveMode && (
                      <button
                        type="button"
                        className="btn-text"
                        style={{ marginLeft: 6, fontSize: 11.5, color: 'inherit', textDecoration: 'underline' }}
                        onClick={handleRegenerate}
                      >
                        再試行
                      </button>
                    )}
                  </div>
                )}

                <p className="tutor-summary">{explanation.summaryJa}</p>

                {explanation.chunks.length > 0 && (
                  <div className="tutor-subblock">
                    <h3 className="tutor-subblock__title">かたまりごとの意味</h3>
                    <div className="tutor-chunks">
                      {explanation.chunks.map((chunk, idx) => (
                        <div key={`${chunk.phrase}-${idx}`} className="tutor-chunk-row">
                          <span className="tutor-chunk-row__en">{chunk.phrase}</span>
                          <span className="tutor-chunk-row__ja">{chunk.meaningJa}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {explanation.grammarPointsJa.length > 0 && (
                  <div className="tutor-subblock">
                    <h3 className="tutor-subblock__title">文法・語順のポイント</h3>
                    <ul className="tutor-grammar-list">
                      {explanation.grammarPointsJa.map((point, idx) => (
                        <li key={idx}>{point}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="tutor-subblock">
                  <h3 className="tutor-subblock__title">ニュアンス・使い分け</h3>
                  <p className="tutor-note">{explanation.nuanceJa}</p>
                </div>

                {explanation.casualAlternative && (
                  <div className="tutor-alt-card">
                    <div className="row-between" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <span className="tutor-subblock__title" style={{ margin: 0 }}>
                        言い換え・別表現
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <button
                          type="button"
                          className="msg-audio-btn"
                          onClick={() =>
                            handleSpeak(explanation.casualAlternative!.english, settings.speechRate)
                          }
                        >
                          <VolumeIcon size={12} />
                          聞く
                        </button>
                        <button
                          type="button"
                          className={altSaved ? 'hotspot-badge--improving' : 'hotspot-drill-btn'}
                          style={altSaved ? { border: 'none', padding: '4px 8px' } : { padding: '4px 8px' }}
                          disabled={altSaved}
                          onClick={() =>
                            void handleSavePhrase(
                              explanation.casualAlternative!.english,
                              target.japanese || explanation.casualAlternative!.english,
                              explanation.casualAlternative!.noteJa
                            )
                          }
                        >
                          {altSaved ? (
                            <>
                              <CheckIcon size={11} />
                              保存済み
                            </>
                          ) : (
                            '保存'
                          )}
                        </button>
                      </div>
                    </div>
                    <p className="tutor-alt-card__en">{explanation.casualAlternative.english}</p>
                    <p className="tutor-note">{explanation.casualAlternative.noteJa}</p>
                  </div>
                )}
              </div>
            )
          )}

          {/* Contextual Q&A Section */}
          <div className="tutor-section">
            <div className="row-between" style={{ gap: 6 }}>
              <h3 className="tutor-subblock__title" style={{ margin: 0 }}>
                この表現について質問する
              </h3>
              <span style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                {isLiveMode ? `${providerLabel} に接続中` : 'デモ（簡易回答）'}
              </span>
            </div>

            <div className="tutor-quick-chips" role="group" aria-label="クイック質問">
              {TUTOR_QUICK_QUESTIONS.map((q, idx) => (
                <button
                  key={q}
                  id={`tutor-quick-q-${idx}`}
                  type="button"
                  className="tutor-quick-chip"
                  disabled={asking}
                  onClick={() => void submitQuestion(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            {askError && (
              <p style={{ fontSize: 11.5, color: 'var(--warn-ink)', margin: 0 }}>{askError}</p>
            )}

            <div id="tutor-qa-list" className="stack-sm">
              {qaEntries.map((entry, idx) => {
                const suggested = entry.answer.suggestedExpression;
                const suggestedSaved = suggested
                  ? savedPhraseKeys.has(normalizePhraseKey(suggested.english))
                  : false;
                return (
                  <article key={`${entry.question}-${idx}`} className="tutor-qa-item">
                    <p className="tutor-qa-q">Q. {entry.question}</p>
                    <div className="tutor-qa-a">
                      <p style={{ margin: 0 }}>{entry.answer.answerJa}</p>
                      {suggested && (
                        <div className="tutor-alt-card" style={{ marginTop: 6 }}>
                          <p className="tutor-alt-card__en">{suggested.english}</p>
                          <p className="tutor-note">{suggested.japanese} — {suggested.noteJa}</p>
                          <div style={{ display: 'flex', gap: 5, marginTop: 4, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="msg-audio-btn"
                              onClick={() => handleSpeak(suggested.english, settings.speechRate)}
                            >
                              <VolumeIcon size={12} />
                              聞く
                            </button>
                            <button
                              type="button"
                              className={suggestedSaved ? 'hotspot-badge--improving' : 'hotspot-drill-btn'}
                              style={
                                suggestedSaved
                                  ? { border: 'none', padding: '4px 8px' }
                                  : { padding: '4px 8px' }
                              }
                              disabled={suggestedSaved}
                              onClick={() =>
                                void handleSavePhrase(
                                  suggested.english,
                                  suggested.japanese,
                                  suggested.noteJa
                                )
                              }
                            >
                              {suggestedSaved ? (
                                <>
                                  <CheckIcon size={11} />
                                  保存済み
                                </>
                              ) : (
                                'フレーズ帳に保存'
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}

              {asking && (
                <div className="typing-indicator" role="status" style={{ alignSelf: 'flex-start' }}>
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span style={{ marginLeft: 4 }}>回答を作成中...</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <form className="tutor-sheet__footer" onSubmit={handleFormSubmit}>
          <input
            id="tutor-question-input"
            type="text"
            className="field-input tutor-sheet__input"
            placeholder="例：Can I でもいい？ / この to は何？"
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            disabled={asking}
          />
          <button
            id="tutor-question-submit"
            type="submit"
            className="btn-primary tutor-sheet__send"
            disabled={asking || !questionInput.trim()}
            aria-label="質問を送信"
          >
            <SendIcon size={16} />
          </button>
        </form>
      </section>
    </div>
  );
}

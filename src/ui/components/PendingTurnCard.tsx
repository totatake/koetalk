import type { PendingTurn } from '../../core/conversation/stateMachine';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import type { GrammarFeedback } from '../../core/types';
import {
  BookmarkIcon,
  CheckIcon,
  ChevronRightIcon,
  HelpCircleIcon,
  MicIcon,
  RepeatIcon,
  VolumeIcon,
} from './Icons';
import { PronunciationCard } from './PronunciationCard';

type PendingTurnCardProps = {
  pendingTurn: PendingTurn;
  savedPhraseIds: string[];
  disabled?: boolean;
  onSpeak: (text: string, lang: 'en-US' | 'ja-JP', rate?: number) => void;
  onPlayRecording?: (audio: { base64: string; mimeType: string }) => void;
  onSaveFeedbackPhrase: (feedback: GrammarFeedback) => void;
  onAdvance: () => void;
  onReplayPrompt: () => void;
  onExplainSentence?: (target: SentenceTutorTarget) => void;
};

const LANG_LABELS: Record<'en' | 'ja' | 'mixed', string> = {
  en: '英語',
  ja: '日本語',
  mixed: '日英混在',
};

export function PendingTurnCard({
  pendingTurn,
  savedPhraseIds,
  disabled = false,
  onSpeak,
  onPlayRecording,
  onSaveFeedbackPhrase,
  onAdvance,
  onReplayPrompt,
  onExplainSentence,
}: PendingTurnCardProps) {
  const { userMessage, attemptCount, previousPronunciationScore } = pendingTurn;
  const fb = userMessage.grammarFeedback;
  const pf = userMessage.pronunciationFeedback;
  const isAudio = userMessage.inputKind === 'audio';
  const currentScore = pf?.score;
  const hasScoreDiff =
    typeof previousPronunciationScore === 'number' && typeof currentScore === 'number';
  const isAlreadySaved = Boolean(
    userMessage.savedPhraseId && savedPhraseIds.includes(userMessage.savedPhraseId)
  );

  return (
    <section
      id="pending-turn-card"
      className="pending-turn-card"
      aria-label="反復練習のフィードバック"
    >
      <div className="pending-turn-card__head">
        <div className="pending-turn-card__badges">
          <span className="pending-turn-card__badge">
            <RepeatIcon size={12} />
            反復練習・{attemptCount}回目
          </span>
          {hasScoreDiff && (
            <span className="pending-turn-card__score-diff">
              前回 {previousPronunciationScore}点 → 今回 {currentScore}点
            </span>
          )}
        </div>

        {isAudio && userMessage.recordedAudio && onPlayRecording && (
          <button
            type="button"
            className="user-msg-meta__play"
            onClick={() => onPlayRecording(userMessage.recordedAudio!)}
            aria-label="自分の録音を再生"
          >
            <VolumeIcon size={12} />
            自分の声
          </button>
        )}
      </div>

      <div className="pending-turn-card__utterance">
        <span className="pending-turn-card__label">
          {isAudio && <MicIcon size={11} />}
          {isAudio
            ? `認識結果${userMessage.detectedLanguage ? `（${LANG_LABELS[userMessage.detectedLanguage]}）` : ''}`
            : 'あなたの発言'}
        </span>
        <p className="pending-turn-card__text">{userMessage.text}</p>
      </div>

      {pf && (
        <PronunciationCard
          feedback={pf}
          targetEnglish={fb?.corrected && fb.corrected !== userMessage.text ? fb.corrected : undefined}
          spokenTranscript={fb?.corrected && fb.corrected !== userMessage.text ? userMessage.text : undefined}
          onSpeakWord={(word) => onSpeak(word, 'en-US', 0.75)}
        />
      )}

      {fb && (
        <div className="feedback-card pending-turn-card__feedback">
          <div className="feedback-card__header">
            {fb.isGreat ? (
              <span className="feedback-card__status--great">
                <CheckIcon size={14} />
                伝わる自然な英語！
              </span>
            ) : (
              <span className="feedback-card__status--tip">より自然な言い換え</span>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {fb.naturalAlternative && (
                <>
                  <button
                    type="button"
                    className="btn-text"
                    style={{ fontSize: 11.5 }}
                    onClick={() => onSpeak(fb.naturalAlternative, 'en-US', 0.9)}
                    aria-label="お手本を聞く"
                  >
                    <VolumeIcon size={13} />
                    お手本
                  </button>
                  <button
                    type="button"
                    className="btn-text"
                    style={{ fontSize: 11.5 }}
                    onClick={() => onSpeak(fb.naturalAlternative, 'en-US', 0.75)}
                    aria-label="お手本をゆっくり聞く"
                  >
                    0.75x
                  </button>
                </>
              )}
              {fb.naturalAlternative && onExplainSentence && (
                <button
                  type="button"
                  className="btn-text"
                  style={{ fontSize: 11.5 }}
                  onClick={() =>
                    onExplainSentence({
                      english: fb.naturalAlternative,
                      tipJa: fb.explanationJa,
                      userUtterance: fb.original,
                      contextJa: 'ロールプレイ・反復フィードバック',
                    })
                  }
                >
                  <HelpCircleIcon size={13} />
                  解説
                </button>
              )}
              {!isAlreadySaved && fb.naturalAlternative && (
                <button
                  type="button"
                  className="btn-text"
                  style={{ color: 'var(--accent-coral)', fontSize: 11.5 }}
                  onClick={() => onSaveFeedbackPhrase(fb)}
                >
                  <BookmarkIcon size={13} />
                  保存
                </button>
              )}
            </div>
          </div>
          {fb.naturalAlternative && fb.naturalAlternative !== fb.original && (
            <p className="feedback-card__alt">{fb.naturalAlternative}</p>
          )}
          <p className="feedback-card__desc">{fb.explanationJa}</p>
        </div>
      )}

      <div className="pending-turn-card__footer">
        <p className="pending-turn-card__hint">
          このままマイク（または入力）で何度でも言い直せます
        </p>
        <div className="pending-turn-card__actions">
          <button
            type="button"
            className="msg-audio-btn"
            onClick={onReplayPrompt}
            disabled={disabled}
          >
            <VolumeIcon size={13} />
            相手のセリフを聞く
          </button>
          <button
            id="pending-turn-advance-btn"
            type="button"
            className="pending-turn-card__advance-btn"
            onClick={onAdvance}
            disabled={disabled}
          >
            この内容で次へ進む
            <ChevronRightIcon size={15} />
          </button>
        </div>
      </div>
    </section>
  );
}

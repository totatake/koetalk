import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import type { ChatMessage, GrammarFeedback } from '../../core/types';
import {
  BookmarkIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  HelpCircleIcon,
  MicIcon,
  RotateCcwIcon,
  VolumeIcon,
} from './Icons';
import { PronunciationCard } from './PronunciationCard';

type ChatMessageItemProps = {
  message: ChatMessage;
  showSubtitles: boolean;
  globalShowSubtitles?: boolean;
  showJapaneseTranslation: boolean;
  speechRate: number;
  savedPhraseIds: string[];
  disableActions?: boolean;
  onSpeak: (text: string, lang: 'en-US' | 'ja-JP', rate?: number) => void;
  onPlayRecording?: (audio: { base64: string; mimeType: string }) => void;
  onSaveFeedbackPhrase: (feedback: GrammarFeedback) => void;
  onRetryFromMessage?: (messageId: string) => void;
  onToggleSubtitle?: () => void;
  onExplainSentence?: (target: SentenceTutorTarget) => void;
};

const LANG_LABELS: Record<'en' | 'ja' | 'mixed', string> = {
  en: '英語',
  ja: '日本語',
  mixed: '日英混在',
};

export function ChatMessageItem({
  message,
  showSubtitles,
  globalShowSubtitles = showSubtitles,
  showJapaneseTranslation,
  speechRate,
  savedPhraseIds,
  disableActions = false,
  onSpeak,
  onPlayRecording,
  onSaveFeedbackPhrase,
  onRetryFromMessage,
  onToggleSubtitle,
  onExplainSentence,
}: ChatMessageItemProps) {

  if (message.sender === 'user') {
    const fb = message.grammarFeedback;
    const pf = message.pronunciationFeedback;
    const isAlreadySaved = Boolean(message.savedPhraseId && savedPhraseIds.includes(message.savedPhraseId));
    const isAudio = message.inputKind === 'audio';

    return (
      <div className="msg-row msg-row--user">
        {isAudio && (
          <div className="user-msg-meta">
            <span className="user-msg-meta__label">
              <MicIcon size={11} />
              認識結果
              {message.detectedLanguage ? `（${LANG_LABELS[message.detectedLanguage]}）` : ''}
            </span>
            {message.recordedAudio && onPlayRecording && (
              <button
                type="button"
                className="user-msg-meta__play"
                onClick={() => onPlayRecording(message.recordedAudio!)}
                aria-label="自分の録音を再生"
              >
                <VolumeIcon size={12} />
                自分の声を聞く
              </button>
            )}
          </div>
        )}

        <div className="msg-bubble msg-bubble--user">
          <p className={message.mode === 'roleplay' ? 'msg-bubble__en' : undefined} style={{ fontSize: 14.5 }}>
            {message.text}
          </p>
        </div>

        {pf && (
          <div className="user-card-wrap">
            <PronunciationCard
              feedback={pf}
              targetEnglish={fb?.corrected && fb.corrected !== message.text ? fb.corrected : undefined}
              spokenTranscript={fb?.corrected && fb.corrected !== message.text ? message.text : undefined}
              onSpeakWord={(word) => onSpeak(word, 'en-US', 0.75)}
            />
          </div>
        )}

        {fb && (
          <div className="feedback-card">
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
                        contextJa: 'ロールプレイ・より自然な言い換え',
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

        {onRetryFromMessage && (
          <div className="user-turn-actions">
            <button
              type="button"
              className="retry-turn-btn"
              data-retry-message-id={message.id}
              disabled={disableActions}
              onClick={() => onRetryFromMessage(message.id)}
            >
              <RotateCcwIcon size={12} />
              この場面を言い直す
            </button>
          </div>
        )}
      </div>
    );
  }

  const isCoach = message.sender === 'coach';
  const isMasked = !isCoach && !showSubtitles;
  const canTapBubbleToToggle =
    !isCoach && Boolean(onToggleSubtitle) && (isMasked || !globalShowSubtitles);

  return (
    <div className={`msg-row ${isCoach ? 'msg-row--coach' : 'msg-row--ai'}`}>
      <div className={`msg-bubble ${isCoach ? 'msg-bubble--coach' : 'msg-bubble--ai'}`}>
        <div
          onClick={() => {
            if (canTapBubbleToToggle && onToggleSubtitle) onToggleSubtitle();
          }}
          role={canTapBubbleToToggle ? 'button' : undefined}
          tabIndex={canTapBubbleToToggle ? 0 : undefined}
          onKeyDown={(e) => {
            if (canTapBubbleToToggle && onToggleSubtitle && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onToggleSubtitle();
            }
          }}
        >
          <p
            className={`${isCoach ? '' : 'msg-bubble__en'} ${isMasked ? 'msg-bubble__en--masked' : ''} ${canTapBubbleToToggle ? 'msg-bubble__en--toggleable' : ''}`}
            style={isCoach ? { fontSize: 13.5, fontWeight: 600 } : undefined}
          >
            {message.text}
          </p>
          {isMasked && <span className="msg-bubble__peek-hint">タップして英文を表示</span>}
        </div>

        {showJapaneseTranslation && message.japaneseTranslation && !isCoach && (
          <p className="msg-bubble__ja">{message.japaneseTranslation}</p>
        )}

        {!isCoach && (
          <div className="msg-controls">
            <button
              type="button"
              className="msg-audio-btn"
              onClick={() => onSpeak(message.text, 'en-US', speechRate)}
              aria-label="通常速度で再生"
            >
              <VolumeIcon size={13} />
              再生
            </button>
            <button
              type="button"
              className="msg-audio-btn"
              onClick={() => onSpeak(message.text, 'en-US', 0.75)}
              aria-label="ゆっくり再生"
            >
              0.75x
            </button>
            {onToggleSubtitle && (
              <button
                type="button"
                className={`msg-audio-btn msg-subtitle-toggle-btn ${isMasked ? 'msg-audio-btn--active' : ''}`}
                onClick={onToggleSubtitle}
                aria-label={isMasked ? '英文を表示' : '英文を隠す'}
                aria-pressed={!isMasked}
              >
                {isMasked ? <EyeIcon size={13} /> : <EyeOffIcon size={13} />}
                {isMasked ? '英文を表示' : '英文を隠す'}
              </button>
            )}
            {!isMasked && onExplainSentence && (
              <button
                type="button"
                className="msg-audio-btn msg-tutor-btn"
                onClick={() =>
                  onExplainSentence({
                    english: message.text,
                    japanese: message.japaneseTranslation,
                    contextJa: 'ロールプレイ・相手のセリフ',
                  })
                }
              >
                <HelpCircleIcon size={13} />
                解説・質問
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

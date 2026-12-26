import { useState } from 'react';
import type { ChatMessage, GrammarFeedback } from '../../core/types';
import { BookmarkIcon, CheckIcon, VolumeIcon } from './Icons';

type ChatMessageItemProps = {
  message: ChatMessage;
  showSubtitles: boolean;
  showJapaneseTranslation: boolean;
  speechRate: number;
  savedPhraseIds: string[];
  onSpeak: (text: string, lang: 'en-US' | 'ja-JP', rate?: number) => void;
  onSaveFeedbackPhrase: (feedback: GrammarFeedback) => void;
};

export function ChatMessageItem({
  message,
  showSubtitles,
  showJapaneseTranslation,
  speechRate,
  savedPhraseIds,
  onSpeak,
  onSaveFeedbackPhrase,
}: ChatMessageItemProps) {
  const [revealed, setRevealed] = useState(false);

  if (message.sender === 'user') {
    const fb = message.grammarFeedback;
    const isAlreadySaved = Boolean(message.savedPhraseId && savedPhraseIds.includes(message.savedPhraseId));

    return (
      <div className="msg-row msg-row--user">
        <div className="msg-bubble msg-bubble--user">
          <p className={message.mode === 'roleplay' ? 'msg-bubble__en' : undefined} style={{ fontSize: 14.5 }}>
            {message.text}
          </p>
        </div>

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
            {fb.naturalAlternative && fb.naturalAlternative !== fb.original && (
              <p className="feedback-card__alt">{fb.naturalAlternative}</p>
            )}
            <p className="feedback-card__desc">{fb.explanationJa}</p>
          </div>
        )}
      </div>
    );
  }

  const isCoach = message.sender === 'coach';
  const isMasked = !isCoach && !showSubtitles && !revealed;

  return (
    <div className={`msg-row ${isCoach ? 'msg-row--coach' : 'msg-row--ai'}`}>
      <div className={`msg-bubble ${isCoach ? 'msg-bubble--coach' : 'msg-bubble--ai'}`}>
        <div
          onClick={() => {
            if (isMasked) setRevealed(true);
          }}
          role={isMasked ? 'button' : undefined}
          tabIndex={isMasked ? 0 : undefined}
          onKeyDown={(e) => {
            if (isMasked && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setRevealed(true);
            }
          }}
        >
          <p
            className={`${isCoach ? '' : 'msg-bubble__en'} ${isMasked ? 'msg-bubble__en--masked' : ''}`}
            style={isCoach ? { fontSize: 13.5, fontWeight: 600 } : undefined}
          >
            {message.text}
          </p>
          {isMasked && <span className="msg-bubble__peek-hint">タップして字幕を表示</span>}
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
          </div>
        )}
      </div>
    </div>
  );
}

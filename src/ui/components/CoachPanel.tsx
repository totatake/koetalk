import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import type { CoachAdvice } from '../../core/types';
import { HelpCircleIcon, SparklesIcon, VolumeIcon } from './Icons';

type CoachPanelProps = {
  advice: CoachAdvice;
  speechRate: number;
  disabled?: boolean;
  showQuickTry?: boolean;
  onSpeak: (text: string, rate?: number) => void;
  onQuickTryPhrase?: (english: string) => void;
  onExplainSentence?: (target: SentenceTutorTarget) => void;
};

export function CoachPanel({
  advice,
  speechRate,
  disabled = false,
  showQuickTry = false,
  onSpeak,
  onQuickTryPhrase,
  onExplainSentence,
}: CoachPanelProps) {
  return (
    <section className="coach-panel" aria-label="コーチモードの英語表現ガイド">
      <div className="coach-panel__header">
        <SparklesIcon size={16} />
        <span>コーチモード：言いたいことを英語にしよう</span>
      </div>

      <div className="coach-option">
        <div className="coach-option__top">
          <span className="coach-option__label">簡単な表現</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {onExplainSentence && (
              <button
                id="coach-tutor-simple"
                type="button"
                className="msg-audio-btn msg-tutor-btn"
                onClick={() =>
                  onExplainSentence({
                    english: advice.simpleOption.english,
                    japanese: advice.simpleOption.japaneseNote,
                    tipJa: advice.explanation,
                    contextJa: 'コーチモード・簡単な表現',
                  })
                }
              >
                <HelpCircleIcon size={13} />
                解説・質問
              </button>
            )}
            <button
              type="button"
              className="msg-audio-btn"
              onClick={() => onSpeak(advice.simpleOption.english, speechRate)}
              aria-label={`簡単な表現を読み上げ: ${advice.simpleOption.english}`}
            >
              <VolumeIcon size={14} />
              聞く
            </button>
          </div>
        </div>
        <p className="coach-option__en">{advice.simpleOption.english}</p>
        <p className="coach-option__note">{advice.simpleOption.japaneseNote}</p>
        {showQuickTry && onQuickTryPhrase && (
          <div className="coach-option__actions">
            <button
              id="coach-try-simple"
              type="button"
              className="btn-text"
              style={{ color: 'var(--coach-ink)', background: 'var(--coach-soft)', padding: '5px 10px' }}
              disabled={disabled}
              onClick={() => onQuickTryPhrase(advice.simpleOption.english)}
            >
              この表現で試す
            </button>
          </div>
        )}
      </div>

      <div className="coach-option">
        <div className="coach-option__top">
          <span className="coach-option__label">自然な表現</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {onExplainSentence && (
              <button
                id="coach-tutor-natural"
                type="button"
                className="msg-audio-btn msg-tutor-btn"
                onClick={() =>
                  onExplainSentence({
                    english: advice.naturalOption.english,
                    japanese: advice.naturalOption.japaneseNote,
                    tipJa: advice.explanation,
                    contextJa: 'コーチモード・自然な表現',
                  })
                }
              >
                <HelpCircleIcon size={13} />
                解説・質問
              </button>
            )}
            <button
              type="button"
              className="msg-audio-btn"
              onClick={() => onSpeak(advice.naturalOption.english, speechRate)}
              aria-label={`自然な表現を読み上げ: ${advice.naturalOption.english}`}
            >
              <VolumeIcon size={14} />
              聞く
            </button>
          </div>
        </div>
        <p className="coach-option__en">{advice.naturalOption.english}</p>
        <p className="coach-option__note">{advice.naturalOption.japaneseNote}</p>
        {showQuickTry && onQuickTryPhrase && (
          <div className="coach-option__actions">
            <button
              id="coach-try-natural"
              type="button"
              className="btn-text"
              style={{ color: 'var(--coach-ink)', background: 'var(--coach-soft)', padding: '5px 10px' }}
              disabled={disabled}
              onClick={() => onQuickTryPhrase(advice.naturalOption.english)}
            >
              この表現で試す
            </button>
          </div>
        )}
      </div>

      <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
        {advice.explanation}
      </p>

      <div className="coach-panel__prompt">{advice.repeatPrompt}</div>
    </section>
  );
}

import { compareSpokenWords } from '../../core/pronunciation/wordMatch';
import type { PronunciationFeedback } from '../../core/types';
import { VolumeIcon } from './Icons';

type PronunciationCardProps = {
  feedback: PronunciationFeedback;
  targetEnglish?: string;
  spokenTranscript?: string;
  onSpeakWord: (word: string) => void;
};

const CLARITY_META: Record<
  PronunciationFeedback['clarityLabel'],
  { label: string; badgeClass: string }
> = {
  excellent: { label: 'ばっちり通じる！', badgeClass: 'pronunciation-badge--excellent' },
  good: { label: 'ほぼOK・あと少し', badgeClass: 'pronunciation-badge--good' },
  needs_work: { label: 'ここを意識しよう', badgeClass: 'pronunciation-badge--needs-work' },
};

export function PronunciationCard({
  feedback,
  targetEnglish,
  spokenTranscript,
  onSpeakWord,
}: PronunciationCardProps) {
  const meta = CLARITY_META[feedback.clarityLabel];
  const wordTokens =
    targetEnglish && spokenTranscript
      ? compareSpokenWords(targetEnglish, spokenTranscript)
      : [];

  return (
    <section className="pronunciation-card" aria-label="発音チェック結果">
      <div className="pronunciation-card__header">
        <div className="pronunciation-score-group">
          <span className="pronunciation-score">発音クリア度 {feedback.score}点</span>
          <span className={`pronunciation-badge ${meta.badgeClass}`}>{meta.label}</span>
        </div>
      </div>

      {wordTokens.length > 0 && (
        <div>
          <p className="pronunciation-sublabel">単語ごとの一致（タップでゆっくり発音）</p>
          <div className="word-chips" role="list">
            {wordTokens.map((token, idx) => (
              <button
                key={`${token.targetWord}-${idx}`}
                type="button"
                role="listitem"
                className={`word-chip word-chip--${token.status}`}
                onClick={() => onSpeakWord(token.normalized || token.targetWord)}
                title={
                  token.status === 'matched'
                    ? 'はっきり聞き取れました'
                    : token.status === 'close'
                      ? '近い音で認識されました'
                      : '聞き取りにくかった／抜けた単語'
                }
              >
                {token.targetWord}
              </button>
            ))}
          </div>
          <p className="word-legend">
            <span>
              <i className="word-legend__dot word-legend__dot--matched" /> 一致
            </span>
            <span>
              <i className="word-legend__dot word-legend__dot--close" /> 近い音
            </span>
            <span>
              <i className="word-legend__dot word-legend__dot--missing" /> 要確認
            </span>
          </p>
        </div>
      )}

      <p className="pronunciation-card__summary">{feedback.summaryJa}</p>

      {feedback.issues.length > 0 && (
        <div className="pronunciation-issues">
          {feedback.issues.map((issue, idx) => (
            <div key={`${issue.word}-${idx}`} className="pronunciation-issue">
              <div className="pronunciation-issue__top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong className="pronunciation-issue__word">{issue.word}</strong>
                  {issue.heardAs && (
                    <span className="pronunciation-issue__heard">聞こえ方: {issue.heardAs}</span>
                  )}
                </div>
                <button
                  type="button"
                  className="msg-audio-btn"
                  onClick={() => onSpeakWord(issue.word)}
                  aria-label={`${issue.word}をゆっくり再生`}
                >
                  <VolumeIcon size={12} />
                  0.75x
                </button>
              </div>
              <p className="pronunciation-issue__tip">{issue.tipJa}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

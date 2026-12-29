import { useState } from 'react';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import type { SuggestedResponse } from '../../core/types';
import { HelpCircleIcon, VolumeIcon } from './Icons';

type HintChipsBarProps = {
  hints: SuggestedResponse[];
  speechRate: number;
  onPlayHint: (english: string, rate: number) => void;
  onExplainSentence?: (target: SentenceTutorTarget) => void;
};

export function HintChipsBar({
  hints,
  speechRate,
  onPlayHint,
  onExplainSentence,
}: HintChipsBarProps) {
  const [visible, setVisible] = useState(true);

  if (hints.length === 0) return null;

  return (
    <div className="hints-bar">
      <div className="hints-bar__head">
        <span>回答ヒント（タップして発音を聞く）</span>
        <button
          type="button"
          className="btn-text"
          style={{ fontSize: 11.5 }}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? '隠す' : '表示'}
        </button>
      </div>

      {visible && (
        <div className="hints-scroll">
          {hints.map((hint, idx) => (
            <div key={`${hint.english}-${idx}`} className="hint-chip">
              <button
                id={`hint-chip-${idx}`}
                type="button"
                className="hint-chip__main"
                onClick={() => onPlayHint(hint.english, speechRate)}
              >
                <span className="hint-chip__en">
                  <VolumeIcon size={13} style={{ color: 'var(--accent-coral)', flexShrink: 0 }} />
                  <span>{hint.english}</span>
                </span>
                <span className="hint-chip__ja">{hint.japanese}</span>
              </button>
              {onExplainSentence && (
                <button
                  id={`hint-chip-tutor-${idx}`}
                  type="button"
                  className="hint-chip__tutor"
                  aria-label={`${hint.english}の解説・質問`}
                  title="解説・質問"
                  onClick={() =>
                    onExplainSentence({
                      english: hint.english,
                      japanese: hint.japanese,
                      contextJa: 'ロールプレイ・回答ヒント',
                    })
                  }
                >
                  <HelpCircleIcon size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

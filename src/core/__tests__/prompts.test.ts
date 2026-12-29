import { describe, expect, it } from 'vitest';
import {
  buildPronunciationSystemInstruction,
  buildReviewSystemInstruction,
  buildRoleplaySystemInstruction,
} from '../gemini/prompts';
import { SCENARIOS } from '../scenarios/scenarios';
import type { PhraseItem } from '../types';

const cafe = SCENARIOS[0];

const samplePhrase: PhraseItem = {
  id: 'p-1',
  english: 'Could I switch to oat milk?',
  japanese: 'オーツミルクに変更できますか？',
  simpleAlternative: 'Oat milk, please.',
  nuanceNote: 'switch to は変更をお願いするときの万能表現',
  scenarioId: cafe.id,
  scenarioTitleJa: cafe.titleJa,
  source: 'coach',
  createdAt: 1000,
  lastReviewedAt: null,
  nextReviewAt: 1000,
  reviewCount: 0,
  masteryLevel: 0,
};

describe('Gemini / AI system prompts', () => {
  it('builds roleplay mode instruction with scenario metadata, missions, and literal transcription rule', () => {
    const prompt = buildRoleplaySystemInstruction(cafe, 'roleplay');
    expect(prompt).toContain(cafe.titleEn);
    expect(prompt).toContain(cafe.titleJa);
    expect(prompt).toContain(cafe.aiRole);
    expect(prompt).toContain(cafe.aiPersonaPrompt);
    expect(prompt).toContain('ROLEPLAY MODE is active.');
    expect(prompt).toContain('Scenario missions (0-based): 0:');
    expect(prompt).toContain('Literal transcription');
    expect(prompt).not.toContain('Personalization (due FSRS phrases');
  });

  it('builds coach mode instruction with pending target and adaptive learner context', () => {
    const prompt = buildRoleplaySystemInstruction(cafe, 'coach', 'Could I switch to oat milk?', {
      duePhrases: [
        {
          english: 'To go, please.',
          japanese: 'テイクアウトでお願いします。',
          retrievabilityPct: 72,
        },
      ],
      pronunciationFocus: [
        {
          label: 'L / R',
          sampleWords: ['latte', 'light'],
          tipJa: '舌先を上の前歯の裏に当てます。',
        },
      ],
    });

    expect(prompt).toContain('COACH MODE is active.');
    expect(prompt).toContain('Could I switch to oat milk?');
    expect(prompt).toContain('coachRepeatPassed');
    expect(prompt).toContain('Personalization (due FSRS phrases');
    expect(prompt).toContain('To go, please.');
    expect(prompt).toContain('L / R');
    expect(prompt).toContain('latte, light');
  });

  it('omits adaptive section when context lists are empty', () => {
    const prompt = buildRoleplaySystemInstruction(cafe, 'roleplay', undefined, {
      duePhrases: [],
      pronunciationFocus: [],
    });
    expect(prompt).not.toContain('Personalization (due FSRS phrases');
    expect(prompt).not.toContain('recurring pronunciation focus areas');
  });

  it('builds review instruction with optional simpleAlternative', () => {
    const withAlt = buildReviewSystemInstruction(samplePhrase);
    expect(withAlt).toContain(samplePhrase.japanese);
    expect(withAlt).toContain(samplePhrase.english);
    expect(withAlt).toContain(samplePhrase.nuanceNote);
    expect(withAlt).toContain('Acceptable simpler alternative: "Oat milk, please."');

    const withoutAlt = buildReviewSystemInstruction({
      ...samplePhrase,
      simpleAlternative: undefined,
    });
    expect(withoutAlt).not.toContain('Acceptable simpler alternative');
  });

  it('builds reaction reply review instruction distinctly from translation recall', () => {
    const reactionPrompt = buildReviewSystemInstruction({
      ...samplePhrase,
      scenarioId: 'quick-reaction',
      scenarioTitleJa: '英語3秒リアクション',
      reviewKind: 'reaction',
      promptEn: 'Would you like that for here or to go?',
      japanese: '店内でお召し上がりですか、お持ち帰りですか？',
      english: 'To go, please. Thanks!',
    });
    expect(reactionPrompt).toContain('REACTION REPLY QUIZ');
    expect(reactionPrompt).toContain('NOT translating the prompt');
    expect(reactionPrompt).toContain('Would you like that for here or to go?');
    expect(reactionPrompt).toContain('To go, please. Thanks!');
  });

  it('builds pronunciation instruction with hotspots and literal transcription rule', () => {
    const prompt = buildPronunciationSystemInstruction(
      'Can I get a tall iced latte, please?',
      'トールのアイスラテをひとつください。'
    );
    expect(prompt).toContain('Can I get a tall iced latte, please?');
    expect(prompt).toContain('トールのアイスラテをひとつください。');
    expect(prompt).toContain('Transcribe literally');
    expect(prompt).toContain('L/R');
    expect(prompt).toContain('TH');
    expect(prompt).toContain('V/B');
  });
});

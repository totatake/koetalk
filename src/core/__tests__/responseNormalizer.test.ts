import { describe, expect, it } from 'vitest';
import {
  buildJsonSchemaInstruction,
  extractJsonObject,
  normalizePronunciationEvalResponse,
  normalizePronunciationFeedback,
  normalizeReviewResponse,
  normalizeTurnResponse,
} from '../ai/responseNormalizer';
import { SCENARIOS } from '../scenarios/scenarios';
import type { PhraseItem } from '../types';

const cafe = SCENARIOS[0];

const samplePhrase: PhraseItem = {
  id: 'p-1',
  english: 'Could I switch to oat milk?',
  japanese: 'オーツミルクに変更できますか？',
  nuanceNote: 'switch to は変更をお願いする定番表現',
  scenarioId: cafe.id,
  scenarioTitleJa: cafe.titleJa,
  source: 'coach',
  createdAt: 1000,
  lastReviewedAt: null,
  nextReviewAt: 1000,
  reviewCount: 0,
  masteryLevel: 0,
};

describe('responseNormalizer', () => {
  it('normalizes pronunciation feedback with clamping, derived labels, filtering, and issue cap', () => {
    expect(normalizePronunciationFeedback(null)).toBeNull();
    expect(normalizePronunciationFeedback('bad')).toBeNull();
    expect(normalizePronunciationFeedback({ score: Number.NaN })).toBeNull();

    const high = normalizePronunciationFeedback({
      score: 104.6,
      issues: [
        { word: 'latte', heardAs: 'ratte', tipJa: 'Lの舌先を前歯の裏に当てます。' },
        { word: '', heardAs: 'x', tipJa: 'ignored' },
        { word: 'milk', heardAs: 'miruku', tipJa: '' },
        { word: 'oat', heardAs: 'oot', tipJa: '二重母音を意識します。' },
        { word: 'please', heardAs: 'puriizu', tipJa: '語尾の母音を抜きます。' },
        { word: 'extra', heardAs: 'ekisutora', tipJa: 'capped out' },
      ],
    });
    expect(high?.score).toBe(100);
    expect(high?.clarityLabel).toBe('excellent');
    expect(high?.summaryJa).toBeTruthy();
    expect(high?.issues).toHaveLength(3);
    expect(high?.issues.map((i) => i.word)).toEqual(['latte', 'oat', 'please']);

    const mid = normalizePronunciationFeedback({ score: 65 });
    expect(mid?.clarityLabel).toBe('good');
    expect(mid?.summaryJa).toBeTruthy();

    const low = normalizePronunciationFeedback({ score: -12 });
    expect(low?.score).toBe(0);
    expect(low?.clarityLabel).toBe('needs_work');
    expect(low?.summaryJa).toBeTruthy();
  });

  it('normalizes turn responses with safe fallbacks, audio/roleplay gating, and mission clamping', () => {
    const fallbackTurn = normalizeTurnResponse(
      {
        mode: 'invalid' as 'roleplay',
        detectedLanguage: 'fr' as 'en',
        userTranscript: '   ',
        aiMessage: '',
        suggestedResponses: [],
        pronunciationFeedback: {
          score: 88,
          clarityLabel: 'excellent',
          summaryJa: 'クリアです',
          issues: [],
        },
        completedMissionIndices: [2, 0, 2, -1, 99, 1.5],
      },
      cafe,
      'text',
      'Can I order a latte?'
    );

    expect(fallbackTurn.mode).toBe('roleplay');
    expect(fallbackTurn.detectedLanguage).toBe('en');
    expect(fallbackTurn.userTranscript).toBe('Can I order a latte?');
    expect(fallbackTurn.aiMessage).toBe('Could you say that one more time?');
    expect(fallbackTurn.suggestedResponses).toEqual(cafe.initialHints.slice(0, 3));
    expect(fallbackTurn.pronunciationFeedback).toBeNull();
    expect(fallbackTurn.completedMissionIndices).toEqual([0, 2]);

    const coachAudioTurn = normalizeTurnResponse(
      {
        mode: 'coach',
        pronunciationFeedback: {
          score: 70,
          clarityLabel: 'good',
          summaryJa: 'good',
          issues: [],
        },
      },
      cafe,
      'audio'
    );
    expect(coachAudioTurn.pronunciationFeedback).toBeNull();

    const roleplayAudioTurn = normalizeTurnResponse(
      {
        mode: 'roleplay',
        pronunciationFeedback: {
          score: 91,
          clarityLabel: 'excellent',
          summaryJa: 'とても自然です',
          issues: [],
        },
      },
      cafe,
      'audio'
    );
    expect(roleplayAudioTurn.pronunciationFeedback?.score).toBe(91);
  });

  it('normalizes review and pronunciation evaluation responses', () => {
    const textReview = normalizeReviewResponse(
      {
        passed: true,
        pronunciationFeedback: {
          score: 80,
          clarityLabel: 'good',
          summaryJa: 'should be stripped',
          issues: [],
        },
      },
      samplePhrase,
      'text',
      'oat milk please'
    );
    expect(textReview.passed).toBe(true);
    expect(textReview.userTranscript).toBe('oat milk please');
    expect(textReview.naturalExample).toBe(samplePhrase.english);
    expect(textReview.pronunciationFeedback).toBeNull();

    const audioReview = normalizeReviewResponse(
      {
        passed: false,
        pronunciationFeedback: {
          score: 72,
          clarityLabel: 'good',
          summaryJa: '惜しいです',
          issues: [],
        },
      },
      samplePhrase,
      'audio'
    );
    expect(audioReview.feedbackJa).toContain('おしいです');
    expect(audioReview.pronunciationFeedback?.score).toBe(72);

    const pronFallback = normalizePronunciationEvalResponse({}, 'fallback text');
    expect(pronFallback.userTranscript).toBe('fallback text');
    expect(pronFallback.pronunciationFeedback.score).toBe(75);
    expect(pronFallback.pronunciationFeedback.clarityLabel).toBe('good');
  });

  it('extracts JSON objects from plain, fenced, and prose-wrapped text and rejects invalid output', () => {
    expect(extractJsonObject<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true });
    expect(
      extractJsonObject<{ mode: string }>('Here you go:\n```json\n{"mode":"coach"}\n```\nDone.')
    ).toEqual({ mode: 'coach' });
    expect(extractJsonObject<{ n: number }>('Result => {"n": 42} (end)')).toEqual({ n: 42 });
    expect(() => extractJsonObject('no json here')).toThrow(
      'AIの応答JSONを読み取れませんでした'
    );
  });

  it('builds schema instructions containing required keys for each request kind', () => {
    const turn = buildJsonSchemaInstruction('turn');
    expect(turn).toContain('"mode"');
    expect(turn).toContain('"suggestedResponses"');
    expect(turn).toContain('"completedMissionIndices"');

    const review = buildJsonSchemaInstruction('review');
    expect(review).toContain('"passed"');
    expect(review).toContain('"naturalExample"');

    const pron = buildJsonSchemaInstruction('pronunciation');
    expect(pron).toContain('"userTranscript"');
    expect(pron).toContain('"pronunciationFeedback"');
  });
});

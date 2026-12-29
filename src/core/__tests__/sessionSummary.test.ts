import { describe, expect, it } from 'vitest';
import {
  buildSessionSummary,
  getScenarioMissions,
  normalizeCompletedMissionIndices,
} from '../conversation/sessionSummary';
import { SCENARIOS } from '../scenarios/scenarios';
import type { ChatMessage } from '../types';

describe('Roleplay missions and 3-point session summary (Phase 5-3)', () => {
  it('provides 3 non-empty missions for every built-in scenario', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(19);
    for (const scenario of SCENARIOS) {
      const missions = getScenarioMissions(scenario);
      expect(missions, scenario.id).toHaveLength(3);
      for (const m of missions) {
        expect(m.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('normalizes mission indices safely', () => {
    expect(normalizeCompletedMissionIndices([2, 0, 2, -1, 3, '1', 1], 3)).toEqual([0, 1, 2]);
  });

  it('prioritizes meaningful rephrases, deduplicates, and computes pronunciation summary', () => {
    const scenario = SCENARIOS[0];
    const messages: ChatMessage[] = [
      {
        id: 'ai-1',
        sender: 'ai',
        text: 'Hi!',
        timestamp: 1000,
        mode: 'roleplay',
      },
      {
        id: 'u-1',
        sender: 'user',
        text: 'I want latte',
        timestamp: 2000,
        mode: 'roleplay',
        grammarFeedback: {
          original: 'I want latte',
          corrected: 'I would like a latte, please.',
          naturalAlternative: 'Could I get a latte, please?',
          explanationJa: '丁寧に注文できます。',
          isGreat: false,
        },
        pronunciationFeedback: {
          score: 72,
          clarityLabel: 'good',
          summaryJa: 'latte の L を意識しましょう。',
          issues: [
            {
              word: 'latte',
              heardAs: 'ラテ',
              tipJa: '舌先を上の歯の裏につけましょう。',
            },
          ],
        },
      },
      {
        id: 'u-2',
        sender: 'user',
        text: 'Could I get a latte, please?',
        timestamp: 3000,
        mode: 'roleplay',
        grammarFeedback: {
          original: 'Could I get a latte, please?',
          corrected: 'Could I get a latte, please?',
          naturalAlternative: 'Could I get a latte, please?',
          explanationJa: 'とても自然です！',
          isGreat: true,
        },
        pronunciationFeedback: {
          score: 84,
          clarityLabel: 'good',
          summaryJa: 'クリアです！',
          issues: [],
        },
      },
    ];

    const summary = buildSessionSummary(messages, scenario, [0, 1], [1800, 2600]);
    expect(summary.missionDoneCount).toBe(2);
    expect(summary.greatTurnCount).toBe(1);
    expect(summary.bestRephrases).toHaveLength(1);
    expect(summary.bestRephrases[0].better).toBe('Could I get a latte, please?');
    expect(summary.avgPronunciationScore).toBe(78);
    expect(summary.pronunciationSummaryJa).toContain('平均 78 点');
    expect(summary.pronunciationSummaryJa).toContain('latte');
    expect(summary.avgReactionMs).toBe(2200);
    expect(summary.reactionSummaryJa).toContain('反応が速く');
  });

  it('handles empty sessions gracefully', () => {
    const summary = buildSessionSummary([], SCENARIOS[0], []);
    expect(summary.missionDoneCount).toBe(0);
    expect(summary.bestRephrases).toEqual([]);
    expect(summary.avgPronunciationScore).toBeNull();
    expect(summary.pronunciationSummaryJa).toBeNull();
    expect(summary.avgReactionMs).toBeNull();
    expect(summary.reactionSummaryJa).toBeNull();
  });
});

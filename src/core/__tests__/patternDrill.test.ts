import { describe, expect, it } from 'vitest';
import { buildPatternDrillForScenario } from '../scenarios/patternDrill';
import { buildFallbackCustomScenario } from '../scenarios/scenarioGenerator';
import { SCENARIOS } from '../scenarios/scenarios';

describe('30-second 5-slot pattern drill (Phase 5-5)', () => {
  it('returns exactly 5 valid substitution slots for every built-in scenario', () => {
    for (const scenario of SCENARIOS) {
      const drill = buildPatternDrillForScenario(scenario);
      expect(drill.patternTemplate, scenario.id).toContain('___');
      expect(drill.patternMeaningJa.length, scenario.id).toBeGreaterThan(0);
      expect(drill.items, scenario.id).toHaveLength(5);
      for (const item of drill.items) {
        expect(item.fullEnglish).toContain(item.highlightWord);
        expect(item.fullJapanese.length).toBeGreaterThan(0);
      }
    }
  });

  it('builds a category-appropriate 5-slot drill for custom scenarios', () => {
    const custom = buildFallbackCustomScenario({
      promptJa: '来週の会議で納期を延ばしたい',
      level: 'intermediate',
    });
    const drill = buildPatternDrillForScenario(custom);
    expect(drill.items).toHaveLength(5);
    expect(drill.patternTemplate).toContain('___');
  });
});

import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../scenarios/scenarios';

describe('Scenario library integrity', () => {
  it('has unique scenario IDs and unique warmup phrase IDs', () => {
    const scenarioIds = SCENARIOS.map((s) => s.id);
    expect(new Set(scenarioIds).size).toBe(scenarioIds.length);

    const warmupIds = SCENARIOS.flatMap((s) => s.warmupPhrases.map((w) => w.id));
    expect(new Set(warmupIds).size).toBe(warmupIds.length);
  });

  it('ensures every scenario has complete prompts, hints, and warmup phrases', () => {
    for (const scenario of SCENARIOS) {
      expect(scenario.titleJa.trim().length).toBeGreaterThan(0);
      expect(scenario.titleEn.trim().length).toBeGreaterThan(0);
      expect(scenario.aiPersonaPrompt.trim().length).toBeGreaterThan(0);
      expect(scenario.openingMessageEn.trim().length).toBeGreaterThan(0);
      expect(scenario.openingMessageJa.trim().length).toBeGreaterThan(0);
      expect(scenario.initialHints).toHaveLength(3);
      expect(scenario.warmupPhrases.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('provides at least 5 scenarios each for travel, business, and freetalk across levels', () => {
    for (const category of ['travel', 'business', 'freetalk'] as const) {
      const items = SCENARIOS.filter((s) => s.category === category);
      expect(items.length).toBeGreaterThanOrEqual(5);

      const levels = new Set(items.map((s) => s.level));
      expect(levels.size).toBeGreaterThanOrEqual(2);
    }
    expect(SCENARIOS.length).toBe(19);
  });
});

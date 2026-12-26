import { describe, expect, it } from 'vitest';
import { compareSpokenWords } from '../pronunciation/wordMatch';

describe('compareSpokenWords', () => {
  it('marks exact matches ignoring casing and punctuation', () => {
    const result = compareSpokenWords(
      'Can I get a tall iced latte, please?',
      'can i get a tall iced latte please'
    );
    expect(result.every((t) => t.status === 'matched')).toBe(true);
    expect(result[6].targetWord).toBe('latte,');
    expect(result[6].normalized).toBe('latte');
  });

  it('distinguishes close matches and missing words', () => {
    const result = compareSpokenWords(
      'Could I switch to oat milk?',
      'could i swich to milk'
    );
    expect(result.map((t) => t.status)).toEqual([
      'matched',
      'matched',
      'close',
      'matched',
      'missing',
      'matched',
    ]);
  });

  it('handles contractions and empty transcripts cleanly', () => {
    const result = compareSpokenWords("I'll take it to go.", '');
    expect(result).toHaveLength(5);
    expect(result[0].normalized).toBe("i'll");
    expect(result.every((t) => t.status === 'missing')).toBe(true);
  });
});

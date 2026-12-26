export type WordMatchStatus = 'matched' | 'close' | 'missing';

export type WordMatchToken = {
  targetWord: string;
  normalized: string;
  status: WordMatchStatus;
};

function normalizeToken(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '');
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[b.length];
}

export function compareSpokenWords(
  targetEnglish: string,
  spokenTranscript: string
): WordMatchToken[] {
  const targetParts = targetEnglish
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (targetParts.length === 0) return [];

  const spokenNorms = spokenTranscript
    .trim()
    .split(/\s+/)
    .map(normalizeToken)
    .filter((w) => w.length > 0);

  let cursor = 0;

  return targetParts.map((targetWord) => {
    const normalized = normalizeToken(targetWord);
    if (!normalized) {
      return { targetWord, normalized, status: 'matched' as const };
    }

    // Search forward greedily for an exact match first.
    let exactIndex = -1;
    for (let i = cursor; i < spokenNorms.length; i += 1) {
      if (spokenNorms[i] === normalized) {
        exactIndex = i;
        break;
      }
    }

    if (exactIndex !== -1) {
      cursor = exactIndex + 1;
      return { targetWord, normalized, status: 'matched' as const };
    }

    // Allow a small typo / near-phonetic difference for longer words.
    if (normalized.length >= 4) {
      let closeIndex = -1;
      for (let i = cursor; i < spokenNorms.length; i += 1) {
        const candidate = spokenNorms[i];
        if (candidate.length >= 3 && levenshteinDistance(normalized, candidate) <= 1) {
          closeIndex = i;
          break;
        }
      }
      if (closeIndex !== -1) {
        cursor = closeIndex + 1;
        return { targetWord, normalized, status: 'close' as const };
      }
    }

    // Fall back to checking earlier spoken tokens in case word order shifted.
    if (spokenNorms.includes(normalized)) {
      return { targetWord, normalized, status: 'close' as const };
    }

    return { targetWord, normalized, status: 'missing' as const };
  });
}

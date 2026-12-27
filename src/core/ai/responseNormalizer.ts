import {
  getScenarioMissions,
  normalizeCompletedMissionIndices,
} from '../conversation/sessionSummary';
import type {
  GeminiTurnResponse,
  PhraseItem,
  PronunciationEvalResponse,
  PronunciationFeedback,
  PronunciationIssue,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';

export function normalizePronunciationFeedback(raw: unknown): PronunciationFeedback | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawScore = typeof obj.score === 'number' && Number.isFinite(obj.score) ? obj.score : null;
  if (rawScore === null) return null;

  const score = Math.min(100, Math.max(0, Math.round(rawScore)));
  const clarityLabel: PronunciationFeedback['clarityLabel'] =
    obj.clarityLabel === 'excellent' ||
    obj.clarityLabel === 'good' ||
    obj.clarityLabel === 'needs_work'
      ? obj.clarityLabel
      : score >= 85
        ? 'excellent'
        : score >= 65
          ? 'good'
          : 'needs_work';

  const summaryJa =
    typeof obj.summaryJa === 'string' && obj.summaryJa.trim()
      ? obj.summaryJa.trim()
      : score >= 85
        ? 'とてもクリアで聞き取りやすい発音です！'
        : score >= 65
          ? 'しっかり意味が伝わる発音です。ポイントを意識するとさらに自然になります。'
          : 'お手本をゆっくり聞きながら、意識する音を1つずつ試してみましょう。';

  const rawIssues = Array.isArray(obj.issues) ? obj.issues : [];
  const issues: PronunciationIssue[] = rawIssues
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      word: typeof item.word === 'string' ? item.word.trim() : '',
      heardAs: typeof item.heardAs === 'string' ? item.heardAs.trim() : '',
      tipJa: typeof item.tipJa === 'string' ? item.tipJa.trim() : '',
    }))
    .filter((item) => item.word.length > 0 && item.tipJa.length > 0)
    .slice(0, 3);

  return {
    score,
    clarityLabel,
    summaryJa,
    issues,
  };
}

export function normalizeTurnResponse(
  raw: Partial<GeminiTurnResponse>,
  scenario: Scenario,
  inputType: TurnInput['type'],
  fallbackTranscript = ''
): GeminiTurnResponse {
  const mode = raw.mode === 'coach' ? 'coach' : 'roleplay';
  const detectedLanguage =
    raw.detectedLanguage === 'ja' || raw.detectedLanguage === 'mixed' ? raw.detectedLanguage : 'en';

  const suggestions = Array.isArray(raw.suggestedResponses)
    ? raw.suggestedResponses
        .filter(
          (item): item is { english: string; japanese: string } =>
            Boolean(item) && typeof item.english === 'string' && typeof item.japanese === 'string'
        )
        .slice(0, 3)
    : [];

  return {
    mode,
    detectedLanguage,
    userTranscript:
      typeof raw.userTranscript === 'string' && raw.userTranscript.trim()
        ? raw.userTranscript
        : fallbackTranscript,
    aiMessage:
      typeof raw.aiMessage === 'string' && raw.aiMessage.trim()
        ? raw.aiMessage
        : 'Could you say that one more time?',
    japaneseTranslation:
      typeof raw.japaneseTranslation === 'string' ? raw.japaneseTranslation : '',
    suggestedResponses: suggestions.length > 0 ? suggestions : scenario.initialHints.slice(0, 3),
    coachAdvice: raw.coachAdvice ?? null,
    grammarFeedback: raw.grammarFeedback ?? null,
    pronunciationFeedback:
      inputType === 'audio' && mode === 'roleplay'
        ? normalizePronunciationFeedback(raw.pronunciationFeedback)
        : null,
    extractedPhrase: raw.extractedPhrase ?? null,
    coachRepeatPassed: Boolean(raw.coachRepeatPassed),
    completedMissionIndices: normalizeCompletedMissionIndices(
      raw.completedMissionIndices,
      getScenarioMissions(scenario).length
    ),
  };
}

export function normalizeReviewResponse(
  parsed: Partial<ReviewEvalResponse>,
  phrase: PhraseItem,
  inputType: TurnInput['type'],
  fallbackTranscript = ''
): ReviewEvalResponse {
  return {
    passed: Boolean(parsed.passed),
    userTranscript:
      typeof parsed.userTranscript === 'string' && parsed.userTranscript.trim()
        ? parsed.userTranscript
        : fallbackTranscript,
    feedbackJa:
      typeof parsed.feedbackJa === 'string' && parsed.feedbackJa.trim()
        ? parsed.feedbackJa
        : parsed.passed
          ? 'しっかり意図が伝わっています！'
          : 'おしいです！もう一度ゆっくり声に出してみましょう。',
    naturalExample:
      typeof parsed.naturalExample === 'string' && parsed.naturalExample.trim()
        ? parsed.naturalExample
        : phrase.english,
    pronunciationFeedback:
      inputType === 'audio'
        ? normalizePronunciationFeedback(parsed.pronunciationFeedback)
        : null,
  };
}

export function normalizePronunciationEvalResponse(
  parsed: Partial<PronunciationEvalResponse>,
  fallbackTranscript = ''
): PronunciationEvalResponse {
  const normalized = normalizePronunciationFeedback(parsed.pronunciationFeedback) ?? {
    score: 75,
    clarityLabel: 'good' as const,
    summaryJa: 'しっかり声に出せました！お手本と聞き比べてリズムを真似してみましょう。',
    issues: [],
  };

  return {
    userTranscript:
      typeof parsed.userTranscript === 'string' && parsed.userTranscript.trim()
        ? parsed.userTranscript
        : fallbackTranscript,
    pronunciationFeedback: normalized,
  };
}

export function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const candidates: string[] = [trimmed];

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) {
    candidates.push(fenced[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') {
        return parsed as T;
      }
    } catch {
      // Try next candidate
    }
  }

  throw new Error('AIの応答JSONを読み取れませんでした。もう一度お試しください。');
}

export function buildJsonSchemaInstruction(kind: 'turn' | 'review' | 'pronunciation'): string {
  if (kind === 'turn') {
    return [
      'Return ONLY a single valid JSON object matching these exact keys:',
      '{',
      '  "mode": "roleplay" | "coach",',
      '  "detectedLanguage": "en" | "ja" | "mixed",',
      '  "userTranscript": string,',
      '  "aiMessage": string,',
      '  "japaneseTranslation": string,',
      '  "suggestedResponses": [{ "english": string, "japanese": string }] (up to 3),',
      '  "coachAdvice": { "simpleOption": { "english": string, "japaneseNote": string }, "naturalOption": { "english": string, "japaneseNote": string }, "explanation": string, "repeatPrompt": string } | null,',
      '  "grammarFeedback": { "original": string, "corrected": string, "naturalAlternative": string, "explanationJa": string, "isGreat": boolean } | null,',
      '  "pronunciationFeedback": { "score": number (0-100), "clarityLabel": "excellent" | "good" | "needs_work", "summaryJa": string, "issues": [{ "word": string, "heardAs": string, "tipJa": string }] } | null,',
      '  "extractedPhrase": { "english": string, "japanese": string, "simpleAlternative": string, "nuanceNote": string } | null,',
      '  "coachRepeatPassed": boolean,',
      '  "completedMissionIndices": number[] (0-based indices of accomplished missions)',
      '}',
    ].join('\n');
  }

  if (kind === 'review') {
    return [
      'Return ONLY a single valid JSON object matching these exact keys:',
      '{',
      '  "passed": boolean,',
      '  "userTranscript": string,',
      '  "feedbackJa": string,',
      '  "naturalExample": string,',
      '  "pronunciationFeedback": { "score": number (0-100), "clarityLabel": "excellent" | "good" | "needs_work", "summaryJa": string, "issues": [{ "word": string, "heardAs": string, "tipJa": string }] } | null',
      '}',
    ].join('\n');
  }

  return [
    'Return ONLY a single valid JSON object matching these exact keys:',
    '{',
    '  "userTranscript": string,',
    '  "pronunciationFeedback": { "score": number (0-100), "clarityLabel": "excellent" | "good" | "needs_work", "summaryJa": string, "issues": [{ "word": string, "heardAs": string, "tipJa": string }] }',
    '}',
  ].join('\n');
}

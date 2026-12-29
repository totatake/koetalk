import type { LocalAiRuntime } from '../../ports/LocalAi';
import type {
  AiConversationClient,
  EvaluatePronunciationParams,
  EvaluateReviewParams,
  SendTurnParams,
} from '../gemini/client';
import {
  buildPronunciationSystemInstruction,
  buildReviewSystemInstruction,
  buildRoleplaySystemInstruction,
} from '../gemini/prompts';
import { compareSpokenWords } from '../pronunciation/wordMatch';
import {
  buildAskSentenceJsonInstruction,
  buildAskSentenceSystemInstruction,
  buildAskSentenceUserPrompt,
  buildExplainSentenceJsonInstruction,
  buildExplainSentenceSystemInstruction,
  buildExplainSentenceUserPrompt,
  buildLocalSentenceExplanation,
  buildLocalSentenceQuestionAnswer,
  normalizeSentenceExplanation,
  normalizeSentenceQuestionAnswer,
  type AskSentenceQuestionParams,
  type ExplainSentenceParams,
  type SentenceExplanation,
  type SentenceQuestionAnswer,
} from '../tutor/sentenceTutor';
import {
  buildPhraseAuditJsonInstruction,
  buildPhraseAuditSystemInstruction,
  buildPhraseAuditUserPrompt,
  buildScenarioAuditJsonInstruction,
  buildScenarioAuditSystemInstruction,
  buildScenarioAuditUserPrompt,
  buildUnavailablePhraseAudit,
  buildUnavailableScenarioAudit,
  normalizePhraseAuditResult,
  normalizeScenarioAuditResult,
  type AuditPhrasesParams,
  type AuditScenarioParams,
  type PhraseAuditResult,
  type ScenarioAuditResult,
} from '../maintenance/contentPolish';
import {
  buildLocalQuickReactionSummary,
  buildQuickReactionDigest,
  buildQuickReactionEvalJsonInstruction,
  buildQuickReactionEvalSystemInstruction,
  normalizeQuickReactionSummary,
  type EvaluateQuickReactionsParams,
  type QuickReactionSummaryResult,
} from '../spontaneity/quickReaction';
import {
  buildLearningInsightsJsonInstruction,
  buildLearningInsightsSystemInstruction,
  buildLearningInsightsUserDigest,
  buildLocalLearningInsights,
  normalizeLearningInsights,
  selectSessionsForInsights,
  type GenerateLearningInsightsParams,
  type LearningInsightsResult,
} from '../analytics/learningInsights';
import {
  buildFallbackCustomScenario,
  buildScenarioGenJsonInstruction,
  buildScenarioGenSystemInstruction,
  normalizeGeneratedScenario,
  type GenerateScenarioParams,
} from '../scenarios/scenarioGenerator';
import type {
  GeminiTurnResponse,
  PronunciationEvalResponse,
  PronunciationFeedback,
  PronunciationIssue,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';
import {
  buildJsonSchemaInstruction,
  extractJsonObject,
  normalizePronunciationEvalResponse,
  normalizeReviewResponse,
  normalizeTurnResponse,
} from './responseNormalizer';

const JAPANESE_CHAR_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

function extractInputText(input: TurnInput): string {
  if (input.type === 'text') return input.text.trim();
  return (input.transcript ?? '').trim();
}

function buildHotspotTips(targetEnglish: string): PronunciationIssue[] {
  const words = targetEnglish
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z']/g, ''))
    .filter((w) => w.length >= 2);
  const tips: PronunciationIssue[] = [];
  const seen = new Set<string>();

  for (const word of words) {
    if (tips.length >= 3) break;
    const lower = word.toLowerCase();
    if (!seen.has('th') && lower.includes('th')) {
      seen.add('th');
      tips.push({
        word,
        heardAs: 'TH の音',
        tipJa: '舌先を上の前歯の裏に軽く当てて、息を漏らすように発音するとクリアになります。',
      });
    } else if (!seen.has('rl') && (lower.includes('l') || lower.includes('r'))) {
      seen.add('rl');
      tips.push({
        word,
        heardAs: 'R / L の区別',
        tipJa:
          lower.includes('l') && !lower.includes('r')
            ? 'Lは舌先を上の歯ぐきの裏につけて明るく響かせます。'
            : 'Rは舌先を口の中のどこにも付けず、軽く丸めて喉から響かせます。',
      });
    } else if (!seen.has('vf') && (lower.includes('v') || lower.includes('f'))) {
      seen.add('vf');
      tips.push({
        word,
        heardAs: lower.includes('v') ? 'V の音' : 'F の音',
        tipJa: '上の前歯を下唇に軽く触れさせて息を流すと、日本語のバ行・ハ行と区別しやすくなります。',
      });
    } else if (!seen.has('end') && /[kptgd]$/.test(lower) && lower.length >= 4) {
      seen.add('end');
      tips.push({
        word,
        heardAs: '語尾の子音止め',
        tipJa: 'カタカナの母音（「ト」「ク」等）を足さず、最後の子音の息だけでスッと終えると自然です。',
      });
    }
  }

  return tips;
}

function buildOfflinePronunciationFeedback(
  targetEnglish: string,
  transcript: string,
  isAudio: boolean
): PronunciationFeedback {
  const cleanedTarget = targetEnglish.trim();
  const cleanedTranscript = transcript.trim();

  if (!cleanedTranscript) {
    return {
      score: isAudio ? 72 : 70,
      clarityLabel: 'good',
      summaryJa: isAudio
        ? 'オフライン音声認識の文字起こしが取得できませんでした。お手本と聞き比べて声に出してみましょう。'
        : 'テキストを確認して、お手本の音声を真似しながら声に出してみましょう。',
      issues: buildHotspotTips(cleanedTarget),
    };
  }

  const tokens = compareSpokenWords(cleanedTarget, cleanedTranscript);
  const matched = tokens.filter((t) => t.status === 'matched').length;
  const close = tokens.filter((t) => t.status === 'close').length;
  const score = tokens.length > 0 ? Math.round(((matched + close * 0.6) / tokens.length) * 100) : 75;
  const clarityLabel: PronunciationFeedback['clarityLabel'] =
    score >= 85 ? 'excellent' : score >= 65 ? 'good' : 'needs_work';

  const mismatchIssues: PronunciationIssue[] = tokens
    .filter((t) => t.status !== 'matched')
    .slice(0, 3)
    .map((t) => ({
      word: t.targetWord,
      heardAs: t.status === 'close' ? '近い音として認識' : '（聞き取れず）',
      tipJa: 'お手本をタップしてゆっくり聞き、口の形と語尾の子音を真似してみましょう。',
    }));

  const issues = mismatchIssues.length > 0 ? mismatchIssues : buildHotspotTips(cleanedTarget);

  return {
    score,
    clarityLabel,
    summaryJa:
      score >= 85
        ? '端末内エンジンでの単語一致率がとても高いです！このまま自然なリズムで続けましょう。'
        : score >= 65
          ? 'しっかり意味が伝わっています。気になる音のポイントを1つだけ意識してみましょう。'
          : 'お手本と認識結果を見比べて、抜けやすい単語を1つずつゆっくり練習しましょう。',
    issues,
  };
}

function buildOfflineTurnResponse(params: SendTurnParams): GeminiTurnResponse {
  const { scenario, currentMode, input } = params;
  const userText = extractInputText(input);

  if (!userText) {
    return {
      mode: currentMode,
      detectedLanguage: 'en',
      userTranscript: '',
      aiMessage: "I couldn't quite catch that. Could you try saying it one more time?",
      japaneseTranslation: 'うまく聞き取れませんでした。もう一度ゆっくり話してみてください。',
      suggestedResponses: scenario.initialHints.slice(0, 3),
      coachAdvice: null,
      grammarFeedback: null,
      pronunciationFeedback: null,
      extractedPhrase: null,
      coachRepeatPassed: false,
    };
  }

  const isJapanese = JAPANESE_CHAR_REGEX.test(userText);
  if (isJapanese) {
    const simple = scenario.initialHints[0] ?? {
      english: 'Could you help me with this?',
      japanese: 'これを手伝っていただけますか？',
    };
    const natural = scenario.warmupPhrases[0]
      ? {
          english: scenario.warmupPhrases[0].english,
          japanese: scenario.warmupPhrases[0].japanese,
        }
      : {
          english: simple.english,
          japanese: simple.japanese,
        };

    return {
      mode: 'coach',
      detectedLanguage: 'ja',
      userTranscript: userText,
      aiMessage: 'いい質問です！まずは簡単な言い方から声に出してみましょう。',
      japaneseTranslation: 'まずは下の表現をそのままリピートしてみてください（オフラインコーチ）。',
      suggestedResponses: scenario.initialHints.slice(0, 3),
      coachAdvice: {
        simpleOption: {
          english: simple.english,
          japaneseNote: simple.japanese,
        },
        naturalOption: {
          english: natural.english,
          japaneseNote: natural.japanese,
        },
        explanation:
          '端末内蔵オフラインモードで、このシーンでそのまま使える定番表現を提案しています。',
        repeatPrompt: `まずは "${simple.english}" を声に出してみましょう！`,
      },
      grammarFeedback: null,
      pronunciationFeedback: null,
      extractedPhrase: {
        english: natural.english,
        japanese: userText,
        simpleAlternative: simple.english !== natural.english ? simple.english : undefined,
        nuanceNote: `${scenario.titleJa}でそのまま使える定番表現（端末内蔵AIで自動保存）。`,
      },
      coachRepeatPassed: false,
    };
  }

  const isCoachResume = currentMode === 'coach';
  const nextHint = scenario.initialHints[params.history.length % scenario.initialHints.length];
  const aiMessage = isCoachResume
    ? `Awesome! That sounded great. Let's continue! ${nextHint ? `Could you tell me more?` : 'Anything else?'}`
    : scenario.level === 'advanced'
      ? `That's a really clear point! How would you follow up on that in this situation?`
      : `Got it! Sounds good. Anything else you'd like to say or ask?`;

  const japaneseTranslation = isCoachResume
    ? 'ばっちり言えました！ロールプレイを続けましょう。他に伝えたいことはありますか？'
    : 'なるほど、伝わっています！続けてもう少し話してみてください。';

  return {
    mode: 'roleplay',
    detectedLanguage: 'en',
    userTranscript: userText,
    aiMessage,
    japaneseTranslation,
    suggestedResponses: scenario.initialHints.slice(0, 3),
    coachAdvice: null,
    grammarFeedback: {
      original: userText,
      corrected: userText,
      naturalAlternative:
        nextHint?.english ?? scenario.warmupPhrases[0]?.english ?? userText,
      explanationJa: isCoachResume
        ? '日本語ヘルプのあとにすぐ英語で言い直せました！この調子です。'
        : 'オフラインモードでしっかり記録しました。より細かな文法添削や音響発音矯正はGemini接続時に利用できます。',
      isGreat: true,
    },
    pronunciationFeedback:
      input.type === 'audio'
        ? buildOfflinePronunciationFeedback(
            params.pendingCoachTarget ?? nextHint?.english ?? userText,
            userText,
            true
          )
        : null,
    extractedPhrase: null,
    coachRepeatPassed: isCoachResume,
  };
}

export class LocalAiClient implements AiConversationClient {
  readonly kind = 'local' as const;
  private readonly runtime?: LocalAiRuntime;

  constructor(options?: { runtime?: LocalAiRuntime }) {
    this.runtime = options?.runtime;
  }

  private async tryRuntimePrompt<T>(systemText: string, userPrompt: string): Promise<T | null> {
    if (!this.runtime) return null;
    try {
      const status = await this.runtime.getStatus();
      if (status.availability !== 'ready') return null;
      const raw = await this.runtime.prompt(systemText, userPrompt);
      return extractJsonObject<T>(raw);
    } catch {
      return null;
    }
  }

  async sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse> {
    const userText = extractInputText(params.input);
    if (userText && this.runtime) {
      const systemText = [
        buildRoleplaySystemInstruction(
          params.scenario,
          params.currentMode,
          params.pendingCoachTarget,
          params.adaptiveContext
        ),
        buildJsonSchemaInstruction('turn'),
      ].join('\n\n');

      const historyText = params.history
        .slice(-6)
        .map((h) => `${h.role === 'model' ? 'AI' : 'User'}: ${h.text}`)
        .join('\n');
      const userPrompt = historyText
        ? `Recent conversation:\n${historyText}\n\nLatest user utterance:\n${userText}`
        : `Latest user utterance:\n${userText}`;

      const parsed = await this.tryRuntimePrompt<Partial<GeminiTurnResponse>>(
        systemText,
        userPrompt
      );
      if (parsed) {
        return normalizeTurnResponse(parsed, params.scenario, params.input.type, userText);
      }
    }

    return buildOfflineTurnResponse(params);
  }

  async evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse> {
    const userText = extractInputText(params.input);
    if (userText && this.runtime) {
      const systemText = [
        buildReviewSystemInstruction(params.phrase),
        buildJsonSchemaInstruction('review'),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Partial<ReviewEvalResponse>>(
        systemText,
        userText
      );
      if (parsed) {
        return normalizeReviewResponse(parsed, params.phrase, params.input.type, userText);
      }
    }

    if (!userText) {
      return {
        passed: false,
        userTranscript: '',
        feedbackJa: 'うまく認識できませんでした。もう一度ゆっくり話すか、文字入力で試してください。',
        naturalExample: params.phrase.english,
        pronunciationFeedback:
          params.input.type === 'audio'
            ? buildOfflinePronunciationFeedback(params.phrase.english, '', true)
            : null,
      };
    }

    const tokens = compareSpokenWords(params.phrase.english, userText);
    const matched = tokens.filter((t) => t.status === 'matched').length;
    const close = tokens.filter((t) => t.status === 'close').length;
    const ratio = tokens.length > 0 ? (matched + close * 0.6) / tokens.length : 0;
    const passed = ratio >= 0.55;

    return {
      passed,
      userTranscript: userText,
      feedbackJa: passed
        ? 'いい感じです！お手本に近い表現でしっかり声に出せました。'
        : 'おしい！お手本と色の付いた単語を見比べて、もう一度声に出してみましょう。',
      naturalExample: params.phrase.english,
      pronunciationFeedback:
        params.input.type === 'audio'
          ? buildOfflinePronunciationFeedback(params.phrase.english, userText, true)
          : null,
    };
  }

  async evaluatePronunciation(
    params: EvaluatePronunciationParams
  ): Promise<PronunciationEvalResponse> {
    const userText = extractInputText(params.input);
    if (userText && this.runtime) {
      const systemText = [
        buildPronunciationSystemInstruction(params.targetEnglish, params.targetJapanese),
        buildJsonSchemaInstruction('pronunciation'),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Partial<PronunciationEvalResponse>>(
        systemText,
        userText
      );
      if (parsed) {
        return normalizePronunciationEvalResponse(parsed, userText);
      }
    }

    return {
      userTranscript: userText,
      pronunciationFeedback: buildOfflinePronunciationFeedback(
        params.targetEnglish,
        userText,
        params.input.type === 'audio'
      ),
    };
  }

  async generateScenario(params: GenerateScenarioParams): Promise<Scenario> {
    if (this.runtime) {
      const systemText = [
        buildScenarioGenSystemInstruction(params),
        buildScenarioGenJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        params.promptJa.trim()
      );
      if (parsed) {
        return normalizeGeneratedScenario(parsed, params);
      }
    }
    return buildFallbackCustomScenario(params);
  }

  async generateLearningInsights(
    params: GenerateLearningInsightsParams
  ): Promise<LearningInsightsResult> {
    if (this.runtime && selectSessionsForInsights(params.sessions, 5).length > 0) {
      const systemText = [
        buildLearningInsightsSystemInstruction(params),
        buildLearningInsightsJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildLearningInsightsUserDigest(params)
      );
      if (parsed) {
        return normalizeLearningInsights(parsed, params, 'ai');
      }
    }
    return buildLocalLearningInsights(params);
  }

  async evaluateQuickReactions(
    params: EvaluateQuickReactionsParams
  ): Promise<QuickReactionSummaryResult> {
    if (this.runtime && params.attempts.length > 0) {
      const systemText = [
        buildQuickReactionEvalSystemInstruction(),
        buildQuickReactionEvalJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildQuickReactionDigest(params.attempts)
      );
      if (parsed) {
        return normalizeQuickReactionSummary(parsed, params.attempts, 'ai');
      }
    }
    return buildLocalQuickReactionSummary(params.attempts);
  }

  async explainSentence(params: ExplainSentenceParams): Promise<SentenceExplanation> {
    if (this.runtime) {
      const systemText = [
        buildExplainSentenceSystemInstruction(),
        buildExplainSentenceJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildExplainSentenceUserPrompt(params.target)
      );
      if (parsed) {
        return normalizeSentenceExplanation(parsed, params.target, 'ai');
      }
    }
    return buildLocalSentenceExplanation(params.target);
  }

  async askSentenceQuestion(
    params: AskSentenceQuestionParams
  ): Promise<SentenceQuestionAnswer> {
    if (this.runtime) {
      const systemText = [
        buildAskSentenceSystemInstruction(),
        buildAskSentenceJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildAskSentenceUserPrompt(params)
      );
      if (parsed) {
        return normalizeSentenceQuestionAnswer(parsed, params, 'ai');
      }
    }
    return buildLocalSentenceQuestionAnswer(params);
  }

  async auditPhrases(params: AuditPhrasesParams): Promise<PhraseAuditResult> {
    const modelLabel = params.modelLabel ?? 'local:on-device';
    if (params.phrases.length === 0) {
      return { source: 'ai', modelLabel, checkedIds: [], proposals: [] };
    }
    if (this.runtime) {
      const systemText = [
        buildPhraseAuditSystemInstruction(),
        buildPhraseAuditJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildPhraseAuditUserPrompt(params.phrases)
      );
      if (parsed) {
        return normalizePhraseAuditResult(parsed, { ...params, modelLabel });
      }
    }
    return buildUnavailablePhraseAudit({ ...params, modelLabel });
  }

  async auditCustomScenario(params: AuditScenarioParams): Promise<ScenarioAuditResult> {
    const modelLabel = params.modelLabel ?? 'local:on-device';
    if (this.runtime) {
      const systemText = [
        buildScenarioAuditSystemInstruction(),
        buildScenarioAuditJsonInstruction(),
      ].join('\n\n');
      const parsed = await this.tryRuntimePrompt<Record<string, unknown>>(
        systemText,
        buildScenarioAuditUserPrompt(params.scenario)
      );
      if (parsed) {
        return normalizeScenarioAuditResult(parsed, { ...params, modelLabel });
      }
    }
    return buildUnavailableScenarioAudit({ ...params, modelLabel });
  }
}

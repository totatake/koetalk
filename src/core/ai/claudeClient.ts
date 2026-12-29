import {
  sanitizeApiKey,
  type AiConversationClient,
  type EvaluatePronunciationParams,
  type EvaluateReviewParams,
  type SendTurnParams,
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
  buildScenarioGenJsonInstruction,
  buildScenarioGenSystemInstruction,
  normalizeGeneratedScenario,
  type GenerateScenarioParams,
} from '../scenarios/scenarioGenerator';
import type {
  GeminiTurnResponse,
  PronunciationEvalResponse,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';
import { transcribeViaOpenAiWhisper, type FetchLike } from './audioUtils';
import {
  buildJsonSchemaInstruction,
  extractJsonObject,
  normalizePronunciationEvalResponse,
  normalizeReviewResponse,
  normalizeTurnResponse,
} from './responseNormalizer';

export const DEFAULT_CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';

export type ClaudeClientOptions = {
  apiKey: string;
  model: string;
  sttBaseUrl?: string;
  sttApiKey?: string;
  sttModel?: string;
  fetchImpl?: FetchLike;
};

export class ClaudeClient implements AiConversationClient {
  readonly kind = 'claude' as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly sttBaseUrl: string;
  private readonly sttApiKey: string;
  private readonly sttModel: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: ClaudeClientOptions) {
    this.apiKey = sanitizeApiKey(options.apiKey);
    this.model = options.model.trim() || 'claude-sonnet-4-20250514';
    this.sttBaseUrl = (options.sttBaseUrl ?? '').trim();
    this.sttApiKey = sanitizeApiKey(options.sttApiKey ?? '');
    this.sttModel = options.sttModel?.trim() || 'whisper-1';
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  }

  async sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse> {
    const systemText = [
      buildRoleplaySystemInstruction(
        params.scenario,
        params.currentMode,
        params.pendingCoachTarget,
        params.adaptiveContext
      ),
      buildJsonSchemaInstruction('turn'),
    ].join('\n\n');

    const { text, transcript } = await this.resolveInputText(params.input, false);
    const messages = [
      ...params.history.slice(-12).map((entry) => ({
        role: (entry.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: entry.text,
      })),
      { role: 'user' as const, content: text },
    ];

    const rawText = await this.requestMessages(systemText, messages);
    const parsed = extractJsonObject<Partial<GeminiTurnResponse>>(rawText);
    return normalizeTurnResponse(parsed, params.scenario, params.input.type, transcript);
  }

  async evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse> {
    const systemText = [
      buildReviewSystemInstruction(params.phrase),
      buildJsonSchemaInstruction('review'),
    ].join('\n\n');

    const { text, transcript } = await this.resolveInputText(params.input, false);
    const rawText = await this.requestMessages(systemText, [{ role: 'user', content: text }]);
    const parsed = extractJsonObject<Partial<ReviewEvalResponse>>(rawText);
    return normalizeReviewResponse(parsed, params.phrase, params.input.type, transcript);
  }

  async evaluatePronunciation(
    params: EvaluatePronunciationParams
  ): Promise<PronunciationEvalResponse> {
    const systemText = [
      buildPronunciationSystemInstruction(params.targetEnglish, params.targetJapanese),
      buildJsonSchemaInstruction('pronunciation'),
    ].join('\n\n');

    const { text, transcript } = await this.resolveInputText(params.input, true);
    const rawText = await this.requestMessages(systemText, [{ role: 'user', content: text }]);
    const parsed = extractJsonObject<Partial<PronunciationEvalResponse>>(rawText);
    const normalized = normalizePronunciationEvalResponse(parsed, transcript);

    if (transcript && normalized.pronunciationFeedback.issues.length === 0) {
      const tokens = compareSpokenWords(params.targetEnglish, transcript);
      const issues = tokens
        .filter((t) => t.status !== 'matched')
        .slice(0, 3)
        .map((t) => ({
          word: t.targetWord,
          heardAs: t.status === 'close' ? '近い音として認識' : '（聞き取れず）',
          tipJa: 'お手本の発音をゆっくり聞いて、単語のつながりと語尾を意識してみましょう。',
        }));
      if (issues.length > 0) {
        return {
          userTranscript: transcript,
          pronunciationFeedback: {
            ...normalized.pronunciationFeedback,
            issues,
          },
        };
      }
    }

    return normalized;
  }

  async generateScenario(params: GenerateScenarioParams): Promise<Scenario> {
    const systemText = [
      buildScenarioGenSystemInstruction(params),
      buildScenarioGenJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(systemText, [
      { role: 'user', content: params.promptJa.trim() },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeGeneratedScenario(parsed, params);
  }

  async generateLearningInsights(
    params: GenerateLearningInsightsParams
  ): Promise<LearningInsightsResult> {
    if (selectSessionsForInsights(params.sessions, 5).length === 0) {
      return buildLocalLearningInsights(params);
    }
    const systemText = [
      buildLearningInsightsSystemInstruction(params),
      buildLearningInsightsJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(systemText, [
      { role: 'user', content: buildLearningInsightsUserDigest(params) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeLearningInsights(parsed, params, 'ai');
  }

  async evaluateQuickReactions(
    params: EvaluateQuickReactionsParams
  ): Promise<QuickReactionSummaryResult> {
    if (params.attempts.length === 0) {
      return buildLocalQuickReactionSummary(params.attempts);
    }
    const systemText = [
      buildQuickReactionEvalSystemInstruction(),
      buildQuickReactionEvalJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(systemText, [
      { role: 'user', content: buildQuickReactionDigest(params.attempts) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeQuickReactionSummary(parsed, params.attempts, 'ai');
  }

  async explainSentence(params: ExplainSentenceParams): Promise<SentenceExplanation> {
    const systemText = [
      buildExplainSentenceSystemInstruction(),
      buildExplainSentenceJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(systemText, [
      { role: 'user', content: buildExplainSentenceUserPrompt(params.target) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeSentenceExplanation(parsed, params.target, 'ai');
  }

  async askSentenceQuestion(
    params: AskSentenceQuestionParams
  ): Promise<SentenceQuestionAnswer> {
    const systemText = [
      buildAskSentenceSystemInstruction(),
      buildAskSentenceJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(systemText, [
      { role: 'user', content: buildAskSentenceUserPrompt(params) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeSentenceQuestionAnswer(parsed, params, 'ai');
  }

  async auditPhrases(params: AuditPhrasesParams): Promise<PhraseAuditResult> {
    const modelLabel = params.modelLabel ?? `claude:${this.model}`;
    if (params.phrases.length === 0) {
      return { source: 'ai', modelLabel, checkedIds: [], proposals: [] };
    }
    const systemText = [
      buildPhraseAuditSystemInstruction(),
      buildPhraseAuditJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(
      systemText,
      [{ role: 'user', content: buildPhraseAuditUserPrompt(params.phrases) }],
      4096
    );
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizePhraseAuditResult(parsed, { ...params, modelLabel });
  }

  async auditCustomScenario(params: AuditScenarioParams): Promise<ScenarioAuditResult> {
    const modelLabel = params.modelLabel ?? `claude:${this.model}`;
    const systemText = [
      buildScenarioAuditSystemInstruction(),
      buildScenarioAuditJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestMessages(
      systemText,
      [{ role: 'user', content: buildScenarioAuditUserPrompt(params.scenario) }],
      4096
    );
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeScenarioAuditResult(parsed, { ...params, modelLabel });
  }

  private async resolveInputText(
    input: TurnInput,
    isPronunciationDrill: boolean
  ): Promise<{ text: string; transcript: string }> {
    if (input.type === 'text') {
      const suffix = isPronunciationDrill
        ? ''
        : '\n[Input modality: typed text — set pronunciationFeedback to null.]';
      return { text: `${input.text}${suffix}`, transcript: input.text };
    }

    if (!this.sttBaseUrl) {
      throw new Error(
        'Claudeは音声ネイティブ入力に非対応のため、音声を使うには設定でOpenAI APIキーまたは自宅Whisper STTのURLを設定してください（テキスト入力はそのまま使えます）。'
      );
    }

    const transcript = await transcribeViaOpenAiWhisper({
      baseUrl: this.sttBaseUrl,
      apiKey: this.sttApiKey || undefined,
      model: this.sttModel,
      audio: { base64: input.base64, mimeType: input.mimeType },
      fetchImpl: this.fetchImpl,
    });

    return {
      text: `${transcript}\n[Input modality: transcribed spoken audio via Whisper STT. Keep exact literal transcript in userTranscript.]`,
      transcript,
    };
  }

  private async requestMessages(
    system: string,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>,
    maxTokens = 2048
  ): Promise<string> {
    if (!this.apiKey) {
      throw new Error('Claude APIキーが設定されていません。設定画面から入力してください。');
    }

    let response: Response;
    try {
      response = await this.fetchImpl(DEFAULT_CLAUDE_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: maxTokens,
          system,
          messages,
        }),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'fetch failed';
      throw new Error(`Claude APIへの接続に失敗しました（${reason}）。`);
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Claude APIキーが無効か権限がありません。Anthropic Consoleで確認してください。');
      }
      throw new Error(`Claude APIからエラーが返りました（ステータス ${response.status}）。`);
    }

    const payload = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = payload.content?.find((c) => c.type === 'text' && typeof c.text === 'string')?.text;
    if (!text) {
      throw new Error('Claudeからの応答が空でした。もう一度お試しください。');
    }
    return text;
  }
}

export async function testClaudeConnection(
  apiKey: string,
  model: string,
  fetchImpl?: FetchLike
): Promise<{ ok: boolean; message: string }> {
  const client = new ClaudeClient({ apiKey, model, fetchImpl });
  const now = Date.now();
  try {
    await client.evaluateReview({
      phrase: {
        id: 'ping',
        english: 'Hello!',
        japanese: 'こんにちは！',
        nuanceNote: 'Connection check',
        scenarioId: 'ping',
        scenarioTitleJa: '接続確認',
        source: 'manual',
        createdAt: now,
        lastReviewedAt: null,
        nextReviewAt: now,
        reviewCount: 0,
        masteryLevel: 0,
      },
      input: { type: 'text', text: 'Hello!' },
    });
    return { ok: true, message: `Claudeモデル「${model}」との接続に成功しました！` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '接続テストに失敗しました。',
    };
  }
}

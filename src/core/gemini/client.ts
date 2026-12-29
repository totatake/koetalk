import {
  extractJsonObject,
  normalizePronunciationEvalResponse,
  normalizeReviewResponse,
  normalizeTurnResponse,
} from '../ai/responseNormalizer';
import type {
  ConversationMode,
  GeminiTurnResponse,
  PhraseItem,
  PronunciationEvalResponse,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';
import {
  buildAskSentenceSystemInstruction,
  buildAskSentenceUserPrompt,
  buildExplainSentenceSystemInstruction,
  buildExplainSentenceUserPrompt,
  normalizeSentenceExplanation,
  normalizeSentenceQuestionAnswer,
  SENTENCE_EXPLANATION_SCHEMA,
  SENTENCE_QA_SCHEMA,
  type AskSentenceQuestionParams,
  type ExplainSentenceParams,
  type SentenceExplanation,
  type SentenceQuestionAnswer,
} from '../tutor/sentenceTutor';
import {
  buildPhraseAuditSystemInstruction,
  buildPhraseAuditUserPrompt,
  buildScenarioAuditSystemInstruction,
  buildScenarioAuditUserPrompt,
  normalizePhraseAuditResult,
  normalizeScenarioAuditResult,
  PHRASE_AUDIT_RESPONSE_SCHEMA,
  SCENARIO_AUDIT_RESPONSE_SCHEMA,
  type AuditPhrasesParams,
  type AuditScenarioParams,
  type PhraseAuditResult,
  type ScenarioAuditResult,
} from '../maintenance/contentPolish';
import {
  buildLocalQuickReactionSummary,
  buildQuickReactionDigest,
  buildQuickReactionEvalSystemInstruction,
  normalizeQuickReactionSummary,
  QUICK_REACTION_EVAL_SCHEMA,
  type EvaluateQuickReactionsParams,
  type QuickReactionSummaryResult,
} from '../spontaneity/quickReaction';
import {
  buildLearningInsightsSystemInstruction,
  buildLearningInsightsUserDigest,
  buildLocalLearningInsights,
  LEARNING_INSIGHTS_RESPONSE_SCHEMA,
  normalizeLearningInsights,
  selectSessionsForInsights,
  type GenerateLearningInsightsParams,
  type LearningInsightsResult,
} from '../analytics/learningInsights';
import type { AdaptiveLearnerContext } from '../conversation/adaptiveContext';
import {
  buildScenarioGenSystemInstruction,
  normalizeGeneratedScenario,
  SCENARIO_GEN_RESPONSE_SCHEMA,
  type GenerateScenarioParams,
} from '../scenarios/scenarioGenerator';
import {
  buildPronunciationSystemInstruction,
  buildReviewSystemInstruction,
  buildRoleplaySystemInstruction,
} from './prompts';
import {
  GEMINI_TURN_RESPONSE_SCHEMA,
  PRONUNCIATION_EVAL_RESPONSE_SCHEMA,
  REVIEW_EVAL_RESPONSE_SCHEMA,
} from './schema';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

export type HistoryEntry = {
  role: 'user' | 'model';
  text: string;
};

export type SendTurnParams = {
  scenario: Scenario;
  history: HistoryEntry[];
  input: TurnInput;
  currentMode: ConversationMode;
  pendingCoachTarget?: string;
  adaptiveContext?: AdaptiveLearnerContext;
};

export type EvaluateReviewParams = {
  phrase: PhraseItem;
  input: TurnInput;
};

export type EvaluatePronunciationParams = {
  targetEnglish: string;
  targetJapanese: string;
  input: TurnInput;
};

export interface AiConversationClient {
  readonly kind: 'gemini' | 'openai' | 'openai_compatible' | 'claude' | 'local' | 'demo';
  sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse>;
  evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse>;
  evaluatePronunciation(params: EvaluatePronunciationParams): Promise<PronunciationEvalResponse>;
  generateScenario?(params: GenerateScenarioParams): Promise<Scenario>;
  generateLearningInsights?(params: GenerateLearningInsightsParams): Promise<LearningInsightsResult>;
  evaluateQuickReactions?(params: EvaluateQuickReactionsParams): Promise<QuickReactionSummaryResult>;
  explainSentence?(params: ExplainSentenceParams): Promise<SentenceExplanation>;
  askSentenceQuestion?(params: AskSentenceQuestionParams): Promise<SentenceQuestionAnswer>;
  auditPhrases?(params: AuditPhrasesParams): Promise<PhraseAuditResult>;
  auditCustomScenario?(params: AuditScenarioParams): Promise<ScenarioAuditResult>;
}

const SUPPORTED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/flac',
  'audio/aac',
  'audio/x-aac',
  'audio/pcm',
]);

export function normalizeAudioMimeType(rawMimeType: string): string {
  const base = rawMimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (SUPPORTED_AUDIO_MIMES.has(base)) {
    return base;
  }
  return 'audio/webm';
}

export function sanitizeApiKey(raw: string): string {
  return raw.replace(/\s+/g, '');
}

const PRINTABLE_ASCII_KEY_REGEX = /^[\x21-\x7E]+$/;

export type GeminiApiErrorCode = 'MAX_TOKENS' | 'EMPTY' | 'PARSE';

export class GeminiApiError extends Error {
  readonly status?: number;
  readonly code?: GeminiApiErrorCode;

  constructor(message: string, status?: number, code?: GeminiApiErrorCode) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
  }
}

type GeminiResponseJson = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
      }>;
    };
    finishReason?: string;
  }>;
  error?: {
    message?: string;
    code?: number;
    status?: string;
    details?: Array<{
      reason?: string;
    }>;
  };
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type GeminiClientOptions = {
  apiKey: string;
  model: string;
  fetchImpl?: FetchLike;
  apiBaseUrls?: string[];
};

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export class GeminiClient implements AiConversationClient {
  readonly kind = 'gemini' as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly apiBaseUrls: string[];

  constructor(options: GeminiClientOptions) {
    this.apiKey = sanitizeApiKey(options.apiKey);
    this.model = options.model.trim() || 'gemini-3.5-flash-lite';
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    const configured = (options.apiBaseUrls ?? [DEFAULT_GEMINI_BASE_URL])
      .map(normalizeBaseUrl)
      .filter((u) => u.length > 0);
    this.apiBaseUrls = configured.length > 0 ? configured : [DEFAULT_GEMINI_BASE_URL];
  }

  async sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse> {
    const systemText = buildRoleplaySystemInstruction(
      params.scenario,
      params.currentMode,
      params.pendingCoachTarget,
      params.adaptiveContext
    );

    const contents = [
      ...params.history.slice(-12).map((entry) => ({
        role: entry.role,
        parts: [{ text: entry.text }],
      })),
      {
        role: 'user',
        parts: this.buildInputParts(params.input, false),
      },
    ];

    const parsed = await this.requestStructured<Partial<GeminiTurnResponse>>(
      systemText,
      contents,
      GEMINI_TURN_RESPONSE_SCHEMA
    );

    return normalizeTurnResponse(parsed, params.scenario, params.input.type);
  }

  async evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse> {
    const systemText = buildReviewSystemInstruction(params.phrase);
    const contents = [
      {
        role: 'user',
        parts: this.buildInputParts(params.input, false),
      },
    ];

    const parsed = await this.requestStructured<Partial<ReviewEvalResponse>>(
      systemText,
      contents,
      REVIEW_EVAL_RESPONSE_SCHEMA
    );

    return normalizeReviewResponse(parsed, params.phrase, params.input.type);
  }

  async evaluatePronunciation(
    params: EvaluatePronunciationParams
  ): Promise<PronunciationEvalResponse> {
    const systemText = buildPronunciationSystemInstruction(
      params.targetEnglish,
      params.targetJapanese
    );
    const contents = [
      {
        role: 'user',
        parts: this.buildInputParts(params.input, true),
      },
    ];

    const parsed = await this.requestStructured<Partial<PronunciationEvalResponse>>(
      systemText,
      contents,
      PRONUNCIATION_EVAL_RESPONSE_SCHEMA
    );

    return normalizePronunciationEvalResponse(parsed);
  }

  async generateScenario(params: GenerateScenarioParams): Promise<Scenario> {
    const systemText = buildScenarioGenSystemInstruction(params);
    const contents = [
      {
        role: 'user',
        parts: [{ text: params.promptJa.trim() }],
      },
    ];
    const parsed = await this.requestStructured<Record<string, unknown>>(
      systemText,
      contents,
      SCENARIO_GEN_RESPONSE_SCHEMA,
      { maxOutputTokens: 6144 }
    );
    return normalizeGeneratedScenario(parsed, params);
  }

  async generateLearningInsights(
    params: GenerateLearningInsightsParams
  ): Promise<LearningInsightsResult> {
    if (selectSessionsForInsights(params.sessions, 5).length === 0) {
      return buildLocalLearningInsights(params);
    }
    const systemText = buildLearningInsightsSystemInstruction(params);
    const digest = buildLearningInsightsUserDigest(params);
    const parsed = await this.requestStructured<Record<string, unknown>>(
      systemText,
      [{ role: 'user', parts: [{ text: digest }] }],
      LEARNING_INSIGHTS_RESPONSE_SCHEMA,
      { maxOutputTokens: 6144 }
    );
    return normalizeLearningInsights(parsed, params, 'ai');
  }

  async evaluateQuickReactions(
    params: EvaluateQuickReactionsParams
  ): Promise<QuickReactionSummaryResult> {
    if (params.attempts.length === 0) {
      return buildLocalQuickReactionSummary(params.attempts);
    }
    const parsed = await this.requestStructured<Record<string, unknown>>(
      buildQuickReactionEvalSystemInstruction(),
      [{ role: 'user', parts: [{ text: buildQuickReactionDigest(params.attempts) }] }],
      QUICK_REACTION_EVAL_SCHEMA,
      { maxOutputTokens: 6144 }
    );
    return normalizeQuickReactionSummary(parsed, params.attempts, 'ai');
  }

  async explainSentence(params: ExplainSentenceParams): Promise<SentenceExplanation> {
    const parsed = await this.requestStructured<Record<string, unknown>>(
      buildExplainSentenceSystemInstruction(),
      [{ role: 'user', parts: [{ text: buildExplainSentenceUserPrompt(params.target) }] }],
      SENTENCE_EXPLANATION_SCHEMA
    );
    return normalizeSentenceExplanation(parsed, params.target, 'ai');
  }

  async askSentenceQuestion(
    params: AskSentenceQuestionParams
  ): Promise<SentenceQuestionAnswer> {
    const parsed = await this.requestStructured<Record<string, unknown>>(
      buildAskSentenceSystemInstruction(),
      [{ role: 'user', parts: [{ text: buildAskSentenceUserPrompt(params) }] }],
      SENTENCE_QA_SCHEMA
    );
    return normalizeSentenceQuestionAnswer(parsed, params, 'ai');
  }

  async auditPhrases(params: AuditPhrasesParams): Promise<PhraseAuditResult> {
    const modelLabel = params.modelLabel ?? `gemini:${this.model}`;
    if (params.phrases.length === 0) {
      return { source: 'ai', modelLabel, checkedIds: [], proposals: [] };
    }
    try {
      const parsed = await this.requestStructured<Record<string, unknown>>(
        buildPhraseAuditSystemInstruction(),
        [{ role: 'user', parts: [{ text: buildPhraseAuditUserPrompt(params.phrases) }] }],
        PHRASE_AUDIT_RESPONSE_SCHEMA,
        { maxOutputTokens: 8192 }
      );
      return normalizePhraseAuditResult(parsed, { ...params, modelLabel });
    } catch (err) {
      const isRetryableSplitError =
        err instanceof GeminiApiError &&
        (err.code === 'MAX_TOKENS' || err.code === 'EMPTY' || err.code === 'PARSE');
      if (!isRetryableSplitError || params.phrases.length <= 1) {
        throw err;
      }

      const mid = Math.ceil(params.phrases.length / 2);
      const left = await this.auditPhrases({
        phrases: params.phrases.slice(0, mid),
        modelLabel,
      });
      const right = await this.auditPhrases({
        phrases: params.phrases.slice(mid),
        modelLabel,
      });

      const checkedIds = Array.from(new Set([...left.checkedIds, ...right.checkedIds]));
      const seenProposalIds = new Set<string>();
      const mergedProposals = [...left.proposals, ...right.proposals]
        .filter((proposal) => {
          if (seenProposalIds.has(proposal.phraseId)) return false;
          seenProposalIds.add(proposal.phraseId);
          return true;
        })
        .sort((a, b) => {
          if (a.priority === b.priority) return 0;
          return a.priority === 'high' ? -1 : 1;
        });

      return {
        source: 'ai',
        modelLabel,
        checkedIds,
        proposals: mergedProposals,
      };
    }
  }

  async auditCustomScenario(params: AuditScenarioParams): Promise<ScenarioAuditResult> {
    const modelLabel = params.modelLabel ?? `gemini:${this.model}`;
    const parsed = await this.requestStructured<Record<string, unknown>>(
      buildScenarioAuditSystemInstruction(),
      [{ role: 'user', parts: [{ text: buildScenarioAuditUserPrompt(params.scenario) }] }],
      SCENARIO_AUDIT_RESPONSE_SCHEMA,
      { maxOutputTokens: 8192 }
    );
    return normalizeScenarioAuditResult(parsed, { ...params, modelLabel });
  }

  private buildInputParts(
    input: TurnInput,
    isPronunciationDrill: boolean
  ): Array<Record<string, unknown>> {
    if (input.type === 'audio') {
      return [
        {
          inline_data: {
            mime_type: normalizeAudioMimeType(input.mimeType),
            data: input.base64,
          },
        },
        {
          text: 'Evaluate both spoken content and English pronunciation directly from this audio following the system instructions.',
        },
      ];
    }

    if (isPronunciationDrill) {
      return [{ text: input.text }];
    }

    return [
      {
        text: `${input.text}\n[Input modality: typed text — set pronunciationFeedback to null.]`,
      },
    ];
  }

  private async requestStructured<T>(
    systemText: string,
    contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>,
    responseSchema: Record<string, unknown>,
    options?: { maxOutputTokens?: number }
  ): Promise<T> {
    if (!this.apiKey) {
      throw new GeminiApiError('Gemini APIキーが設定されていません。設定画面から入力してください。');
    }

    if (!PRINTABLE_ASCII_KEY_REGEX.test(this.apiKey)) {
      throw new GeminiApiError(
        'APIキーに無効な文字（全角文字やスペースなど）が含まれています。キーをコピーし直してください。'
      );
    }

    const requestBody = JSON.stringify({
      system_instruction: {
        parts: [{ text: systemText }],
      },
      contents,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema,
        maxOutputTokens: options?.maxOutputTokens ?? 3072,
      },
    });

    let response: Response | null = null;
    let lastNetworkReason = '';

    for (let i = 0; i < this.apiBaseUrls.length; i += 1) {
      const baseUrl = this.apiBaseUrls[i];
      const isLast = i === this.apiBaseUrls.length - 1;
      const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;

      try {
        const res = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: requestBody,
        });

        // If a proxy path returns HTML 404/405 (e.g. pure static deployment), fall through to next URL.
        const contentType = res.headers?.get?.('content-type')?.toLowerCase() ?? '';
        const isMissingProxyRoute =
          !isLast &&
          (res.status === 404 || res.status === 405) &&
          !contentType.includes('application/json');

        if (isMissingProxyRoute) {
          continue;
        }

        response = res;
        break;
      } catch (err) {
        lastNetworkReason =
          err instanceof Error && err.message ? err.message : 'fetch failed';
        if (isLast) {
          throw new GeminiApiError(
            `ネットワークエラーが発生しました（${lastNetworkReason}）。通信環境を確認してからもう一度お試しください。`
          );
        }
      }
    }

    if (!response) {
      throw new GeminiApiError(
        `ネットワークエラーが発生しました${lastNetworkReason ? `（${lastNetworkReason}）` : ''}。通信環境を確認してからもう一度お試しください。`
      );
    }

    if (!response.ok) {
      let apiMessage = '';
      let isApiKeyInvalid = false;

      try {
        const errPayload = (await response.json()) as GeminiResponseJson;
        apiMessage = errPayload.error?.message?.trim() ?? '';
        isApiKeyInvalid =
          Boolean(errPayload.error?.details?.some((d) => d.reason === 'API_KEY_INVALID')) ||
          /api key not valid/i.test(apiMessage);
      } catch {
        // Response body was not JSON; keep fallback status message.
      }

      if (isApiKeyInvalid || response.status === 401 || response.status === 403) {
        throw new GeminiApiError(
          'APIキーが無効か権限がありません。Google AI Studioでキーを確認してください。',
          response.status
        );
      }
      if (response.status === 400) {
        throw new GeminiApiError(
          `リクエストエラー (400): ${apiMessage || '入力形式を確認してください。'}`,
          400
        );
      }
      if (response.status === 404) {
        throw new GeminiApiError(
          `指定されたモデル「${this.model}」が見つかりません。設定画面で別のモデルを選択してください。`,
          response.status
        );
      }
      if (response.status === 429) {
        throw new GeminiApiError(
          'リクエストが混み合っています。少し待ってからもう一度話してみてください。',
          response.status
        );
      }
      throw new GeminiApiError(
        `Gemini APIからエラーが返りました（ステータス ${response.status}）。`,
        response.status
      );
    }

    const payload = (await response.json()) as GeminiResponseJson;
    const candidate = payload.candidates?.[0];
    const finishReason = candidate?.finishReason;
    const parts = candidate?.content?.parts ?? [];
    const combinedText = parts
      .filter((part) => typeof part.text === 'string' && !part.thought)
      .map((part) => part.text ?? '')
      .join('')
      .trim();

    if (!combinedText) {
      if (finishReason === 'MAX_TOKENS') {
        throw new GeminiApiError(
          'AIの思考・応答がトークン上限に達したため結果を受け取れませんでした。もう一度お試しください。',
          undefined,
          'MAX_TOKENS'
        );
      }
      const reasonSuffix =
        finishReason && finishReason !== 'STOP' ? `（理由: ${finishReason}）` : '';
      throw new GeminiApiError(
        `AIからの応答が空でした${reasonSuffix}。もう一度お試しください。`,
        undefined,
        'EMPTY'
      );
    }

    try {
      return JSON.parse(combinedText) as T;
    } catch {
      try {
        return extractJsonObject<T>(combinedText);
      } catch {
        if (finishReason === 'MAX_TOKENS') {
          throw new GeminiApiError(
            'AIの思考・応答がトークン上限に達したため結果を受け取れませんでした。もう一度お試しください。',
            undefined,
            'MAX_TOKENS'
          );
        }
        throw new GeminiApiError(
          'AIの応答形式の読み取りに失敗しました。もう一度お試しください。',
          undefined,
          'PARSE'
        );
      }
    }
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model: string,
  fetchImpl?: FetchLike,
  apiBaseUrls?: string[]
): Promise<{ ok: boolean; message: string }> {
  const client = new GeminiClient({ apiKey, model, fetchImpl, apiBaseUrls });
  const now = Date.now();
  try {
    await client.evaluateReview({
      phrase: {
        id: 'ping',
        english: 'Hello, nice to meet you.',
        japanese: 'こんにちは、はじめまして。',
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
      input: { type: 'text', text: 'Hello, nice to meet you.' },
    });
    return { ok: true, message: `モデル「${model}」との接続に成功しました！` };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : '接続テストに失敗しました。',
    };
  }
}

import type {
  ConversationMode,
  GeminiTurnResponse,
  PhraseItem,
  PronunciationEvalResponse,
  PronunciationFeedback,
  PronunciationIssue,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';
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
  readonly kind: 'gemini' | 'demo';
  sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse>;
  evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse>;
  evaluatePronunciation(params: EvaluatePronunciationParams): Promise<PronunciationEvalResponse>;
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

function normalizePronunciationFeedback(raw: unknown): PronunciationFeedback | null {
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

export class GeminiApiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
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
      params.pendingCoachTarget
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

    return this.normalizeTurnResponse(parsed, params.scenario, params.input.type);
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

    return {
      passed: Boolean(parsed.passed),
      userTranscript: typeof parsed.userTranscript === 'string' ? parsed.userTranscript : '',
      feedbackJa:
        typeof parsed.feedbackJa === 'string' && parsed.feedbackJa.trim()
          ? parsed.feedbackJa
          : parsed.passed
            ? 'しっかり意図が伝わっています！'
            : 'おしいです！もう一度ゆっくり声に出してみましょう。',
      naturalExample:
        typeof parsed.naturalExample === 'string' && parsed.naturalExample.trim()
          ? parsed.naturalExample
          : params.phrase.english,
      pronunciationFeedback:
        params.input.type === 'audio'
          ? normalizePronunciationFeedback(parsed.pronunciationFeedback)
          : null,
    };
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

    const normalized = normalizePronunciationFeedback(parsed.pronunciationFeedback) ?? {
      score: 75,
      clarityLabel: 'good' as const,
      summaryJa: 'しっかり声に出せました！お手本と聞き比べてリズムを真似してみましょう。',
      issues: [],
    };

    return {
      userTranscript: typeof parsed.userTranscript === 'string' ? parsed.userTranscript : '',
      pronunciationFeedback: normalized,
    };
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
    responseSchema: Record<string, unknown>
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
        maxOutputTokens: 3072,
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
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const textPart = parts.find((part) => typeof part.text === 'string' && !part.thought);

    if (!textPart?.text) {
      throw new GeminiApiError('AIからの応答が空でした。もう一度お試しください。');
    }

    try {
      return JSON.parse(textPart.text) as T;
    } catch {
      throw new GeminiApiError('AIの応答形式の読み取りに失敗しました。もう一度お試しください。');
    }
  }

  private normalizeTurnResponse(
    raw: Partial<GeminiTurnResponse>,
    scenario: Scenario,
    inputType: TurnInput['type']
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
      userTranscript: typeof raw.userTranscript === 'string' ? raw.userTranscript : '',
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
    };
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

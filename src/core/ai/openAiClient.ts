import {
  normalizeAudioMimeType,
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
  CustomAudioMode,
  GeminiTurnResponse,
  PronunciationEvalResponse,
  PronunciationFeedback,
  ReviewEvalResponse,
  Scenario,
  TurnInput,
} from '../types';
import { normalizeBaseUrl, transcribeViaOpenAiWhisper, type FetchLike } from './audioUtils';
import {
  buildJsonSchemaInstruction,
  extractJsonObject,
  normalizePronunciationEvalResponse,
  normalizeReviewResponse,
  normalizeTurnResponse,
} from './responseNormalizer';

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

export type OpenAiCompatibleOptions = {
  kind: 'openai' | 'openai_compatible';
  baseUrl: string;
  apiKey?: string;
  model: string;
  audioMode?: CustomAudioMode;
  sttBaseUrl?: string;
  sttModel?: string;
  fetchImpl?: FetchLike;
};

type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'input_audio'; input_audio: { data: string; format: 'wav' | 'mp3' } };

type ChatMessagePayload = {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
};

function isNativeAudioFormat(mimeType: string): 'wav' | 'mp3' | null {
  const normalized = normalizeAudioMimeType(mimeType);
  if (normalized === 'audio/wav') return 'wav';
  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') return 'mp3';
  return null;
}

function buildFallbackPronunciationFromTranscript(
  targetEnglish: string,
  transcript: string
): PronunciationFeedback {
  const tokens = compareSpokenWords(targetEnglish, transcript);
  const matched = tokens.filter((t) => t.status === 'matched').length;
  const close = tokens.filter((t) => t.status === 'close').length;
  const ratio = tokens.length > 0 ? (matched + close * 0.6) / tokens.length : 0;
  const score = Math.round(ratio * 100);
  const clarityLabel: PronunciationFeedback['clarityLabel'] =
    score >= 85 ? 'excellent' : score >= 65 ? 'good' : 'needs_work';

  const missingOrClose = tokens
    .filter((t) => t.status !== 'matched')
    .slice(0, 3)
    .map((t) => ({
      word: t.targetWord,
      heardAs: t.status === 'close' ? '近い音として認識' : '（聞き取れず）',
      tipJa:
        t.status === 'close'
          ? '音は近いです！お手本をゆっくり再生して母音・語尾を確認してみましょう。'
          : 'お手本をタップして発音を聞き、1単語ずつ声に出してみましょう。',
    }));

  return {
    score,
    clarityLabel,
    summaryJa:
      score >= 85
        ? '認識された単語がお手本とほぼ一致しています！'
        : score >= 65
          ? '意味はしっかり伝わっています。色の付いた単語をお手本と比べてみましょう。'
          : '文字起こし結果とお手本を比べて、抜けやすい単語を意識して練習しましょう。',
    issues: missingOrClose,
  };
}

function formatNetworkError(baseUrl: string, err: unknown): string {
  const reason = err instanceof Error && err.message ? err.message : 'fetch failed';
  const hints: string[] = [];
  if (/^http:\/\//i.test(baseUrl)) {
    hints.push('HTTPSサイトからhttp://へ接続するとMixed Contentでブロックされます（tailscale serveでhttps://化してください）');
  }
  if (/ts\.net/i.test(baseUrl) || /localhost|127\.0\.0\.1|100\./i.test(baseUrl)) {
    hints.push(
      'Tailscale接続・CORS許可（Access-Control-Allow-Origin）・Private Network Access（Access-Control-Allow-Private-Network: true）を確認してください'
    );
  }
  const suffix = hints.length > 0 ? ` ${hints.join(' / ')}。` : '';
  return `AIサーバー（${baseUrl}）への接続に失敗しました（${reason}）。${suffix}`;
}

export class OpenAiCompatibleClient implements AiConversationClient {
  readonly kind: 'openai' | 'openai_compatible';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly audioMode: CustomAudioMode;
  private readonly sttBaseUrl: string;
  private readonly sttModel: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: OpenAiCompatibleOptions) {
    this.kind = options.kind;
    this.baseUrl = normalizeBaseUrl(options.baseUrl || DEFAULT_OPENAI_BASE_URL);
    this.apiKey = sanitizeApiKey(options.apiKey ?? '');
    this.model = options.model.trim() || (options.kind === 'openai' ? 'gpt-4o-mini' : 'default');
    this.audioMode = options.audioMode ?? 'transcribe_then_chat';
    this.sttBaseUrl = normalizeBaseUrl(options.sttBaseUrl || this.baseUrl);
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

    const { content, transcript } = await this.buildUserContent(params.input, false);
    const messages: ChatMessagePayload[] = [
      { role: 'system', content: systemText },
      ...params.history.slice(-12).map((entry) => ({
        role: (entry.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: entry.text,
      })),
      { role: 'user', content },
    ];

    const rawText = await this.requestChatCompletion(messages);
    const parsed = extractJsonObject<Partial<GeminiTurnResponse>>(rawText);
    return normalizeTurnResponse(parsed, params.scenario, params.input.type, transcript);
  }

  async evaluateReview(params: EvaluateReviewParams): Promise<ReviewEvalResponse> {
    const systemText = [
      buildReviewSystemInstruction(params.phrase),
      buildJsonSchemaInstruction('review'),
    ].join('\n\n');

    const { content, transcript } = await this.buildUserContent(params.input, false);
    const messages: ChatMessagePayload[] = [
      { role: 'system', content: systemText },
      { role: 'user', content },
    ];

    const rawText = await this.requestChatCompletion(messages);
    const parsed = extractJsonObject<Partial<ReviewEvalResponse>>(rawText);
    const normalized = normalizeReviewResponse(parsed, params.phrase, params.input.type, transcript);

    if (params.input.type === 'audio' && !normalized.pronunciationFeedback && normalized.userTranscript) {
      normalized.pronunciationFeedback = buildFallbackPronunciationFromTranscript(
        params.phrase.english,
        normalized.userTranscript
      );
    }

    return normalized;
  }

  async evaluatePronunciation(
    params: EvaluatePronunciationParams
  ): Promise<PronunciationEvalResponse> {
    const systemText = [
      buildPronunciationSystemInstruction(params.targetEnglish, params.targetJapanese),
      buildJsonSchemaInstruction('pronunciation'),
    ].join('\n\n');

    const { content, transcript, usedNativeAudio } = await this.buildUserContent(params.input, true);
    const messages: ChatMessagePayload[] = [
      { role: 'system', content: systemText },
      { role: 'user', content },
    ];

    const rawText = await this.requestChatCompletion(messages);
    const parsed = extractJsonObject<Partial<PronunciationEvalResponse>>(rawText);
    const normalized = normalizePronunciationEvalResponse(parsed, transcript);

    if (!usedNativeAudio && transcript) {
      return {
        userTranscript: transcript,
        pronunciationFeedback:
          normalized.pronunciationFeedback.issues.length > 0
            ? normalized.pronunciationFeedback
            : buildFallbackPronunciationFromTranscript(params.targetEnglish, transcript),
      };
    }

    return normalized;
  }

  async generateScenario(params: GenerateScenarioParams): Promise<Scenario> {
    const systemText = [
      buildScenarioGenSystemInstruction(params),
      buildScenarioGenJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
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
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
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
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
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
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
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
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
      { role: 'user', content: buildAskSentenceUserPrompt(params) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeSentenceQuestionAnswer(parsed, params, 'ai');
  }

  async auditPhrases(params: AuditPhrasesParams): Promise<PhraseAuditResult> {
    const modelLabel = params.modelLabel ?? `${this.kind}:${this.model}`;
    if (params.phrases.length === 0) {
      return { source: 'ai', modelLabel, checkedIds: [], proposals: [] };
    }
    const systemText = [
      buildPhraseAuditSystemInstruction(),
      buildPhraseAuditJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
      { role: 'user', content: buildPhraseAuditUserPrompt(params.phrases) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizePhraseAuditResult(parsed, { ...params, modelLabel });
  }

  async auditCustomScenario(params: AuditScenarioParams): Promise<ScenarioAuditResult> {
    const modelLabel = params.modelLabel ?? `${this.kind}:${this.model}`;
    const systemText = [
      buildScenarioAuditSystemInstruction(),
      buildScenarioAuditJsonInstruction(),
    ].join('\n\n');
    const rawText = await this.requestChatCompletion([
      { role: 'system', content: systemText },
      { role: 'user', content: buildScenarioAuditUserPrompt(params.scenario) },
    ]);
    const parsed = extractJsonObject<Record<string, unknown>>(rawText);
    return normalizeScenarioAuditResult(parsed, { ...params, modelLabel });
  }

  private async buildUserContent(
    input: TurnInput,
    isPronunciationDrill: boolean
  ): Promise<{ content: string | ChatContentPart[]; transcript: string; usedNativeAudio: boolean }> {
    if (input.type === 'text') {
      const suffix = isPronunciationDrill
        ? ''
        : '\n[Input modality: typed text — set pronunciationFeedback to null.]';
      return {
        content: `${input.text}${suffix}`,
        transcript: input.text,
        usedNativeAudio: false,
      };
    }

    const nativeFormat =
      this.audioMode === 'native_audio' ? isNativeAudioFormat(input.mimeType) : null;
    if (nativeFormat) {
      return {
        content: [
          {
            type: 'input_audio',
            input_audio: { data: input.base64, format: nativeFormat },
          },
          {
            type: 'text',
            text: 'Evaluate both spoken content and English pronunciation directly from this audio.',
          },
        ],
        transcript: '',
        usedNativeAudio: true,
      };
    }

    const transcript = await transcribeViaOpenAiWhisper({
      baseUrl: this.sttBaseUrl,
      apiKey: this.apiKey || undefined,
      model: this.sttModel,
      audio: { base64: input.base64, mimeType: input.mimeType },
      fetchImpl: this.fetchImpl,
    });

    if (!transcript) {
      return {
        content: '[Audio input was silent or empty — ask the learner gently to try again.]',
        transcript: '',
        usedNativeAudio: false,
      };
    }

    return {
      content: `${transcript}\n[Input modality: transcribed spoken audio via Whisper STT. Use this exact literal transcript in userTranscript.]`,
      transcript,
      usedNativeAudio: false,
    };
  }

  private async requestChatCompletion(messages: ChatMessagePayload[]): Promise<string> {
    if (!this.baseUrl) {
      throw new Error('Base URLが設定されていません。設定画面から入力してください。');
    }
    if (this.kind === 'openai' && !this.apiKey) {
      throw new Error('OpenAI APIキーが設定されていません。設定画面から入力してください。');
    }

    const endpoint = this.baseUrl.endsWith('/chat/completions')
      ? this.baseUrl
      : `${this.baseUrl}/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const sendRequest = async (withJsonFormat: boolean): Promise<Response> => {
      const body: Record<string, unknown> = {
        model: this.model,
        messages,
      };
      if (withJsonFormat) {
        body.response_format = { type: 'json_object' };
      }

      try {
        return await this.fetchImpl(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
      } catch (err) {
        throw new Error(formatNetworkError(this.baseUrl, err));
      }
    };

    let response = await sendRequest(true);
    if (response.status === 400 && this.kind === 'openai_compatible') {
      // Retry once without response_format for servers that do not support it.
      response = await sendRequest(false);
    }

    if (!response.ok) {
      let detail = '';
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        detail = errJson.error?.message?.trim() ?? '';
      } catch {
        // Ignore non-JSON body
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error('APIキーまたは認証トークンが無効です。設定を確認してください。');
      }
      if (response.status === 404) {
        throw new Error(`エンドポイントまたはモデル「${this.model}」が見つかりません。URLとモデル名を確認してください。`);
      }
      throw new Error(
        `AIサーバーからエラーが返りました（ステータス ${response.status}）${detail ? `: ${detail}` : ''}`
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = payload.choices?.[0]?.message?.content;
    if (!text || typeof text !== 'string') {
      throw new Error('AIからの応答が空でした。もう一度お試しください。');
    }
    return text;
  }
}

export async function testOpenAiCompatibleConnection(
  options: OpenAiCompatibleOptions
): Promise<{ ok: boolean; message: string }> {
  const baseUrl = normalizeBaseUrl(options.baseUrl || DEFAULT_OPENAI_BASE_URL);
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const apiKey = sanitizeApiKey(options.apiKey ?? '');

  if (!baseUrl) {
    return { ok: false, message: '先にBase URLを入力してください。' };
  }
  if (options.kind === 'openai' && !apiKey) {
    return { ok: false, message: '先にOpenAI APIキーを入力してください。' };
  }

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const modelsRes = await fetchImpl(`${baseUrl}/models`, { method: 'GET', headers });
    if (modelsRes.ok) {
      return { ok: true, message: `「${baseUrl}」との接続に成功しました！` };
    }
    if (modelsRes.status === 401 || modelsRes.status === 403) {
      return { ok: false, message: 'APIキーまたは認証トークンが無効です。' };
    }
  } catch (err) {
    return { ok: false, message: formatNetworkError(baseUrl, err) };
  }

  // Fallback to a lightweight structured completion call
  const client = new OpenAiCompatibleClient(options);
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
    return { ok: true, message: `モデル「${options.model}」との接続に成功しました！` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '接続テストに失敗しました。',
    };
  }
}

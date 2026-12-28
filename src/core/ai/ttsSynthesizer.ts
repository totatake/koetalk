import type { PlayableAudio } from '../../ports/AudioPlayer';
import { DEFAULT_GEMINI_BASE_URL, sanitizeApiKey } from '../gemini/client';
import type { AppSettings } from '../types';
import {
  base64ToUint8Array,
  normalizeBaseUrl,
  uint8ArrayToBase64,
  type FetchLike,
} from './audioUtils';
import { DEFAULT_OPENAI_BASE_URL } from './openAiClient';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const GEMINI_TTS_FALLBACK_MODELS = [
  GEMINI_TTS_MODEL,
  'gemini-2.5-flash-preview-tts',
] as const;
export const DEFAULT_TTS_TIMEOUT_MS = 8000;
export const GEMINI_TTS_VOICES = ['Kore', 'Puck', 'Zephyr', 'Aoede'] as const;
export const OPENAI_TTS_VOICES = ['nova', 'alloy', 'shimmer', 'echo', 'fable', 'onyx'] as const;

const MAX_CACHE_ENTRIES = 30;

export type ResolvedAiTtsConfig =
  | {
      kind: 'gemini';
      apiKey: string;
      baseUrls: string[];
      voice: string;
    }
  | {
      kind: 'openai' | 'openai_compatible';
      baseUrl: string;
      apiKey: string;
      model: string;
      voice: string;
    };

function pickVoiceForKind(kind: 'gemini' | 'openai' | 'openai_compatible', rawVoice: string): string {
  const voice = rawVoice.trim();
  if (!voice || voice === 'auto') {
    return kind === 'gemini' ? 'Kore' : 'nova';
  }
  if (kind === 'gemini') {
    return (GEMINI_TTS_VOICES as readonly string[]).includes(voice) ? voice : 'Kore';
  }
  return voice;
}

export function resolveAiTtsConfig(
  settings: AppSettings,
  options?: { geminiBaseUrls?: string[] }
): ResolvedAiTtsConfig | null {
  if (settings.ttsEngine !== 'ai') return null;

  const customTtsUrl = normalizeBaseUrl(settings.customTtsBaseUrl);
  if (customTtsUrl) {
    return {
      kind: 'openai_compatible',
      baseUrl: customTtsUrl,
      apiKey: sanitizeApiKey(settings.customApiKey || settings.openaiApiKey),
      model: settings.customTtsModel.trim() || 'tts-1',
      voice: pickVoiceForKind('openai_compatible', settings.aiTtsVoice),
    };
  }

  const geminiKey = sanitizeApiKey(settings.geminiApiKey);
  if (settings.aiProvider === 'gemini' && geminiKey) {
    const baseUrls = (options?.geminiBaseUrls ?? [DEFAULT_GEMINI_BASE_URL])
      .map(normalizeBaseUrl)
      .filter((u) => u.length > 0);
    return {
      kind: 'gemini',
      apiKey: geminiKey,
      baseUrls: baseUrls.length > 0 ? baseUrls : [DEFAULT_GEMINI_BASE_URL],
      voice: pickVoiceForKind('gemini', settings.aiTtsVoice),
    };
  }

  const openAiKey = sanitizeApiKey(settings.openaiApiKey);
  if (settings.aiProvider === 'openai' && openAiKey) {
    return {
      kind: 'openai',
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      apiKey: openAiKey,
      model: 'tts-1',
      voice: pickVoiceForKind('openai', settings.aiTtsVoice),
    };
  }

  const customBaseUrl = normalizeBaseUrl(settings.customBaseUrl);
  if (settings.aiProvider === 'openai_compatible' && customBaseUrl) {
    return {
      kind: 'openai_compatible',
      baseUrl: customBaseUrl,
      apiKey: sanitizeApiKey(settings.customApiKey),
      model: settings.customTtsModel.trim() || 'tts-1',
      voice: pickVoiceForKind('openai_compatible', settings.aiTtsVoice),
    };
  }

  if (openAiKey) {
    return {
      kind: 'openai',
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      apiKey: openAiKey,
      model: 'tts-1',
      voice: pickVoiceForKind('openai', settings.aiTtsVoice),
    };
  }

  return null;
}

export function getActiveTtsLabel(settings: AppSettings): string {
  const cfg = resolveAiTtsConfig(settings);
  if (!cfg) return '未設定（標準音声で再生）';
  if (cfg.kind === 'gemini') return `Gemini 高音質TTS（${cfg.voice}）`;
  if (cfg.kind === 'openai') return `OpenAI 高音質TTS（${cfg.voice}）`;
  return /ts\.net/i.test(cfg.baseUrl)
    ? `自宅AI TTS（${cfg.voice}）`
    : `互換TTS（${cfg.voice}）`;
}

function parseSampleRateFromMime(mimeType: string): number {
  const match = mimeType.match(/rate=(\d+)/i);
  const parsed = match ? Number(match[1]) : 24000;
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000 ? parsed : 24000;
}

export function wrapPcm16AsWavBase64(
  pcmBase64: string,
  sampleRate = 24000,
  channels = 1
): string {
  const pcmBytes = base64ToUint8Array(pcmBase64);
  const headerSize = 44;
  const totalSize = headerSize + pcmBytes.length;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  const bitsPerSample = 16;
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.length, true);

  bytes.set(pcmBytes, headerSize);
  return uint8ArrayToBase64(bytes);
}

type GeminiTtsResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }>;
    };
  }>;
};

export class AiTtsSynthesizer {
  private readonly cache = new Map<string, PlayableAudio>();
  private readonly inFlight = new Map<string, Promise<PlayableAudio | null>>();
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private config: ResolvedAiTtsConfig | null;

  constructor(
    config: ResolvedAiTtsConfig | null,
    fetchImpl?: FetchLike,
    timeoutMs = DEFAULT_TTS_TIMEOUT_MS
  ) {
    this.config = config;
    this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = timeoutMs;
  }

  updateConfig(config: ResolvedAiTtsConfig | null): void {
    this.config = config;
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    if (typeof AbortController === 'undefined' || this.timeoutMs <= 0) {
      return this.fetchImpl(url, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async synthesize(text: string, lang: 'en-US' | 'ja-JP', _rate = 1.0): Promise<PlayableAudio | null> {
    void _rate;
    const cleaned = text.trim();
    const cfg = this.config;
    if (!cleaned || lang !== 'en-US' || !cfg) {
      return null;
    }

    const configKey =
      cfg.kind === 'gemini'
        ? `gemini:${cfg.baseUrls[0]}`
        : `${cfg.kind}:${cfg.baseUrl}:${cfg.model}`;
    const cacheKey = `${configKey}|${cfg.voice}|${cleaned}`;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      // Refresh LRU insertion order.
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cached);
      return cached;
    }

    const existingPromise = this.inFlight.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = (async (): Promise<PlayableAudio | null> => {
      try {
        const audio =
          cfg.kind === 'gemini'
            ? await this.synthesizeGemini(cfg, cleaned)
            : await this.synthesizeOpenAiCompatible(cfg, cleaned);

        if (!audio) return null;

        this.cache.set(cacheKey, audio);
        if (this.cache.size > MAX_CACHE_ENTRIES) {
          const oldestKey = this.cache.keys().next().value;
          if (oldestKey !== undefined) {
            this.cache.delete(oldestKey);
          }
        }
        return audio;
      } catch {
        // Fall back silently to built-in speech playback when TTS fails.
        return null;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, promise);
    return promise;
  }

  private async synthesizeGemini(
    cfg: Extract<ResolvedAiTtsConfig, { kind: 'gemini' }>,
    text: string
  ): Promise<PlayableAudio | null> {
    const body = JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: cfg.voice,
            },
          },
        },
      },
    });

    let res: Response | null = null;
    for (let m = 0; m < GEMINI_TTS_FALLBACK_MODELS.length; m += 1) {
      const model = GEMINI_TTS_FALLBACK_MODELS[m];
      const isLastModel = m === GEMINI_TTS_FALLBACK_MODELS.length - 1;
      res = null;

      for (let i = 0; i < cfg.baseUrls.length; i += 1) {
        const baseUrl = cfg.baseUrls[i];
        const isLastBase = i === cfg.baseUrls.length - 1;
        const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
        try {
          const attempt = await this.fetchWithTimeout(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': cfg.apiKey,
            },
            body,
          });
          const contentType = attempt.headers?.get?.('content-type')?.toLowerCase() ?? '';
          const isMissingProxy =
            !isLastBase &&
            (attempt.status === 404 || attempt.status === 405) &&
            !contentType.includes('application/json');
          if (isMissingProxy) continue;
          res = attempt;
          break;
        } catch {
          if (isLastBase) return null;
        }
      }

      if (res && res.status === 404 && !isLastModel) {
        continue;
      }
      break;
    }

    if (!res || !res.ok) return null;
    const json = (await res.json()) as GeminiTtsResponse;
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const data = part.inlineData?.data ?? part.inline_data?.data;
      const mime = part.inlineData?.mimeType ?? part.inline_data?.mime_type ?? '';
      if (!data) continue;
      if (/l16|pcm/i.test(mime)) {
        const sampleRate = parseSampleRateFromMime(mime);
        return {
          base64: wrapPcm16AsWavBase64(data, sampleRate, 1),
          mimeType: 'audio/wav',
        };
      }
      return {
        base64: data,
        mimeType: mime.split(';')[0]?.trim() || 'audio/wav',
      };
    }

    return null;
  }

  private async synthesizeOpenAiCompatible(
    cfg: Extract<ResolvedAiTtsConfig, { kind: 'openai' | 'openai_compatible' }>,
    text: string
  ): Promise<PlayableAudio | null> {
    const endpoint = cfg.baseUrl.endsWith('/audio/speech')
      ? cfg.baseUrl
      : `${cfg.baseUrl}/audio/speech`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }

    const res = await this.fetchWithTimeout(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model,
        input: text,
        voice: cfg.voice,
        response_format: 'mp3',
      }),
    });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) return null;
    const contentType = res.headers?.get?.('content-type')?.split(';')[0]?.trim();
    return {
      base64: uint8ArrayToBase64(new Uint8Array(buffer)),
      mimeType: contentType && contentType.startsWith('audio/') ? contentType : 'audio/mpeg',
    };
  }
}

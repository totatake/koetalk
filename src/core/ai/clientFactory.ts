import type { LocalAiRuntime } from '../../ports/LocalAi';
import { GeminiClient, type AiConversationClient } from '../gemini/client';
import { DemoConversationClient } from '../gemini/demoClient';
import type { AppSettings } from '../types';
import { ClaudeClient } from './claudeClient';
import { LocalAiClient } from './localAiClient';
import { DEFAULT_OPENAI_BASE_URL, OpenAiCompatibleClient } from './openAiClient';

export function isProviderConfigured(settings: AppSettings): boolean {
  switch (settings.aiProvider) {
    case 'gemini':
      return settings.geminiApiKey.trim().length > 0;
    case 'openai':
      return settings.openaiApiKey.trim().length > 0;
    case 'openai_compatible':
      return settings.customBaseUrl.trim().length > 0 && settings.customModel.trim().length > 0;
    case 'claude':
      return settings.claudeApiKey.trim().length > 0;
    case 'local':
      return true;
  }
}

export function getProviderBadgeLabel(settings: AppSettings): string {
  if (!isProviderConfigured(settings)) return 'デモモード';
  switch (settings.aiProvider) {
    case 'gemini':
      return 'Gemini接続中';
    case 'openai':
      return 'OpenAI接続中';
    case 'openai_compatible':
      return /ts\.net/i.test(settings.customBaseUrl) ? '自宅AI接続中' : '互換API接続中';
    case 'claude':
      return 'Claude接続中';
    case 'local':
      return '端末内蔵AI';
  }
}

export function getActiveModelId(settings: AppSettings): string {
  if (!isProviderConfigured(settings)) return 'demo';
  switch (settings.aiProvider) {
    case 'gemini':
      return `gemini:${settings.geminiModel.trim() || 'gemini-3.5-flash-lite'}`;
    case 'openai':
      return `openai:${settings.openaiModel.trim() || 'gpt-4o-mini'}`;
    case 'openai_compatible':
      return `custom:${settings.customModel.trim()}`;
    case 'claude':
      return `claude:${settings.claudeModel.trim() || 'claude-sonnet-4-20250514'}`;
    case 'local':
      return 'local:on-device';
  }
}

export function getActiveModelDisplayLabel(settings: AppSettings): string {
  if (!isProviderConfigured(settings)) return 'デモモード';
  switch (settings.aiProvider) {
    case 'gemini':
      return `Gemini (${settings.geminiModel.trim() || 'gemini-3.5-flash-lite'})`;
    case 'openai':
      return `OpenAI (${settings.openaiModel.trim() || 'gpt-4o-mini'})`;
    case 'openai_compatible': {
      const label = /ts\.net/i.test(settings.customBaseUrl) ? '自宅AI' : '互換API';
      return `${label} (${settings.customModel.trim()})`;
    }
    case 'claude':
      return `Claude (${settings.claudeModel.trim() || 'claude-sonnet-4-20250514'})`;
    case 'local':
      return '端末内蔵AI';
  }
}

export function createAiClient(
  settings: AppSettings,
  options?: { geminiBaseUrls?: string[]; localAiRuntime?: LocalAiRuntime }
): AiConversationClient {
  if (!isProviderConfigured(settings)) {
    return new DemoConversationClient();
  }

  switch (settings.aiProvider) {
    case 'gemini':
      return new GeminiClient({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        apiBaseUrls: options?.geminiBaseUrls,
      });

    case 'openai':
      return new OpenAiCompatibleClient({
        kind: 'openai',
        baseUrl: DEFAULT_OPENAI_BASE_URL,
        apiKey: settings.openaiApiKey,
        model: settings.openaiModel,
        audioMode: 'transcribe_then_chat',
        sttBaseUrl: DEFAULT_OPENAI_BASE_URL,
        sttModel: 'whisper-1',
      });

    case 'openai_compatible':
      return new OpenAiCompatibleClient({
        kind: 'openai_compatible',
        baseUrl: settings.customBaseUrl,
        apiKey: settings.customApiKey,
        model: settings.customModel,
        audioMode: settings.customAudioMode,
        sttBaseUrl: settings.customSttBaseUrl || settings.customBaseUrl,
        sttModel: settings.customSttModel || 'whisper-1',
      });

    case 'claude': {
      const hasCustomStt = settings.customSttBaseUrl.trim().length > 0;
      const hasOpenAiKey = settings.openaiApiKey.trim().length > 0;
      return new ClaudeClient({
        apiKey: settings.claudeApiKey,
        model: settings.claudeModel,
        sttBaseUrl: hasCustomStt
          ? settings.customSttBaseUrl
          : hasOpenAiKey
            ? DEFAULT_OPENAI_BASE_URL
            : '',
        sttApiKey: hasCustomStt ? settings.customApiKey : settings.openaiApiKey,
        sttModel: hasCustomStt ? settings.customSttModel : 'whisper-1',
      });
    }

    case 'local':
      return new LocalAiClient({ runtime: options?.localAiRuntime });
  }
}

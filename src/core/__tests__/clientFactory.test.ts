import { describe, expect, it, vi } from 'vitest';
import {
  createAiClient,
  getProviderBadgeLabel,
  isProviderConfigured,
} from '../ai/clientFactory';
import { SCENARIOS } from '../scenarios/scenarios';
import { DEFAULT_SETTINGS } from '../types';

const cafe = SCENARIOS[0];

describe('clientFactory', () => {
  it('handles unconfigured and configured Gemini provider', () => {
    expect(isProviderConfigured(DEFAULT_SETTINGS)).toBe(false);
    expect(getProviderBadgeLabel(DEFAULT_SETTINGS)).toBe('デモモード');
    expect(createAiClient(DEFAULT_SETTINGS).kind).toBe('demo');

    const gemini = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'gemini' as const,
      geminiApiKey: 'AIzaTEST',
    };
    expect(isProviderConfigured(gemini)).toBe(true);
    expect(getProviderBadgeLabel(gemini)).toBe('Gemini接続中');
    expect(createAiClient(gemini).kind).toBe('gemini');
  });

  it('handles OpenAI and OpenAI-compatible (Tailscale vs generic) providers', () => {
    const openai = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai' as const,
      openaiApiKey: 'sk-test',
    };
    expect(isProviderConfigured(openai)).toBe(true);
    expect(getProviderBadgeLabel(openai)).toBe('OpenAI接続中');
    expect(createAiClient(openai).kind).toBe('openai');

    const missingModel = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai_compatible' as const,
      customBaseUrl: 'https://api.example.com/v1',
      customModel: '   ',
    };
    expect(isProviderConfigured(missingModel)).toBe(false);
    expect(createAiClient(missingModel).kind).toBe('demo');

    const missingUrl = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai_compatible' as const,
      customBaseUrl: '',
      customModel: 'qwen2.5:7b',
    };
    expect(isProviderConfigured(missingUrl)).toBe(false);
    expect(createAiClient(missingUrl).kind).toBe('demo');

    const tailscale = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai_compatible' as const,
      customBaseUrl: 'https://home-pc.tail1234.ts.net/v1',
      customModel: 'qwen2.5:7b',
    };
    expect(isProviderConfigured(tailscale)).toBe(true);
    expect(getProviderBadgeLabel(tailscale)).toBe('自宅AI接続中');
    expect(createAiClient(tailscale).kind).toBe('openai_compatible');

    const generic = {
      ...tailscale,
      customBaseUrl: 'https://api.groq.com/openai/v1',
    };
    expect(getProviderBadgeLabel(generic)).toBe('互換API接続中');
    expect(createAiClient(generic).kind).toBe('openai_compatible');
  });

  it('handles Claude configuration and STT fallback resolution', async () => {
    const claudeNoStt = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'claude' as const,
      claudeApiKey: 'sk-ant-test',
    };
    expect(isProviderConfigured(claudeNoStt)).toBe(true);
    expect(getProviderBadgeLabel(claudeNoStt)).toBe('Claude接続中');
    const clientNoStt = createAiClient(claudeNoStt);
    expect(clientNoStt.kind).toBe('claude');

    await expect(
      clientNoStt.sendTurn({
        scenario: cafe,
        history: [],
        input: { type: 'audio', base64: 'QUFB', mimeType: 'audio/webm', durationMs: 1000 },
        currentMode: 'roleplay',
      })
    ).rejects.toThrow(/Whisper STT/);

    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/audio/transcriptions')) {
        return { ok: true, status: 200, json: async () => ({ text: 'Hello there' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [{ type: 'text', text: '{"mode":"roleplay","aiMessage":"Hi!"}' }],
        }),
      };
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as typeof fetch;
    try {
      // Custom STT URL takes priority over OpenAI fallback
      const customSttClient = createAiClient({
        ...claudeNoStt,
        openaiApiKey: 'sk-openai-fallback',
        customSttBaseUrl: 'https://stt.tailnet.ts.net/v1',
        customApiKey: 'tok-stt',
      });
      await customSttClient.sendTurn({
        scenario: cafe,
        history: [],
        input: { type: 'audio', base64: 'QUFB', mimeType: 'audio/webm', durationMs: 1000 },
        currentMode: 'roleplay',
      });
      expect(mockFetch.mock.calls[0][0]).toBe('https://stt.tailnet.ts.net/v1/audio/transcriptions');

      mockFetch.mockClear();
      // Falls back to OpenAI Whisper when customSttBaseUrl is empty and openaiApiKey is present
      const openaiSttClient = createAiClient({
        ...claudeNoStt,
        openaiApiKey: 'sk-openai-fallback',
      });
      await openaiSttClient.sendTurn({
        scenario: cafe,
        history: [],
        input: { type: 'audio', base64: 'QUFB', mimeType: 'audio/webm', durationMs: 1000 },
        currentMode: 'roleplay',
      });
      expect(mockFetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/audio/transcriptions');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('always treats local provider as configured', () => {
    const local = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'local' as const,
    };
    expect(isProviderConfigured(local)).toBe(true);
    expect(getProviderBadgeLabel(local)).toBe('端末内蔵AI');
    expect(createAiClient(local).kind).toBe('local');
  });
});

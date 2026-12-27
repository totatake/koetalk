import { describe, expect, it, vi } from 'vitest';
import { ClaudeClient } from '../ai/claudeClient';
import {
  createAiClient,
  getProviderBadgeLabel,
  isProviderConfigured,
} from '../ai/clientFactory';
import { OpenAiCompatibleClient, testOpenAiCompatibleConnection } from '../ai/openAiClient';
import { extractJsonObject } from '../ai/responseNormalizer';
import { SCENARIOS } from '../scenarios/scenarios';
import { DEFAULT_SETTINGS } from '../types';

const cafe = SCENARIOS[0];

describe('Multi-provider AI clients & factory', () => {
  it('extracts JSON safely from fenced markdown blocks', () => {
    const parsed = extractJsonObject<{ mode: string }>('Sure!\n```json\n{"mode":"coach"}\n```');
    expect(parsed.mode).toBe('coach');
  });

  it('routes Whisper STT + Chat Completions for OpenAI-compatible Tailscale endpoints', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/audio/transcriptions')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ text: 'I would like an iced latte' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  mode: 'roleplay',
                  detectedLanguage: 'en',
                  userTranscript: 'I would like an iced latte',
                  aiMessage: 'Sure! What size?',
                  japaneseTranslation: 'かしこまりました！サイズは？',
                  suggestedResponses: [],
                  coachAdvice: null,
                  grammarFeedback: null,
                  pronunciationFeedback: null,
                  extractedPhrase: null,
                  coachRepeatPassed: false,
                }),
              },
            },
          ],
        }),
      };
    });

    const client = new OpenAiCompatibleClient({
      kind: 'openai_compatible',
      baseUrl: 'https://my-pc.my-tailnet.ts.net/v1',
      model: 'qwen2.5:7b',
      sttBaseUrl: 'https://my-pc.my-tailnet.ts.net/v1',
      sttModel: 'whisper-1',
      fetchImpl: mockFetch,
    });

    const turn = await client.sendTurn({
      scenario: cafe,
      history: [],
      input: { type: 'audio', base64: 'QUFB', mimeType: 'audio/webm', durationMs: 1200 },
      currentMode: 'roleplay',
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toBe(
      'https://my-pc.my-tailnet.ts.net/v1/audio/transcriptions'
    );
    expect(mockFetch.mock.calls[1][0]).toBe(
      'https://my-pc.my-tailnet.ts.net/v1/chat/completions'
    );
    expect(turn.userTranscript).toBe('I would like an iced latte');
    expect(turn.aiMessage).toBe('Sure! What size?');
  });

  it('provides Tailscale Mixed Content / PNA guidance on connection failure', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const res = await testOpenAiCompatibleConnection({
      kind: 'openai_compatible',
      baseUrl: 'http://100.64.0.1:11434/v1',
      model: 'qwen2.5:7b',
      fetchImpl: mockFetch,
    });

    expect(res.ok).toBe(false);
    expect(res.message).toContain('Mixed Content');
    expect(res.message).toContain('tailscale serve');
  });

  it('sends Claude messages with browser-direct header and guides missing STT', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              passed: true,
              userTranscript: 'Hello!',
              feedbackJa: 'とても自然です！',
              naturalExample: 'Hello!',
              pronunciationFeedback: null,
            }),
          },
        ],
      }),
    });

    const claude = new ClaudeClient({
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-20250514',
      fetchImpl: mockFetch,
    });

    const review = await claude.evaluateReview({
      phrase: {
        id: 'p1',
        english: 'Hello!',
        japanese: 'こんにちは！',
        nuanceNote: '',
        scenarioId: cafe.id,
        scenarioTitleJa: cafe.titleJa,
        source: 'manual',
        createdAt: 1000,
        lastReviewedAt: null,
        nextReviewAt: 1000,
        reviewCount: 0,
        masteryLevel: 0,
      },
      input: { type: 'text', text: 'Hello!' },
    });

    expect(review.passed).toBe(true);
    expect(mockFetch.mock.calls[0][1].headers['anthropic-dangerous-direct-browser-access']).toBe(
      'true'
    );

    await expect(
      claude.sendTurn({
        scenario: cafe,
        history: [],
        input: { type: 'audio', base64: 'QUFB', mimeType: 'audio/webm', durationMs: 1000 },
        currentMode: 'roleplay',
      })
    ).rejects.toThrow(/Whisper STT/);
  });

  it('selects proper client kind and badge label via clientFactory', () => {
    expect(isProviderConfigured(DEFAULT_SETTINGS)).toBe(false);
    expect(getProviderBadgeLabel(DEFAULT_SETTINGS)).toBe('デモモード');
    expect(createAiClient(DEFAULT_SETTINGS).kind).toBe('demo');

    const homeAiSettings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai_compatible' as const,
      customBaseUrl: 'https://home.tailnet.ts.net/v1',
      customModel: 'qwen2.5:7b',
    };
    expect(isProviderConfigured(homeAiSettings)).toBe(true);
    expect(getProviderBadgeLabel(homeAiSettings)).toBe('自宅AI接続中');
    expect(createAiClient(homeAiSettings).kind).toBe('openai_compatible');

    const openaiSettings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'openai' as const,
      openaiApiKey: 'sk-123',
    };
    expect(getProviderBadgeLabel(openaiSettings)).toBe('OpenAI接続中');
    expect(createAiClient(openaiSettings).kind).toBe('openai');
  });
});

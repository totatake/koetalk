import { describe, expect, it, vi } from 'vitest';
import type { LocalAiRuntime } from '../../ports/LocalAi';
import {
  createAiClient,
  getProviderBadgeLabel,
  isProviderConfigured,
} from '../ai/clientFactory';
import { LocalAiClient } from '../ai/localAiClient';
import { SCENARIOS } from '../scenarios/scenarios';
import { DEFAULT_SETTINGS } from '../types';

const cafe = SCENARIOS[0];

describe('LocalAiClient & on-device offline engine', () => {
  it('uses ready LocalAiRuntime structured JSON when available', async () => {
    const mockRuntime: LocalAiRuntime = {
      getStatus: vi.fn().mockResolvedValue({
        availability: 'ready',
        engineName: 'Gemini Nano',
        detailJa: 'ready',
        supportsSpeechRecognition: true,
        supportsWebGpu: true,
      }),
      prompt: vi.fn().mockResolvedValue(
        JSON.stringify({
          mode: 'roleplay',
          detectedLanguage: 'en',
          userTranscript: 'One latte please',
          aiMessage: 'Sure, iced or hot?',
          japaneseTranslation: 'アイスとホットのどちらにしますか？',
          suggestedResponses: [],
          coachAdvice: null,
          grammarFeedback: null,
          pronunciationFeedback: null,
          extractedPhrase: null,
          coachRepeatPassed: false,
        })
      ),
    };

    const client = new LocalAiClient({ runtime: mockRuntime });
    const res = await client.sendTurn({
      scenario: cafe,
      history: [],
      input: { type: 'text', text: 'One latte please' },
      currentMode: 'roleplay',
    });

    expect(mockRuntime.prompt).toHaveBeenCalledTimes(1);
    expect(res.aiMessage).toBe('Sure, iced or hot?');
  });

  it('falls back to built-in offline coach engine on Japanese input and malformed runtime output', async () => {
    const badRuntime: LocalAiRuntime = {
      getStatus: vi.fn().mockResolvedValue({
        availability: 'ready',
        engineName: 'Broken Nano',
        detailJa: '',
        supportsSpeechRecognition: false,
        supportsWebGpu: false,
      }),
      prompt: vi.fn().mockResolvedValue('not valid json'),
    };

    const client = new LocalAiClient({ runtime: badRuntime });
    const coachRes = await client.sendTurn({
      scenario: cafe,
      history: [],
      input: { type: 'text', text: 'オーツミルクに変えたいです' },
      currentMode: 'roleplay',
    });

    expect(coachRes.mode).toBe('coach');
    expect(coachRes.detectedLanguage).toBe('ja');
    expect(coachRes.coachAdvice).not.toBeNull();
    expect(coachRes.extractedPhrase).not.toBeNull();

    const resumeRes = await client.sendTurn({
      scenario: cafe,
      history: [{ role: 'model', text: 'Try saying it!' }],
      input: { type: 'audio', base64: '', mimeType: 'audio/webm', durationMs: 1200, transcript: 'Could I have an iced latte?' },
      currentMode: 'coach',
      pendingCoachTarget: 'Could I have an iced latte?',
    });

    expect(resumeRes.mode).toBe('roleplay');
    expect(resumeRes.coachRepeatPassed).toBe(true);
    expect(resumeRes.pronunciationFeedback).not.toBeNull();
  });

  it('evaluates review and produces pronunciation hotspot tips offline', async () => {
    const client = new LocalAiClient();
    const review = await client.evaluateReview({
      phrase: {
        id: 'p1',
        english: 'Thank you very much',
        japanese: 'どうもありがとう',
        nuanceNote: '',
        scenarioId: cafe.id,
        scenarioTitleJa: cafe.titleJa,
        source: 'coach',
        createdAt: 1000,
        lastReviewedAt: null,
        nextReviewAt: 1000,
        reviewCount: 0,
        masteryLevel: 0,
      },
      input: { type: 'text', text: 'Thank you very much' },
    });
    expect(review.passed).toBe(true);

    const pron = await client.evaluatePronunciation({
      targetEnglish: 'Thank you for the latte',
      targetJapanese: 'ラテをありがとう',
      input: {
        type: 'audio',
        base64: '',
        mimeType: 'audio/webm',
        durationMs: 1000,
        transcript: 'Thank you for the latte',
      },
    });
    expect(pron.pronunciationFeedback.score).toBe(100);
    expect(pron.pronunciationFeedback.issues.length).toBeGreaterThan(0);
    expect(pron.pronunciationFeedback.issues[0].heardAs).toBe('TH の音');
  });

  it('registers local provider as configured in clientFactory', () => {
    const localSettings = { ...DEFAULT_SETTINGS, aiProvider: 'local' as const };
    expect(isProviderConfigured(localSettings)).toBe(true);
    expect(getProviderBadgeLabel(localSettings)).toBe('端末内蔵AI');
    expect(createAiClient(localSettings).kind).toBe('local');
  });
});

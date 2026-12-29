import { describe, expect, it, vi } from 'vitest';
import { GeminiApiError, GeminiClient, normalizeAudioMimeType } from '../gemini/client';
import { DemoConversationClient } from '../gemini/demoClient';
import { SCENARIOS } from '../scenarios/scenarios';

const cafe = SCENARIOS[0];

describe('GeminiClient & DemoConversationClient', () => {
  it('normalizes audio MIME types by stripping codec parameters', () => {
    expect(normalizeAudioMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/mp4; codecs=mp4a.40.2')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('audio/ogg;codecs=opus')).toBe('audio/ogg');
    expect(normalizeAudioMimeType('')).toBe('audio/webm');
    expect(normalizeAudioMimeType('application/octet-stream')).toBe('audio/webm');
  });

  it('builds structured REST payload with inline_data and skips thought parts', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'internal reasoning' },
                {
                  text: JSON.stringify({
                    mode: 'coach',
                    detectedLanguage: 'ja',
                    userTranscript: 'オーツミルクに変更できますか',
                    aiMessage: 'いい質問です！',
                    japaneseTranslation: 'いい質問です！',
                    suggestedResponses: [{ english: 'Oat milk, please.', japanese: 'オーツミルクで。' }],
                    coachAdvice: {
                      simpleOption: { english: 'Oat milk, please.', japaneseNote: '簡単' },
                      naturalOption: { english: 'Could I switch to oat milk?', japaneseNote: '自然' },
                      explanation: 'switch toが便利です。',
                      repeatPrompt: 'リピートしてみよう',
                    },
                    grammarFeedback: null,
                    pronunciationFeedback: null,
                    extractedPhrase: {
                      english: 'Could I switch to oat milk?',
                      japanese: 'オーツミルクに変更できますか？',
                      nuanceNote: 'switch to',
                    },
                    coachRepeatPassed: false,
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const client = new GeminiClient({
      apiKey: 'test-key-123',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: mockFetch,
    });

    const res = await client.sendTurn({
      scenario: cafe,
      history: [{ role: 'model', text: 'What can I get for you?' }],
      input: { type: 'audio', base64: 'AAAABBBB', mimeType: 'audio/webm;codecs=opus', durationMs: 1400 },
      currentMode: 'roleplay',
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'
    );
    expect(init.headers['x-goog-api-key']).toBe('test-key-123');

    const body = JSON.parse(init.body);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseSchema).toBeDefined();
    expect(body.generationConfig.maxOutputTokens).toBe(3072);
    expect(body.generationConfig.temperature).toBeUndefined();
    expect(body.system_instruction.parts[0].text).not.toContain('GEMINI_TURN_RESPONSE_SCHEMA');
    expect(body.system_instruction.parts[0].text).not.toContain('"responseSchema"');

    const userParts = body.contents[1].parts;
    expect(userParts[0].inline_data.mime_type).toBe('audio/webm');
    expect(userParts[0].inline_data.data).toBe('AAAABBBB');

    expect(res.mode).toBe('coach');
    expect(res.coachAdvice?.naturalOption.english).toBe('Could I switch to oat milk?');
    expect(res.pronunciationFeedback).toBeNull();
  });

  it('evaluates pronunciation via dedicated endpoint and clamps score', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    userTranscript: 'Can I get a tall iced ratte please',
                    pronunciationFeedback: {
                      score: 112,
                      clarityLabel: 'good',
                      summaryJa: 'リズムはとても良いです！',
                      issues: [
                        {
                          word: 'latte',
                          heardAs: 'ratte',
                          tipJa: '舌先を上の前歯の裏に当てて L を発音しましょう。',
                        },
                      ],
                    },
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const client = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: mockFetch,
    });

    const res = await client.evaluatePronunciation({
      targetEnglish: 'Can I get a tall iced latte, please?',
      targetJapanese: 'トールのアイスラテをひとつください。',
      input: { type: 'audio', base64: 'CCCC', mimeType: 'audio/mp4', durationMs: 1800 },
    });

    expect(res.userTranscript).toBe('Can I get a tall iced ratte please');
    expect(res.pronunciationFeedback.score).toBe(100);
    expect(res.pronunciationFeedback.issues).toHaveLength(1);
    expect(res.pronunciationFeedback.issues[0].word).toBe('latte');

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.generationConfig.responseSchema.required).toEqual([
      'userTranscript',
      'pronunciationFeedback',
    ]);
  });

  it('switches DemoConversationClient to coach mode, evaluates audio pronunciation, and resumes roleplay', async () => {
    const demo = new DemoConversationClient();

    const coachTurn = await demo.sendTurn({
      scenario: cafe,
      history: [{ role: 'model', text: cafe.openingMessageEn }],
      input: { type: 'text', text: 'オーツミルクに変更できますかって言いたいです' },
      currentMode: 'roleplay',
    });

    expect(coachTurn.mode).toBe('coach');
    expect(coachTurn.detectedLanguage).toBe('ja');
    expect(coachTurn.coachAdvice?.simpleOption.english).toBeTruthy();
    expect(coachTurn.extractedPhrase?.english).toBeTruthy();
    expect(coachTurn.pronunciationFeedback).toBeNull();

    const resumeTurn = await demo.sendTurn({
      scenario: cafe,
      history: [
        { role: 'model', text: cafe.openingMessageEn },
        { role: 'user', text: 'オーツミルクに変更できますかって言いたいです' },
        { role: 'model', text: coachTurn.aiMessage },
      ],
      input: { type: 'text', text: 'Could I switch to oat milk?' },
      currentMode: 'coach',
      pendingCoachTarget: coachTurn.coachAdvice?.naturalOption.english,
    });

    expect(resumeTurn.mode).toBe('roleplay');
    expect(resumeTurn.coachRepeatPassed).toBe(true);
    expect(resumeTurn.grammarFeedback?.isGreat).toBe(true);
    expect(resumeTurn.pronunciationFeedback).toBeNull();

    const audioPron = await demo.evaluatePronunciation({
      targetEnglish: 'Can I get a tall iced latte, please?',
      targetJapanese: 'トールのアイスラテをひとつください。',
      input: { type: 'audio', base64: 'AAAA', mimeType: 'audio/webm', durationMs: 1200 },
    });
    expect(audioPron.pronunciationFeedback.score).toBeGreaterThan(0);
    expect(audioPron.pronunciationFeedback.issues.length).toBeGreaterThan(0);
  });

  it('falls back from missing proxy route (HTML 404 or network error) to direct Gemini URL', async () => {
    const validResponse = {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    passed: true,
                    userTranscript: 'hello',
                    feedbackJa: 'OK!',
                    naturalExample: 'Hello!',
                    pronunciationFeedback: null,
                  }),
                },
              ],
            },
          },
        ],
      }),
    };

    const mockFetchHtml404 = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        headers: new Headers({ 'content-type': 'text/html' }),
        json: async () => {
          throw new Error('not json');
        },
      })
      .mockResolvedValueOnce(validResponse);

    const client1 = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-3.5-flash-lite',
      apiBaseUrls: ['/api/gemini', 'https://generativelanguage.googleapis.com'],
      fetchImpl: mockFetchHtml404,
    });

    const now = Date.now();
    const res1 = await client1.evaluateReview({
      phrase: {
        id: 'p1',
        english: 'Hello!',
        japanese: 'こんにちは',
        nuanceNote: '',
        scenarioId: 's1',
        scenarioTitleJa: '挨拶',
        source: 'manual',
        createdAt: now,
        lastReviewedAt: null,
        nextReviewAt: now,
        reviewCount: 0,
        masteryLevel: 0,
      },
      input: { type: 'text', text: 'hello' },
    });

    expect(res1.passed).toBe(true);
    expect(res1.pronunciationFeedback).toBeNull();
    expect(mockFetchHtml404).toHaveBeenCalledTimes(2);
    expect(mockFetchHtml404.mock.calls[0][0]).toContain('/api/gemini/v1beta/');
    expect(mockFetchHtml404.mock.calls[1][0]).toContain(
      'https://generativelanguage.googleapis.com/v1beta/'
    );

    const mockFetchNetErr = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(validResponse);

    const client2 = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-3.5-flash-lite',
      apiBaseUrls: ['/api/gemini', 'https://generativelanguage.googleapis.com'],
      fetchImpl: mockFetchNetErr,
    });

    const res2 = await client2.evaluateReview({
      phrase: {
        id: 'p1',
        english: 'Hello!',
        japanese: 'こんにちは',
        nuanceNote: '',
        scenarioId: 's1',
        scenarioTitleJa: '挨拶',
        source: 'manual',
        createdAt: now,
        lastReviewedAt: null,
        nextReviewAt: now,
        reviewCount: 0,
        masteryLevel: 0,
      },
      input: { type: 'text', text: 'hello' },
    });

    expect(res2.passed).toBe(true);
    expect(mockFetchNetErr).toHaveBeenCalledTimes(2);
  });

  it('maps 400 API_KEY_INVALID and non-ASCII keys to clear Japanese error messages', async () => {
    const mockFetch400 = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          details: [{ reason: 'API_KEY_INVALID' }],
        },
      }),
    });

    const now = Date.now();
    const dummyPhrase = {
      id: 'p1',
      english: 'Hello!',
      japanese: 'こんにちは',
      nuanceNote: '',
      scenarioId: 's1',
      scenarioTitleJa: '挨拶',
      source: 'manual' as const,
      createdAt: now,
      lastReviewedAt: null,
      nextReviewAt: now,
      reviewCount: 0,
      masteryLevel: 0 as const,
    };

    const invalidClient = new GeminiClient({
      apiKey: 'AIzaInvalidKey',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: mockFetch400,
    });

    await expect(
      invalidClient.evaluateReview({ phrase: dummyPhrase, input: { type: 'text', text: 'hi' } })
    ).rejects.toThrow('APIキーが無効か権限がありません。Google AI Studioでキーを確認してください。');

    const nonAsciiClient = new GeminiClient({
      apiKey: 'ＡＩｚａテスト',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: mockFetch400,
    });

    await expect(
      nonAsciiClient.evaluateReview({ phrase: dummyPhrase, input: { type: 'text', text: 'hi' } })
    ).rejects.toThrow('APIキーに無効な文字（全角文字やスペースなど）が含まれています。キーをコピーし直してください。');
  });

  it('uses 8192 maxOutputTokens for auditPhrases and joins multiple non-thought parts', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: 'brief reasoning' },
                { text: '{"proposals":[{"phraseId":"p1","priority":"high",' },
                {
                  text: '"category":"grammar_unnatural","reasonJa":"三単現の s が必要です。","english":"He likes coffee.","japanese":"","simpleAlternative":"","nuanceNote":"","promptEn":""}]}',
                },
              ],
            },
          },
        ],
      }),
    });

    const now = Date.now();
    const client = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-4-hydrogen',
      fetchImpl: mockFetch,
    });

    const res = await client.auditPhrases({
      phrases: [
        {
          id: 'p1',
          english: 'He like coffee.',
          japanese: '彼はコーヒーが好きです。',
          nuanceNote: '',
          scenarioId: 's1',
          scenarioTitleJa: 'カフェ',
          source: 'manual',
          createdAt: now,
          lastReviewedAt: null,
          nextReviewAt: now,
          reviewCount: 0,
          masteryLevel: 0,
        },
      ],
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.generationConfig.maxOutputTokens).toBe(8192);
    expect(res.proposals).toHaveLength(1);
    expect(res.proposals[0].after.english).toBe('He likes coffee.');
  });

  it('automatically splits and retries auditPhrases when a batch hits MAX_TOKENS in thinking', async () => {
    const now = Date.now();
    const phrases = ['p1', 'p2', 'p3', 'p4'].map((id) => ({
      id,
      english: `I like ${id}.`,
      japanese: `${id} が好きです。`,
      nuanceNote: '',
      scenarioId: 's1',
      scenarioTitleJa: '日常',
      source: 'manual' as const,
      createdAt: now,
      lastReviewedAt: null,
      nextReviewAt: now,
      reviewCount: 0,
      masteryLevel: 0 as const,
    }));

    const mockFetch = vi
      .fn()
      // 1st call (4 items): exhausted in thinking
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          candidates: [
            {
              finishReason: 'MAX_TOKENS',
              content: { parts: [{ thought: true, text: 'long thought truncated...' }] },
            },
          ],
        }),
      })
      // 2nd call (left half: p1, p2): medium proposal for p2
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      proposals: [
                        {
                          phraseId: 'p2',
                          priority: 'medium',
                          category: 'more_natural',
                          reasonJa: 'より自然な表現です。',
                          english: 'I really like p2.',
                          japanese: '',
                          simpleAlternative: '',
                          nuanceNote: '',
                          promptEn: '',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      })
      // 3rd call (right half: p3, p4): high proposal for p4
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      proposals: [
                        {
                          phraseId: 'p4',
                          priority: 'high',
                          category: 'grammar_unnatural',
                          reasonJa: 'より明確な表現です。',
                          english: 'I love p4.',
                          japanese: '',
                          simpleAlternative: '',
                          nuanceNote: '',
                          promptEn: '',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });

    const client = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-4-hydrogen',
      fetchImpl: mockFetch,
    });

    const res = await client.auditPhrases({ phrases });
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(res.checkedIds).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(res.proposals.map((p) => p.phraseId)).toEqual(['p4', 'p2']);
    expect(res.proposals[0].priority).toBe('high');
    expect(res.proposals[1].priority).toBe('medium');
  });

  it('throws GeminiApiError with code MAX_TOKENS when a single-item audit exhausts tokens in thinking', async () => {
    const now = Date.now();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        candidates: [
          {
            finishReason: 'MAX_TOKENS',
            content: { parts: [{ thought: true, text: 'only thinking' }] },
          },
        ],
      }),
    });

    const client = new GeminiClient({
      apiKey: 'AIzaTestKey123',
      model: 'gemini-4-hydrogen',
      fetchImpl: mockFetch,
    });

    await expect(
      client.auditPhrases({
        phrases: [
          {
            id: 'p1',
            english: 'Hello.',
            japanese: 'こんにちは。',
            nuanceNote: '',
            scenarioId: 's1',
            scenarioTitleJa: '挨拶',
            source: 'manual',
            createdAt: now,
            lastReviewedAt: null,
            nextReviewAt: now,
            reviewCount: 0,
            masteryLevel: 0,
          },
        ],
      })
    ).rejects.toMatchObject({
      name: 'GeminiApiError',
      code: 'MAX_TOKENS',
    } satisfies Partial<GeminiApiError>);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../ai/audioUtils';
import {
  AiTtsSynthesizer,
  GEMINI_TTS_MODEL,
  getActiveTtsLabel,
  resolveAiTtsConfig,
  wrapPcm16AsWavBase64,
} from '../ai/ttsSynthesizer';
import { DEFAULT_SETTINGS } from '../types';

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

describe('AiTtsSynthesizer (Phase 5-1)', () => {
  it('wraps raw PCM16 audio into a valid RIFF/WAVE header', () => {
    const pcm = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
    const wavB64 = wrapPcm16AsWavBase64(uint8ArrayToBase64(pcm), 24000, 1);
    const wavBytes = base64ToUint8Array(wavB64);
    const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);

    expect(wavBytes.length).toBe(44 + pcm.length);
    expect(readAscii(wavBytes, 0, 4)).toBe('RIFF');
    expect(readAscii(wavBytes, 8, 4)).toBe('WAVE');
    expect(readAscii(wavBytes, 12, 4)).toBe('fmt ');
    expect(readAscii(wavBytes, 36, 4)).toBe('data');
    expect(view.getUint32(4, true)).toBe(36 + pcm.length);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(24000);
    expect(view.getUint32(40, true)).toBe(pcm.length);
    expect(Array.from(wavBytes.slice(44))).toEqual(Array.from(pcm));
  });

  it('resolves active TTS config across Gemini, OpenAI, custom TTS URL, and fallback', () => {
    expect(resolveAiTtsConfig(DEFAULT_SETTINGS)).toBeNull();

    const gemini = resolveAiTtsConfig({
      ...DEFAULT_SETTINGS,
      ttsEngine: 'ai',
      aiProvider: 'gemini',
      geminiApiKey: 'g-key',
      aiTtsVoice: 'Zephyr',
    });
    expect(gemini?.kind).toBe('gemini');
    expect(gemini?.voice).toBe('Zephyr');

    const custom = resolveAiTtsConfig({
      ...DEFAULT_SETTINGS,
      ttsEngine: 'ai',
      aiProvider: 'claude',
      customTtsBaseUrl: 'https://home.ts.net/v1/',
      customTtsModel: 'kokoro',
      aiTtsVoice: 'af_heart',
    });
    expect(custom).toEqual({
      kind: 'openai_compatible',
      baseUrl: 'https://home.ts.net/v1',
      apiKey: '',
      model: 'kokoro',
      voice: 'af_heart',
    });

    const claudeFallback = resolveAiTtsConfig({
      ...DEFAULT_SETTINGS,
      ttsEngine: 'ai',
      aiProvider: 'claude',
      openaiApiKey: 'sk-123',
    });
    expect(claudeFallback?.kind).toBe('openai');
    expect(getActiveTtsLabel({ ...DEFAULT_SETTINGS, ttsEngine: 'ai' })).toContain('標準音声');
  });

  it('synthesizes Gemini PCM as WAV via gemini-3.8-flash-lite-tts, caches repeated English text, and skips Japanese', async () => {
    const pcm = uint8ArrayToBase64(new Uint8Array([0, 0, 10, 0]));
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/L16;codec=pcm;rate=24000',
                      data: pcm,
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const synth = new AiTtsSynthesizer(
      {
        kind: 'gemini',
        apiKey: 'AIzaTest',
        baseUrls: ['https://generativelanguage.googleapis.com'],
        voice: 'Kore',
      },
      fetchMock
    );

    expect(await synth.synthesize('こんにちは', 'ja-JP', 1.0)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const first = await synth.synthesize('Hi there!', 'en-US', 1.0);
    const second = await synth.synthesize('Hi there!', 'en-US', 0.75);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(`/models/${GEMINI_TTS_MODEL}:generateContent`);
    expect(first?.mimeType).toBe('audio/wav');
    expect(readAscii(base64ToUint8Array(first!.base64), 0, 4)).toBe('RIFF');
    expect(second).toEqual(first);
    expect(synth.getCacheSize()).toBe(1);
  });

  it('passes native audio/wav through without double-wrapping', async () => {
    const rawWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);
    const wavB64 = uint8ArrayToBase64(rawWav);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/wav',
                      data: wavB64,
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const synth = new AiTtsSynthesizer(
      {
        kind: 'gemini',
        apiKey: 'AIzaTest',
        baseUrls: ['https://generativelanguage.googleapis.com'],
        voice: 'Kore',
      },
      fetchMock
    );

    const audio = await synth.synthesize('Native wav test.', 'en-US', 1.0);
    expect(audio).toEqual({ base64: wavB64, mimeType: 'audio/wav' });
  });

  it('falls back from gemini-3.8-flash-lite-tts to gemini-2.5-flash-preview-tts on HTTP 404', async () => {
    const wavB64 = uint8ArrayToBase64(new Uint8Array([0x52, 0x49, 0x46, 0x46]));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 404, message: 'Not found' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/wav',
                        data: wavB64,
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const synth = new AiTtsSynthesizer(
      {
        kind: 'gemini',
        apiKey: 'AIzaTest',
        baseUrls: ['https://generativelanguage.googleapis.com'],
        voice: 'Kore',
      },
      fetchMock
    );

    const audio = await synth.synthesize('Fallback check.', 'en-US', 1.0);
    expect(audio).toEqual({ base64: wavB64, mimeType: 'audio/wav' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/models/gemini-3.8-flash-lite-tts:generateContent');
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      '/models/gemini-2.5-flash-preview-tts:generateContent'
    );
  });

  it('deduplicates concurrent in-flight synthesis requests for the same phrase', async () => {
    const wavB64 = uint8ArrayToBase64(new Uint8Array([0x52, 0x49, 0x46, 0x46]));
    let resolveFetch: ((res: Response) => void) | null = null;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const synth = new AiTtsSynthesizer(
      {
        kind: 'gemini',
        apiKey: 'AIzaTest',
        baseUrls: ['https://generativelanguage.googleapis.com'],
        voice: 'Kore',
      },
      fetchMock
    );

    const p1 = synth.synthesize('Same phrase', 'en-US', 1.0);
    const p2 = synth.synthesize('Same phrase', 'en-US', 0.75);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch!(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'audio/wav', data: wavB64 } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ base64: wavB64, mimeType: 'audio/wav' });
    expect(r2).toEqual(r1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null cleanly when synthesis exceeds timeoutMs', async () => {
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })
    );

    const synth = new AiTtsSynthesizer(
      {
        kind: 'gemini',
        apiKey: 'AIzaTest',
        baseUrls: ['https://generativelanguage.googleapis.com'],
        voice: 'Kore',
      },
      fetchMock,
      20
    );

    const result = await synth.synthesize('Slow request', 'en-US', 1.0);
    expect(result).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('synthesizes OpenAI-compatible MP3 and returns null cleanly on HTTP errors', async () => {
    const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(mp3Bytes, {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        })
      )
      .mockResolvedValueOnce(new Response('Server error', { status: 500 }));

    const synth = new AiTtsSynthesizer(
      {
        kind: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
        model: 'tts-1',
        voice: 'nova',
      },
      fetchMock
    );

    const audio = await synth.synthesize('Medium latte, please.', 'en-US', 1.0);
    expect(audio?.mimeType).toBe('audio/mpeg');
    expect(Array.from(base64ToUint8Array(audio!.base64))).toEqual(Array.from(mp3Bytes));

    const failed = await synth.synthesize('Another phrase.', 'en-US', 1.0);
    expect(failed).toBeNull();
  });
});

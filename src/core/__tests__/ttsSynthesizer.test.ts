import { describe, expect, it, vi } from 'vitest';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../ai/audioUtils';
import {
  AiTtsSynthesizer,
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

  it('synthesizes Gemini PCM as WAV, caches repeated English text, and skips Japanese', async () => {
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
    expect(first?.mimeType).toBe('audio/wav');
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(synth.getCacheSize()).toBe(1);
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

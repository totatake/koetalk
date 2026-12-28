import { describe, expect, it, vi } from 'vitest';
import {
  audioExtensionFromMime,
  base64ToUint8Array,
  normalizeBaseUrl,
  transcribeViaOpenAiWhisper,
  uint8ArrayToBase64,
} from '../ai/audioUtils';

describe('audioUtils', () => {
  it('normalizes base URLs and maps audio MIME types to file extensions', () => {
    expect(normalizeBaseUrl('  https://example.ts.net/v1///  ')).toBe('https://example.ts.net/v1');
    expect(audioExtensionFromMime('audio/mp4;codecs=mp4a.40.2')).toBe('m4a');
    expect(audioExtensionFromMime('audio/ogg;codecs=opus')).toBe('ogg');
    expect(audioExtensionFromMime('audio/wav')).toBe('wav');
    expect(audioExtensionFromMime('audio/mpeg')).toBe('mp3');
    expect(audioExtensionFromMime('audio/flac')).toBe('flac');
    expect(audioExtensionFromMime('audio/aac')).toBe('aac');
    expect(audioExtensionFromMime('')).toBe('webm');
    expect(audioExtensionFromMime('application/octet-stream')).toBe('webm');
  });

  it('round-trips arbitrary bytes through Base64 and ignores whitespace', () => {
    const sample = new Uint8Array([0, 1, 127, 128, 255]);
    const encoded = uint8ArrayToBase64(sample);
    const decoded = base64ToUint8Array(` ${encoded.slice(0, 4)}\n${encoded.slice(4)} `);
    expect(Array.from(decoded)).toEqual([0, 1, 127, 128, 255]);
  });

  it('rejects empty STT base URL', async () => {
    await expect(
      transcribeViaOpenAiWhisper({
        baseUrl: '   ',
        model: 'whisper-1',
        audio: { base64: 'QUFB', mimeType: 'audio/webm' },
      })
    ).rejects.toThrow('音声認識（STT）のエンドポイントURLが設定されていません。');
  });

  it('appends /audio/transcriptions cleanly, toggles auth header, and trims transcript text', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ text: '  I would like tea.  ' }),
    });

    const text1 = await transcribeViaOpenAiWhisper({
      baseUrl: 'https://my-pc.tailnet.ts.net/v1/',
      apiKey: 'tok-123',
      model: 'whisper-large',
      audio: { base64: 'QUFB', mimeType: 'audio/mp4;codecs=mp4a.40.2' },
      fetchImpl: mockFetch,
    });

    expect(text1).toBe('I would like tea.');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url1, init1] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url1).toBe('https://my-pc.tailnet.ts.net/v1/audio/transcriptions');
    expect((init1.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
    expect(init1.body).toBeInstanceOf(FormData);
    const form1 = init1.body as FormData;
    expect(form1.get('model')).toBe('whisper-large');
    const file1 = form1.get('file') as File;
    expect(file1.name).toBe('speech.m4a');

    const text2 = await transcribeViaOpenAiWhisper({
      baseUrl: 'https://my-pc.tailnet.ts.net/v1/audio/transcriptions',
      model: '',
      audio: { base64: 'QUFB', mimeType: 'audio/webm' },
      fetchImpl: mockFetch,
    });
    expect(text2).toBe('I would like tea.');
    const [url2, init2] = mockFetch.mock.calls[1] as [string, RequestInit];
    expect(url2).toBe('https://my-pc.tailnet.ts.net/v1/audio/transcriptions');
    expect((init2.headers as Record<string, string>).Authorization).toBeUndefined();
    expect((init2.body as FormData).get('model')).toBe('whisper-1');
  });

  it('maps network errors and non-OK HTTP statuses to clear Japanese messages', async () => {
    const netFail = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      transcribeViaOpenAiWhisper({
        baseUrl: 'https://my-pc.tailnet.ts.net/v1',
        model: 'whisper-1',
        audio: { base64: 'QUFB', mimeType: 'audio/webm' },
        fetchImpl: netFail,
      })
    ).rejects.toThrow(/CORS設定・Tailscale接続状態/);

    const httpFail = vi.fn().mockResolvedValue({ ok: false, status: 502 });
    await expect(
      transcribeViaOpenAiWhisper({
        baseUrl: 'https://my-pc.tailnet.ts.net/v1',
        model: 'whisper-1',
        audio: { base64: 'QUFB', mimeType: 'audio/webm' },
        fetchImpl: httpFail,
      })
    ).rejects.toThrow('音声認識APIからエラーが返りました（ステータス 502）。');
  });
});

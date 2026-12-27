import { normalizeAudioMimeType } from '../gemini/client';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function audioExtensionFromMime(mimeType: string): string {
  const normalized = normalizeAudioMimeType(mimeType);
  switch (normalized) {
    case 'audio/mp4':
    case 'audio/m4a':
      return 'm4a';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/wav':
      return 'wav';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/flac':
      return 'flac';
    case 'audio/aac':
    case 'audio/x-aac':
      return 'aac';
    default:
      return 'webm';
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const BufferCtor = (globalThis as { Buffer?: { from(input: string, enc: string): Uint8Array } })
    .Buffer;
  if (BufferCtor) {
    return new Uint8Array(BufferCtor.from(cleaned, 'base64'));
  }
  throw new Error('Base64 decoder is unavailable in this environment.');
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }
    return btoa(binary);
  }
  const BufferCtor = (globalThis as {
    Buffer?: { from(input: Uint8Array): { toString(enc: string): string } };
  }).Buffer;
  if (BufferCtor) {
    return BufferCtor.from(bytes).toString('base64');
  }
  throw new Error('Base64 encoder is unavailable in this environment.');
}

export async function transcribeViaOpenAiWhisper(options: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  audio: { base64: string; mimeType: string };
  fetchImpl?: FetchLike;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const base = normalizeBaseUrl(options.baseUrl);
  if (!base) {
    throw new Error('音声認識（STT）のエンドポイントURLが設定されていません。');
  }

  const normalizedMime = normalizeAudioMimeType(options.audio.mimeType);
  const ext = audioExtensionFromMime(normalizedMime);
  const bytes = base64ToUint8Array(options.audio.base64);
  const blobBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([blobBuffer], { type: normalizedMime });

  const form = new FormData();
  form.append('file', blob, `speech.${ext}`);
  form.append('model', options.model.trim() || 'whisper-1');

  const headers: Record<string, string> = {};
  if (options.apiKey?.trim()) {
    headers.Authorization = `Bearer ${options.apiKey.trim()}`;
  }

  const endpoint = base.endsWith('/audio/transcriptions') ? base : `${base}/audio/transcriptions`;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: form,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'fetch failed';
    throw new Error(
      `音声認識サーバーへの接続に失敗しました（${reason}）。URL（https://）・CORS設定・Tailscale接続状態を確認してください。`
    );
  }

  if (!response.ok) {
    throw new Error(`音声認識APIからエラーが返りました（ステータス ${response.status}）。`);
  }

  const payload = (await response.json()) as { text?: string };
  return typeof payload.text === 'string' ? payload.text.trim() : '';
}

import type { LocalAiAvailability, LocalAiRuntime, LocalAiStatus } from '../../ports/LocalAi';

type BuiltInSession = {
  prompt: (text: string) => Promise<string>;
  destroy?: () => void;
};

type BuiltInMonitor = {
  addEventListener: (event: string, listener: (e: { loaded?: number }) => void) => void;
};

type BuiltInLanguageModelApi = {
  availability?: () => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create: (options?: {
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    monitor?: (m: BuiltInMonitor) => void;
  }) => Promise<BuiltInSession>;
};

function getLanguageModelApi(): BuiltInLanguageModelApi | null {
  const g = globalThis as {
    LanguageModel?: BuiltInLanguageModelApi;
    ai?: { languageModel?: BuiltInLanguageModelApi };
  };
  if (g.LanguageModel && typeof g.LanguageModel.create === 'function') {
    return g.LanguageModel;
  }
  if (g.ai?.languageModel && typeof g.ai.languageModel.create === 'function') {
    return g.ai.languageModel;
  }
  return null;
}

function detectSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

function detectWebGpu(): boolean {
  if (typeof navigator === 'undefined') return false;
  return 'gpu' in navigator;
}

function mapAvailability(raw: string): LocalAiAvailability {
  const lower = raw.toLowerCase();
  if (lower === 'available' || lower === 'readily') return 'ready';
  if (lower === 'downloadable' || lower === 'after-download') return 'downloadable';
  if (lower === 'downloading') return 'downloading';
  return 'unavailable';
}

export class WebLocalAiRuntime implements LocalAiRuntime {
  async getStatus(): Promise<LocalAiStatus> {
    const supportsSpeechRecognition = detectSpeechRecognition();
    const supportsWebGpu = detectWebGpu();
    const api = getLanguageModelApi();

    if (!api) {
      return {
        availability: 'unavailable',
        engineName: 'オフライン内蔵コーチエンジン',
        detailJa:
          'このブラウザはChrome Built-in AI（Gemini Nano）非対応のため、軽量なオフライン内蔵エンジン（単語一致＋発音ホットスポット診断＋定番コーチ提案）で完全ローカル動作します。',
        supportsSpeechRecognition,
        supportsWebGpu,
      };
    }

    try {
      let rawAvailability = 'unavailable';
      if (typeof api.availability === 'function') {
        rawAvailability = await api.availability();
      } else if (typeof api.capabilities === 'function') {
        const cap = await api.capabilities();
        rawAvailability = cap.available ?? 'unavailable';
      }

      const availability = mapAvailability(rawAvailability);
      const detailMap: Record<LocalAiAvailability, string> = {
        ready: 'Chrome Built-in AI（Gemini Nano）が端末上で利用可能です。通信ゼロで会話生成できます。',
        downloadable: 'Gemini Nanoモデルの初回ダウンロードが可能です。「モデル準備」を押してください。',
        downloading: '端末内モデルをダウンロード中です。しばらくお待ちください。',
        unavailable:
          '現在は端末内LLMを利用できないため、オフライン内蔵コーチエンジンで動作します。',
      };

      return {
        availability,
        engineName:
          availability === 'ready' ? 'Chrome Built-in AI（Gemini Nano）' : 'オフライン内蔵コーチエンジン',
        detailJa: detailMap[availability],
        supportsSpeechRecognition,
        supportsWebGpu,
      };
    } catch {
      return {
        availability: 'unavailable',
        engineName: 'オフライン内蔵コーチエンジン',
        detailJa: '端末内AIの状態取得に失敗したため、オフライン内蔵コーチエンジンで動作します。',
        supportsSpeechRecognition,
        supportsWebGpu,
      };
    }
  }

  async prepare(onProgress?: (pct: number) => void): Promise<void> {
    const api = getLanguageModelApi();
    if (!api) {
      throw new Error('このブラウザは端末内LLMモデルのダウンロードに対応していません。');
    }

    const session = await api.create({
      monitor: (m) => {
        m.addEventListener('downloadprogress', (event) => {
          if (typeof event.loaded === 'number' && Number.isFinite(event.loaded)) {
            onProgress?.(Math.min(100, Math.max(0, Math.round(event.loaded * 100))));
          }
        });
      },
    });
    session.destroy?.();
    onProgress?.(100);
  }

  async prompt(systemInstruction: string, userPrompt: string): Promise<string> {
    const api = getLanguageModelApi();
    if (!api) {
      throw new Error('Built-in AI is unavailable');
    }

    const session = await api.create({
      initialPrompts: [{ role: 'system', content: systemInstruction }],
    });
    try {
      return await session.prompt(userPrompt);
    } finally {
      session.destroy?.();
    }
  }
}

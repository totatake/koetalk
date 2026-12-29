import type { SpeechRecognizer } from '../../ports/SpeechRecognizer';

type RecognitionResultEvent = {
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript?: string };
  }>;
};

type RecognitionInstance = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionCtor = new () => RecognitionInstance;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class WebSpeechRecognizer implements SpeechRecognizer {
  private instance: RecognitionInstance | null = null;

  isSupported(): boolean {
    return getRecognitionCtor() !== null;
  }

  start(lang = 'en-US', options?: { continuous?: boolean }): Promise<string> {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      return Promise.reject(new Error('このブラウザは音声認識に対応していません。キーボード入力をご利用ください。'));
    }

    this.cancel();

    return new Promise<string>((resolve, reject) => {
      const rec = new Ctor();
      rec.lang = lang;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = Boolean(options?.continuous);

      let finalTranscript = '';
      let settled = false;

      rec.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const t = event.results[i]?.[0]?.transcript?.trim();
          if (t) parts.push(t);
        }
        finalTranscript = parts.join(' ').trim();
      };

      rec.onerror = (event) => {
        if (settled) return;
        settled = true;
        this.instance = null;
        if (event.error === 'no-speech' || event.error === 'aborted') {
          resolve('');
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          reject(new Error('マイクの使用が許可されていません。ブラウザの設定を確認してください。'));
          return;
        }
        reject(new Error('音声をうまく認識できませんでした。もう一度お試しください。'));
      };

      rec.onend = () => {
        if (settled) return;
        settled = true;
        this.instance = null;
        resolve(finalTranscript);
      };

      this.instance = rec;
      try {
        rec.start();
      } catch {
        settled = true;
        this.instance = null;
        reject(new Error('音声認識を開始できませんでした。'));
      }
    });
  }

  stop(): void {
    try {
      this.instance?.stop();
    } catch {
      // Ignore stop errors when already inactive
    }
  }

  cancel(): void {
    try {
      this.instance?.abort();
    } catch {
      // Ignore abort errors
    }
    this.instance = null;
  }
}

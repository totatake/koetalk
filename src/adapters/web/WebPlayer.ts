import type {
  AudioPlayer,
  PlayableAudio,
  PlayOptions,
  SpeakOptions,
} from '../../ports/AudioPlayer';

export type ExternalSpeechSynthesizer = (
  text: string,
  lang: 'en-US' | 'ja-JP',
  rate: number
) => Promise<PlayableAudio | null>;

function clampRate(rate?: number): number {
  if (typeof rate !== 'number' || Number.isNaN(rate)) return 0.95;
  return Math.min(1.5, Math.max(0.6, rate));
}

function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: 'en-US' | 'ja-JP'
): SpeechSynthesisVoice | null {
  const prefix = lang === 'en-US' ? 'en' : 'ja';
  const candidates = voices.filter((voice) =>
    voice.lang.toLowerCase().startsWith(prefix)
  );
  if (candidates.length === 0) return null;

  const preferredKeywords =
    lang === 'en-US'
      ? ['google us english', 'samantha', 'alex', 'aria', 'ava', 'enhanced', 'natural']
      : ['google 日本語', 'kyoko', 'otoya', 'haruka', 'natural'];

  for (const keyword of preferredKeywords) {
    const match = candidates.find((v) => v.name.toLowerCase().includes(keyword));
    if (match) return match;
  }

  const exactLang = candidates.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  return exactLang ?? candidates[0];
}

export class WebPlayer implements AudioPlayer {
  private speaking = false;
  private activeAudio: HTMLAudioElement | null = null;
  private safetyTimer: number | null = null;
  private unlocked = false;
  private speakToken = 0;
  private externalSynthesizer: ExternalSpeechSynthesizer | null = null;

  setExternalSynthesizer(synthesizer: ExternalSpeechSynthesizer | null): void {
    this.externalSynthesizer = synthesizer;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const utterance = new SpeechSynthesisUtterance('');
      utterance.volume = 0;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore unlock errors on restricted browsers.
    }
  }

  stop(): void {
    this.speakToken += 1;
    this.stopCurrentPlayback();
  }

  private stopCurrentPlayback(): void {
    if (this.safetyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }
    this.speaking = false;
  }

  async play(audioData: PlayableAudio, options?: PlayOptions): Promise<void> {
    this.stop();
    await this.playInternal(audioData, options);
  }

  private async playInternal(audioData: PlayableAudio, options?: PlayOptions): Promise<void> {
    if (typeof Audio === 'undefined') {
      options?.onStart?.();
      options?.onEnd?.();
      return;
    }

    const src = `data:${audioData.mimeType};base64,${audioData.base64}`;
    const audio = new Audio(src);
    if (options?.rate !== undefined) {
      audio.playbackRate = clampRate(options.rate);
    }
    this.activeAudio = audio;
    this.speaking = true;
    options?.onStart?.();

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (this.activeAudio === audio) {
          this.activeAudio = null;
        }
        this.speaking = false;
        options?.onEnd?.();
        resolve();
      };
      audio.onended = finish;
      audio.onerror = finish;
      void audio.play().catch(finish);
    });
  }

  async speakText(
    text: string,
    lang: 'en-US' | 'ja-JP',
    options?: SpeakOptions
  ): Promise<void> {
    const token = ++this.speakToken;
    this.stopCurrentPlayback();
    const cleaned = text.trim();
    const rate = clampRate(options?.rate);

    if (cleaned && this.externalSynthesizer) {
      try {
        const audio = await this.externalSynthesizer(cleaned, lang, rate);
        if (token !== this.speakToken) return;
        if (audio) {
          await this.playInternal(audio, {
            rate,
            onStart: options?.onStart,
            onEnd: options?.onEnd,
          });
          return;
        }
      } catch {
        // Fall through to browser speech synthesis.
      }
      if (token !== this.speakToken) return;
    }

    if (!cleaned || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      options?.onStart?.();
      options?.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = options?.pitch ?? 1.0;

    const voices = window.speechSynthesis.getVoices();
    const voice = pickBestVoice(voices, lang);
    if (voice) {
      utterance.voice = voice;
    }

    this.speaking = true;
    options?.onStart?.();

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (this.safetyTimer !== null) {
          window.clearTimeout(this.safetyTimer);
          this.safetyTimer = null;
        }
        this.speaking = false;
        options?.onEnd?.();
        resolve();
      };

      utterance.onend = done;
      utterance.onerror = done;

      // Safety timeout prevents hanging promises on iOS Safari when onend is dropped.
      const estimatedMs = Math.max(2500, cleaned.length * (130 / rate) + 1500);
      this.safetyTimer = window.setTimeout(done, estimatedMs);

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        done();
      }
    });
  }
}

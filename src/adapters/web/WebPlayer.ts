import type { AudioPlayer, PlayableAudio, SpeakOptions } from '../../ports/AudioPlayer';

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

  async play(audioData: PlayableAudio): Promise<void> {
    this.stop();
    if (typeof Audio === 'undefined') return;

    const src = `data:${audioData.mimeType};base64,${audioData.base64}`;
    const audio = new Audio(src);
    this.activeAudio = audio;
    this.speaking = true;

    await new Promise<void>((resolve) => {
      const finish = () => {
        if (this.activeAudio === audio) {
          this.activeAudio = null;
        }
        this.speaking = false;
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
    this.stop();
    const cleaned = text.trim();
    if (!cleaned || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      options?.onStart?.();
      options?.onEnd?.();
      return;
    }

    const rate = clampRate(options?.rate);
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

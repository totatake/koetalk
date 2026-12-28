import { base64ToUint8Array } from '../../core/ai/audioUtils';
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

const CANCEL_COOLDOWN_MS = 80;
const PREWARM_LEAD_MS = 200;
const PREWARM_DURATION_SEC = 0.3;
const PREWARM_FREQ_HZ = 40;
const PREWARM_AMPLITUDE = 0.0005;
const PREWARM_FADE_SEC = 0.015;

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: 'en-US' | 'ja-JP'
): SpeechSynthesisVoice | null {
  const prefix = lang === 'en-US' ? 'en' : 'ja';
  const candidates = voices.filter((voice) =>
    voice.lang.toLowerCase().startsWith(prefix)
  );
  if (candidates.length === 0) return null;

  const localCandidates = candidates.filter((v) => v.localService);
  const pool = localCandidates.length > 0 ? localCandidates : candidates;

  const preferredKeywords =
    lang === 'en-US'
      ? ['google us english', 'samantha', 'alex', 'aria', 'ava', 'enhanced', 'natural']
      : ['google 日本語', 'kyoko', 'otoya', 'haruka', 'natural'];

  for (const keyword of preferredKeywords) {
    const match = pool.find((v) => v.name.toLowerCase().includes(keyword));
    if (match) return match;
  }

  const exactLang = pool.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  return exactLang ?? pool[0];
}

export class WebPlayer implements AudioPlayer {
  private speaking = false;
  private activeAudio: HTMLAudioElement | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private safetyTimer: number | null = null;
  private delayTimer: number | null = null;
  private resolveDelay: (() => void) | null = null;
  private prewarmCtx: AudioContext | null = null;
  private activePrewarmSource: AudioBufferSourceNode | null = null;
  private activeBufferSource: AudioBufferSourceNode | null = null;
  private resolveBufferPlayback: ((ok: boolean) => void) | null = null;
  private browserTtsPrewarm = false;
  private unlocked = false;
  private speakToken = 0;
  private externalSynthesizer: ExternalSpeechSynthesizer | null = null;

  constructor() {
    this.initVoiceCache();
  }

  private initVoiceCache(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    try {
      const initial = synth.getVoices();
      if (initial.length > 0) {
        this.cachedVoices = initial;
      }
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', () => {
          try {
            const next = synth.getVoices();
            if (next.length > 0) {
              this.cachedVoices = next;
            }
          } catch {
            // Ignore voice query errors.
          }
        });
      }
    } catch {
      // Ignore initialization errors on restricted browsers.
    }
  }

  setExternalSynthesizer(synthesizer: ExternalSpeechSynthesizer | null): void {
    this.externalSynthesizer = synthesizer;
  }

  setBrowserTtsPrewarm(enabled: boolean): void {
    this.browserTtsPrewarm = enabled;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.prewarmCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.prewarmCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.prewarmCtx.state === 'suspended') {
      void this.prewarmCtx.resume().catch(() => {});
    }
    return this.prewarmCtx;
  }

  private waitMs(ms: number): Promise<void> {
    if (ms <= 0 || typeof window === 'undefined') return Promise.resolve();
    this.clearPendingDelay();
    return new Promise<void>((resolve) => {
      this.resolveDelay = resolve;
      this.delayTimer = window.setTimeout(() => {
        this.delayTimer = null;
        this.resolveDelay = null;
        resolve();
      }, ms);
    });
  }

  private clearPendingDelay(): void {
    if (this.delayTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    if (this.resolveDelay) {
      const resolve = this.resolveDelay;
      this.resolveDelay = null;
      resolve();
    }
  }

  private stopPrewarmSource(): void {
    if (!this.activePrewarmSource) return;
    const source = this.activePrewarmSource;
    this.activePrewarmSource = null;
    try {
      source.stop();
    } catch {
      // Ignore if already ended.
    }
  }

  private async prewarmAudioOutput(leadMs: number): Promise<void> {
    const ctx = this.ensureAudioContext();
    if (ctx) {
      try {
        const frameCount = Math.max(1, Math.round(ctx.sampleRate * PREWARM_DURATION_SEC));
        const fadeFrames = Math.max(1, Math.round(ctx.sampleRate * PREWARM_FADE_SEC));
        const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < frameCount; i += 1) {
          let envelope = 1;
          if (i < fadeFrames) {
            envelope = i / fadeFrames;
          } else if (i >= frameCount - fadeFrames) {
            envelope = (frameCount - 1 - i) / fadeFrames;
          }
          channel[i] =
            Math.sin(2 * Math.PI * PREWARM_FREQ_HZ * (i / ctx.sampleRate)) *
            PREWARM_AMPLITUDE *
            envelope;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => {
          if (this.activePrewarmSource === source) {
            this.activePrewarmSource = null;
          }
        };
        this.activePrewarmSource = source;
        source.start();
      } catch {
        this.stopPrewarmSource();
      }
    }
    await this.waitMs(leadMs);
  }

  unlock(): void {
    this.ensureAudioContext();
    if (this.unlocked) return;
    this.unlocked = true;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) return;
    try {
      const utterance = new SpeechSynthesisUtterance('');
      utterance.volume = 0;
      synth.speak(utterance);
    } catch {
      // Ignore unlock errors on restricted browsers.
    }
  }

  stop(): void {
    this.speakToken += 1;
    this.stopCurrentPlayback();
  }

  private stopCurrentPlayback(): boolean {
    let didCancelSpeech = false;
    if (this.safetyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
    this.clearPendingDelay();
    this.stopPrewarmSource();
    if (this.activeBufferSource) {
      const source = this.activeBufferSource;
      this.activeBufferSource = null;
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore if already ended.
      }
    }
    if (this.resolveBufferPlayback) {
      const resolve = this.resolveBufferPlayback;
      this.resolveBufferPlayback = null;
      resolve(true);
    }
    if (this.activeAudio) {
      this.activeAudio.onended = null;
      this.activeAudio.onerror = null;
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio = null;
    }
    this.activeUtterance = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        try {
          synth.cancel();
          didCancelSpeech = true;
        } catch {
          // Ignore cancel errors.
        }
      }
    }
    this.speaking = false;
    return didCancelSpeech;
  }

  async play(audioData: PlayableAudio, options?: PlayOptions): Promise<void> {
    this.stop();
    const token = this.speakToken;
    const played = await this.playInternal(audioData, options, token);
    if (!played && token === this.speakToken) {
      options?.onStart?.();
      options?.onEnd?.();
    }
  }

  private async playViaAudioContext(
    audioData: PlayableAudio,
    options: PlayOptions | undefined,
    token: number
  ): Promise<boolean> {
    const ctx = this.ensureAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') {
      return false;
    }

    let decoded: AudioBuffer;
    try {
      const bytes = base64ToUint8Array(audioData.base64);
      const arrayBuffer = new Uint8Array(bytes).buffer;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Proceed; decode/start failure falls back cleanly.
        }
      }
      decoded = await ctx.decodeAudioData(arrayBuffer);
    } catch {
      return false;
    }

    if (token !== this.speakToken) {
      return true;
    }

    let source: AudioBufferSourceNode;
    try {
      source = ctx.createBufferSource();
      source.buffer = decoded;
      if (options?.rate !== undefined && source.playbackRate) {
        source.playbackRate.value = clampRate(options.rate);
      }
      source.connect(ctx.destination);
    } catch {
      return false;
    }

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (this.activeBufferSource === source) {
          this.activeBufferSource = null;
        }
        if (this.resolveBufferPlayback === finish) {
          this.resolveBufferPlayback = null;
        }
        source.onended = null;
        this.speaking = false;
        options?.onEnd?.();
        resolve(ok);
      };

      this.resolveBufferPlayback = finish;
      this.activeBufferSource = source;
      this.speaking = true;
      source.onended = () => finish(true);

      try {
        source.start();
      } catch {
        if (this.activeBufferSource === source) {
          this.activeBufferSource = null;
        }
        if (this.resolveBufferPlayback === finish) {
          this.resolveBufferPlayback = null;
        }
        source.onended = null;
        this.speaking = false;
        settled = true;
        resolve(false);
        return;
      }

      options?.onStart?.();
    });
  }

  private async playInternal(
    audioData: PlayableAudio,
    options: PlayOptions | undefined,
    token: number
  ): Promise<boolean> {
    const playedViaCtx = await this.playViaAudioContext(audioData, options, token);
    if (playedViaCtx || token !== this.speakToken) {
      return true;
    }

    if (typeof Audio === 'undefined') {
      return false;
    }

    const src = `data:${audioData.mimeType};base64,${audioData.base64}`;
    const audio = new Audio(src);
    if (options?.rate !== undefined) {
      audio.playbackRate = clampRate(options.rate);
    }
    this.activeAudio = audio;
    this.speaking = true;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      let started = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (this.activeAudio === audio) {
          this.activeAudio = null;
        }
        audio.onended = null;
        audio.onerror = null;
        this.speaking = false;
        if (started) {
          options?.onEnd?.();
        }
        resolve(ok);
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(started);

      let playPromise: Promise<void> | undefined;
      try {
        playPromise = audio.play();
      } catch {
        finish(false);
        return;
      }

      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => {
            if (settled) return;
            if (token !== this.speakToken) {
              audio.pause();
              audio.currentTime = 0;
              finish(true);
              return;
            }
            started = true;
            options?.onStart?.();
          },
          () => finish(false)
        );
      } else {
        started = true;
        options?.onStart?.();
      }
    });
  }

  async speakText(
    text: string,
    lang: 'en-US' | 'ja-JP',
    options?: SpeakOptions
  ): Promise<void> {
    const token = ++this.speakToken;
    const didCancelSpeech = this.stopCurrentPlayback();
    const cleaned = text.trim();
    const rate = clampRate(options?.rate);

    if (cleaned && this.externalSynthesizer) {
      try {
        const audio = await this.externalSynthesizer(cleaned, lang, rate);
        if (token !== this.speakToken) return;
        if (audio) {
          const played = await this.playInternal(
            audio,
            {
              rate,
              onStart: options?.onStart,
              onEnd: options?.onEnd,
            },
            token
          );
          if (played || token !== this.speakToken) return;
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

    if (this.browserTtsPrewarm) {
      await this.prewarmAudioOutput(
        Math.max(PREWARM_LEAD_MS, didCancelSpeech ? CANCEL_COOLDOWN_MS : 0)
      );
      if (token !== this.speakToken) return;
    } else if (didCancelSpeech) {
      await this.waitMs(CANCEL_COOLDOWN_MS);
      if (token !== this.speakToken) return;
    }

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = options?.pitch ?? 1.0;

    const liveVoices = window.speechSynthesis.getVoices();
    const voices = liveVoices.length > 0 ? liveVoices : this.cachedVoices;
    const voice = pickBestVoice(voices, lang);
    if (voice) {
      utterance.voice = voice;
    }

    this.activeUtterance = utterance;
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
        if (this.activeUtterance === utterance) {
          this.activeUtterance = null;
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

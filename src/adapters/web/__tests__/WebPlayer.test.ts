import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebPlayer, pickBestVoice } from '../WebPlayer';

function makeVoice(
  name: string,
  lang: string,
  localService: boolean
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    localService,
    default: false,
    voiceURI: name,
  };
}

class FakeUtterance {
  text: string;
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

describe('WebPlayer', () => {
  const originalWindow = globalThis.window;
  const originalUtterance = globalThis.SpeechSynthesisUtterance;

  let cancelSpy: ReturnType<typeof vi.fn>;
  let speakSpy: ReturnType<typeof vi.fn>;
  let getVoicesSpy: ReturnType<typeof vi.fn>;
  let fakeSynth: {
    speaking: boolean;
    pending: boolean;
    cancel: () => void;
    speak: (u: FakeUtterance) => void;
    getVoices: () => SpeechSynthesisVoice[];
    addEventListener: ReturnType<typeof vi.fn>;
  };
  let sourceStartSpy: ReturnType<typeof vi.fn>;
  let sourceStopSpy: ReturnType<typeof vi.fn>;
  let decodeAudioDataSpy: ReturnType<typeof vi.fn>;
  let createdSources: Array<{
    buffer: unknown;
    playbackRate: { value: number };
    onended: (() => void) | null;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }>;
  let fakeAudioContextCtor: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    cancelSpy = vi.fn(() => {
      fakeSynth.speaking = false;
      fakeSynth.pending = false;
    });
    speakSpy = vi.fn((u: FakeUtterance) => {
      // Auto-complete asynchronously unless test intercepts
      fakeSynth.speaking = false;
      u.onend?.();
    });
    getVoicesSpy = vi.fn(() => [
      makeVoice('Google US English', 'en-US', true),
    ]);

    fakeSynth = {
      speaking: false,
      pending: false,
      cancel: cancelSpy,
      speak: speakSpy,
      getVoices: getVoicesSpy,
      addEventListener: vi.fn(),
    };

    sourceStartSpy = vi.fn();
    sourceStopSpy = vi.fn();
    decodeAudioDataSpy = vi.fn(async () => ({ duration: 1.0 }));
    createdSources = [];

    fakeAudioContextCtor = vi.fn(function FakeAudioContext(this: Record<string, unknown>) {
      this.sampleRate = 24000;
      this.state = 'running';
      this.destination = {};
      this.resume = vi.fn(async () => {});
      this.decodeAudioData = decodeAudioDataSpy;
      this.createBuffer = vi.fn((_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      this.createBufferSource = vi.fn(() => {
        const source = {
          buffer: null,
          playbackRate: { value: 1 },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          start: sourceStartSpy,
          stop: sourceStopSpy,
        };
        createdSources.push(source);
        return source;
      });
    });

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: fakeSynth,
      AudioContext: fakeAudioContextCtor,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (originalWindow !== undefined) {
      globalThis.window = originalWindow;
    }
    if (originalUtterance !== undefined) {
      globalThis.SpeechSynthesisUtterance = originalUtterance;
    }
  });

  it('prefers localService voices over network voices when both match', () => {
    const voices = [
      makeVoice('Google US English', 'en-US', false),
      makeVoice('Samantha', 'en-US', true),
    ];
    expect(pickBestVoice(voices, 'en-US')?.name).toBe('Samantha');

    const networkOnly = [
      makeVoice('Google US English', 'en-US', false),
      makeVoice('Other EN', 'en-GB', false),
    ];
    expect(pickBestVoice(networkOnly, 'en-US')?.name).toBe('Google US English');
  });

  it('skips speechSynthesis.cancel() when idle (neither speaking nor pending)', async () => {
    const player = new WebPlayer();
    await player.speakText('Hello there', 'en-US', { rate: 1.0 });

    expect(cancelSpy).not.toHaveBeenCalled();
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(sourceStartSpy).not.toHaveBeenCalled();
  });

  it('cancels and waits cooldown before speaking when previous speech is active', async () => {
    const player = new WebPlayer();
    fakeSynth.speaking = true;

    const promise = player.speakText('Next line', 'en-US', { rate: 1.0 });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(79);
    expect(speakSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });

  it('runs AudioContext pre-warm before speaking when enabled and aborts cleanly on stop()', async () => {
    const player = new WebPlayer();
    player.setBrowserTtsPrewarm(true);

    const speakPromise = player.speakText('Warm me up', 'en-US', { rate: 1.0 });
    expect(fakeAudioContextCtor).toHaveBeenCalledTimes(1);
    expect(sourceStartSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(199);
    expect(speakSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await speakPromise;
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Abort mid-prewarm via stop()
    speakSpy.mockClear();
    sourceStartSpy.mockClear();
    const abortedPromise = player.speakText('Should abort', 'en-US', { rate: 1.0 });
    expect(sourceStartSpy).toHaveBeenCalledTimes(1);
    sourceStopSpy.mockClear();
    player.stop();
    expect(sourceStopSpy).toHaveBeenCalledTimes(1);
    await abortedPromise;
    expect(speakSpy).not.toHaveBeenCalled();
  });

  it('plays synthesized AI audio via HTMLAudioElement with preservesPitch=true and reuses the element across rates', async () => {
    const createdAudios: Array<{
      preload: string;
      src: string;
      defaultPlaybackRate: number;
      playbackRate: number;
      preservesPitch: boolean;
      currentTime: number;
      onended: (() => void) | null;
      onerror: (() => void) | null;
      onloadedmetadata: (() => void) | null;
      setAttribute: ReturnType<typeof vi.fn>;
      pause: ReturnType<typeof vi.fn>;
      play: ReturnType<typeof vi.fn>;
    }> = [];

    const audioPlaySpy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: (typeof createdAudios)[number]) {
        this.preload = '';
        this.src = '';
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = false;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
        this.onloadedmetadata = null;
        this.setAttribute = vi.fn();
        this.pause = vi.fn();
        this.play = audioPlaySpy;
        createdAudios.push(this);
      })
    );

    const player = new WebPlayer();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const first = player.speakText('Slow AI voice', 'en-US', {
      rate: 0.75,
      onStart,
      onEnd,
    });

    await vi.waitFor(() => {
      expect(onStart).toHaveBeenCalledTimes(1);
    });
    expect(createdAudios).toHaveLength(1);
    const audio = createdAudios[0];
    expect(audio.setAttribute).toHaveBeenCalledWith('playsinline', '');
    expect(audio.preservesPitch).toBe(true);
    expect(audio.defaultPlaybackRate).toBe(0.75);
    expect(audio.playbackRate).toBe(0.75);
    expect(decodeAudioDataSpy).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();

    audio.onended?.();
    await first;
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Next playback at 1.15x reuses the same HTMLAudioElement.
    const secondStart = vi.fn();
    const second = player.speakText('Fast AI voice', 'en-US', {
      rate: 1.15,
      onStart: secondStart,
    });
    await vi.waitFor(() => {
      expect(secondStart).toHaveBeenCalledTimes(1);
    });
    expect(createdAudios).toHaveLength(1);
    expect(audio.preservesPitch).toBe(true);
    expect(audio.defaultPlaybackRate).toBe(1.15);
    expect(audio.playbackRate).toBe(1.15);
    audio.onended?.();
    await second;

    // Direct play() without rate resets playbackRate back to 1.0 on the reused element.
    const thirdStart = vi.fn();
    const third = player.play({ base64: 'UklGRg==', mimeType: 'audio/wav' }, { onStart: thirdStart });
    await vi.waitFor(() => {
      expect(thirdStart).toHaveBeenCalledTimes(1);
    });
    expect(createdAudios).toHaveLength(1);
    expect(audio.preservesPitch).toBe(true);
    expect(audio.defaultPlaybackRate).toBe(1.0);
    expect(audio.playbackRate).toBe(1.0);
    audio.onended?.();
    await third;
  });

  it('unlock() primes the reusable HTMLAudioElement with silent WAV and reuses it on speakText()', async () => {
    const createdAudios: Array<{
      preload: string;
      src: string;
      defaultPlaybackRate: number;
      playbackRate: number;
      preservesPitch: boolean;
      currentTime: number;
      onended: (() => void) | null;
      onerror: (() => void) | null;
      onloadedmetadata: (() => void) | null;
      setAttribute: ReturnType<typeof vi.fn>;
      pause: ReturnType<typeof vi.fn>;
      play: ReturnType<typeof vi.fn>;
    }> = [];
    const audioPlaySpy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: (typeof createdAudios)[number]) {
        this.preload = '';
        this.src = '';
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = false;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
        this.onloadedmetadata = null;
        this.setAttribute = vi.fn();
        this.pause = vi.fn();
        this.play = audioPlaySpy;
        createdAudios.push(this);
      })
    );

    const player = new WebPlayer();
    player.unlock();
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].preload).toBe('auto');
    expect(createdAudios[0].src.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(audioPlaySpy).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));
    const onStart = vi.fn();
    const promise = player.speakText('After unlock', 'en-US', { rate: 0.9, onStart });
    await vi.waitFor(() => {
      expect(onStart).toHaveBeenCalledTimes(1);
    });
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].preservesPitch).toBe(true);
    expect(createdAudios[0].playbackRate).toBe(0.9);
    createdAudios[0].onended?.();
    await promise;
  });

  it('stop() interrupts HTMLAudioElement playback cleanly without falling back', async () => {
    const audioRef: {
      current: {
        preload: string;
        src: string;
        defaultPlaybackRate: number;
        playbackRate: number;
        preservesPitch: boolean;
        currentTime: number;
        onended: (() => void) | null;
        onerror: (() => void) | null;
        onloadedmetadata: (() => void) | null;
        setAttribute: ReturnType<typeof vi.fn>;
        pause: ReturnType<typeof vi.fn>;
        play: ReturnType<typeof vi.fn>;
      } | null;
    } = { current: null };
    const audioPlaySpy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: NonNullable<typeof audioRef.current>) {
        this.preload = '';
        this.src = '';
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = false;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
        this.onloadedmetadata = null;
        this.setAttribute = vi.fn();
        this.pause = vi.fn();
        this.play = audioPlaySpy;
        audioRef.current = this;
      })
    );

    const player = new WebPlayer();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const promise = player.speakText('Interrupt me', 'en-US', {
      rate: 0.95,
      onStart,
      onEnd,
    });

    await vi.waitFor(() => {
      expect(onStart).toHaveBeenCalledTimes(1);
    });

    player.stop();
    await promise;

    expect(audioRef.current?.pause).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(decodeAudioDataSpy).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();
  });

  it('falls back to AudioContext when HTMLAudioElement play() rejects with NotAllowedError', async () => {
    const audioPlaySpy = vi
      .fn()
      .mockRejectedValue(new DOMException('User gesture required', 'NotAllowedError'));
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: Record<string, unknown>) {
        this.preload = '';
        this.src = '';
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = false;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
        this.onloadedmetadata = null;
        this.setAttribute = vi.fn();
        this.pause = vi.fn();
        this.play = audioPlaySpy;
      })
    );

    const player = new WebPlayer();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const promise = player.speakText('AudioContext fallback', 'en-US', {
      rate: 0.75,
      onStart,
      onEnd,
    });

    await vi.waitFor(() => {
      expect(sourceStartSpy).toHaveBeenCalledTimes(1);
    });
    expect(audioPlaySpy).toHaveBeenCalled();
    expect(decodeAudioDataSpy).toHaveBeenCalledTimes(1);
    expect(createdSources[0]?.playbackRate.value).toBe(0.75);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(speakSpy).not.toHaveBeenCalled();

    createdSources[0]?.onended?.();
    await promise;
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('falls back to speechSynthesis when HTMLAudioElement and AudioContext both fail', async () => {
    decodeAudioDataSpy.mockRejectedValueOnce(new Error('Decode failed'));
    const audioPlaySpy = vi
      .fn()
      .mockRejectedValue(new DOMException('User gesture required', 'NotAllowedError'));
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: Record<string, unknown>) {
        this.preload = '';
        this.src = '';
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = false;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
        this.onloadedmetadata = null;
        this.setAttribute = vi.fn();
        this.pause = vi.fn();
        this.play = audioPlaySpy;
      })
    );

    const player = new WebPlayer();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));

    await player.speakText('Fallback please', 'en-US', { rate: 1.0 });

    expect(audioPlaySpy).toHaveBeenCalled();
    expect(decodeAudioDataSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Also verify suspended AudioContext times out after 250ms and falls back to speechSynthesis.
    speakSpy.mockClear();
    decodeAudioDataSpy.mockClear();
    fakeAudioContextCtor.mockImplementationOnce(function SuspendedAudioContext(
      this: Record<string, unknown>
    ) {
      this.sampleRate = 24000;
      this.state = 'suspended';
      this.destination = {};
      this.resume = vi.fn(() => new Promise<void>(() => {}));
      this.decodeAudioData = decodeAudioDataSpy;
    });
    const suspendedPlayer = new WebPlayer();
    suspendedPlayer.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));
    const suspendedPromise = suspendedPlayer.speakText('Suspended fallback', 'en-US', {
      rate: 1.0,
    });
    await vi.advanceTimersByTimeAsync(250);
    await suspendedPromise;
    expect(decodeAudioDataSpy).not.toHaveBeenCalled();
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });
});

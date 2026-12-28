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

  it('plays synthesized AI audio through AudioContext with playbackRate applied', async () => {
    const player = new WebPlayer();
    player.setExternalSynthesizer(async () => ({
      base64: 'UklGRg==',
      mimeType: 'audio/wav',
    }));

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const promise = player.speakText('Hello AI voice', 'en-US', {
      rate: 0.75,
      onStart,
      onEnd,
    });

    await vi.waitFor(() => {
      expect(sourceStartSpy).toHaveBeenCalledTimes(1);
    });
    expect(decodeAudioDataSpy).toHaveBeenCalledTimes(1);
    expect(createdSources[0]?.playbackRate.value).toBe(0.75);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();

    createdSources[0]?.onended?.();
    await promise;
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(speakSpy).not.toHaveBeenCalled();
  });

  it('falls back to speechSynthesis when decodeAudioData and Audio.play() fail with NotAllowedError', async () => {
    decodeAudioDataSpy.mockRejectedValueOnce(new Error('Decode failed'));
    const audioPlaySpy = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('User gesture required', 'NotAllowedError'));
    vi.stubGlobal(
      'Audio',
      vi.fn(function FakeAudio(this: Record<string, unknown>) {
        this.playbackRate = 1;
        this.currentTime = 0;
        this.onended = null;
        this.onerror = null;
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

    expect(decodeAudioDataSpy).toHaveBeenCalledTimes(1);
    expect(audioPlaySpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });
});

import { normalizeAudioMimeType } from '../../core/gemini/client';
import {
  AudioRecorderError,
  type AudioRecorder,
  type RecordedAudio,
} from '../../ports/AudioRecorder';

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

const MIN_DURATION_MS = 250;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio blob'));
    reader.readAsDataURL(blob);
  });
}

export class WebRecorder implements AudioRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private rafId: number | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private recording = false;

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  isRecording(): boolean {
    return this.recording;
  }

  async start(onLevel?: (level: number) => void): Promise<void> {
    if (!this.isSupported()) {
      throw new AudioRecorderError(
        'NOT_SUPPORTED',
        'このブラウザは音声録音に対応していません。キーボード入力をご利用ください。'
      );
    }

    if (this.recording) {
      await this.cancel();
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new AudioRecorderError(
          'PERMISSION_DENIED',
          'マイクの使用が許可されていません。ブラウザの設定でマイクを許可してください。'
        );
      }
      throw new AudioRecorderError(
        'RECORDING_FAILED',
        'マイクを開始できませんでした。別の入力方法をお試しください。'
      );
    }

    this.stream = stream;
    this.chunks = [];

    const preferredMime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
    } catch {
      this.cleanupTracks();
      throw new AudioRecorderError(
        'RECORDING_FAILED',
        '音声レコーダーの初期化に失敗しました。'
      );
    }

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.mediaRecorder = recorder;
    this.startedAt = Date.now();
    this.recording = true;
    recorder.start(100);

    if (onLevel) {
      this.startMeter(stream, onLevel);
    }
  }

  async stop(): Promise<RecordedAudio> {
    const recorder = this.mediaRecorder;
    if (!recorder || !this.recording) {
      throw new AudioRecorderError('RECORDING_FAILED', '録音が開始されていません。');
    }

    const durationMs = Date.now() - this.startedAt;
    const rawMime = recorder.mimeType || this.chunks[0]?.type || 'audio/webm';

    const blob = await new Promise<Blob>((resolve, reject) => {
      const finalize = () => {
        const merged = new Blob(this.chunks, { type: rawMime });
        resolve(merged);
      };
      recorder.onstop = finalize;
      recorder.onerror = () => reject(new Error('MediaRecorder stop error'));

      if (recorder.state === 'inactive') {
        finalize();
      } else {
        try {
          recorder.stop();
        } catch (err) {
          reject(err);
        }
      }
    }).catch(() => {
      this.cleanup();
      throw new AudioRecorderError('RECORDING_FAILED', '録音の保存に失敗しました。');
    });

    this.cleanup();

    if (durationMs < MIN_DURATION_MS || blob.size === 0) {
      throw new AudioRecorderError(
        'TOO_SHORT',
        '録音が短すぎました。ボタンを押したまま少し長めに話してみてください。'
      );
    }

    const base64 = await blobToBase64(blob);
    return {
      base64,
      mimeType: normalizeAudioMimeType(blob.type || rawMime),
      durationMs,
    };
  }

  async cancel(): Promise<void> {
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => resolve();
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      });
    }
    this.cleanup();
  }

  private startMeter(stream: MediaStream, onLevel: (level: number) => void): void {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      this.audioContext = ctx;

      const tick = () => {
        if (!this.recording) return;
        analyser.getByteTimeDomainData(buffer);
        let sumSquares = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const normalized = (buffer[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / buffer.length);
        onLevel(Math.min(1, rms * 3.8));
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    } catch {
      // Meter is purely visual enhancement; ignore if AudioContext is restricted.
    }
  }

  private cleanupTracks(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  private cleanup(): void {
    this.recording = false;
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioContext) {
      void this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.cleanupTracks();
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

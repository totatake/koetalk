export type RecordedAudio = {
  base64: string;
  mimeType: string;
  durationMs: number;
  transcript?: string;
};

export type RecorderErrorCode =
  | 'NOT_SUPPORTED'
  | 'PERMISSION_DENIED'
  | 'TOO_SHORT'
  | 'RECORDING_FAILED';

export class AudioRecorderError extends Error {
  readonly code: RecorderErrorCode;

  constructor(code: RecorderErrorCode, message: string) {
    super(message);
    this.name = 'AudioRecorderError';
    this.code = code;
  }
}

export interface AudioRecorder {
  isSupported(): boolean;
  start(onLevel?: (level: number) => void): Promise<void>;
  stop(): Promise<RecordedAudio>;
  cancel(): Promise<void>;
  isRecording(): boolean;
}

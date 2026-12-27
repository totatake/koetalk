export type SpeakOptions = {
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
};

export type PlayableAudio = {
  base64: string;
  mimeType: string;
};

export type PlayOptions = {
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
};

export interface AudioPlayer {
  play(audioData: PlayableAudio, options?: PlayOptions): Promise<void>;
  speakText(
    text: string,
    lang: 'en-US' | 'ja-JP',
    options?: SpeakOptions
  ): Promise<void>;
  stop(): void;
  isSpeaking(): boolean;
  unlock?(): void;
}

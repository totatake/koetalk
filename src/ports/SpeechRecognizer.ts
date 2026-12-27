export interface SpeechRecognizer {
  isSupported(): boolean;
  start(lang?: string): Promise<string>;
  stop(): void;
  cancel(): void;
}

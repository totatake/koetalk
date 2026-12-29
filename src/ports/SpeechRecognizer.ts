export interface SpeechRecognizer {
  isSupported(): boolean;
  start(lang?: string, options?: { continuous?: boolean }): Promise<string>;
  stop(): void;
  cancel(): void;
}

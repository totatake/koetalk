export type LocalAiAvailability = 'ready' | 'downloadable' | 'downloading' | 'unavailable';

export type LocalAiStatus = {
  availability: LocalAiAvailability;
  engineName: string;
  detailJa: string;
  supportsSpeechRecognition: boolean;
  supportsWebGpu: boolean;
};

export interface LocalAiRuntime {
  getStatus(): Promise<LocalAiStatus>;
  prepare?(onProgress?: (pct: number) => void): Promise<void>;
  prompt(systemInstruction: string, userPrompt: string): Promise<string>;
}

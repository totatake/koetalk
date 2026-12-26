export const GEMINI_TURN_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    mode: {
      type: 'STRING',
      enum: ['roleplay', 'coach'],
      description:
        'Use "coach" when the user speaks or types in Japanese asking for help expressing something; use "roleplay" when the user communicates in English or successfully completes a coach repeat.',
    },
    detectedLanguage: {
      type: 'STRING',
      enum: ['en', 'ja', 'mixed'],
      description: 'Detected language of the latest user utterance.',
    },
    userTranscript: {
      type: 'STRING',
      description: 'Accurate transcription of what the user said in the audio or text.',
    },
    aiMessage: {
      type: 'STRING',
      description:
        'In roleplay mode, the character reply in 1-2 short natural English sentences. In coach mode, a brief warm encouragement in Japanese inviting the learner to repeat one option.',
    },
    japaneseTranslation: {
      type: 'STRING',
      description: 'Natural Japanese translation of aiMessage (or summary if aiMessage is already Japanese).',
    },
    suggestedResponses: {
      type: 'ARRAY',
      description: 'Three short, natural reply hints the learner can tap to listen and imitate next.',
      items: {
        type: 'OBJECT',
        properties: {
          english: {
            type: 'STRING',
            description: 'Short natural English reply.',
          },
          japanese: {
            type: 'STRING',
            description: 'Natural Japanese meaning of the reply.',
          },
        },
        required: ['english', 'japanese'],
      },
    },
    coachAdvice: {
      type: 'OBJECT',
      nullable: true,
      description: 'Populated only when mode is "coach"; null otherwise.',
      properties: {
        simpleOption: {
          type: 'OBJECT',
          properties: {
            english: { type: 'STRING', description: 'Easy, beginner-friendly English phrase.' },
            japaneseNote: { type: 'STRING', description: 'Short Japanese nuance or usage note.' },
          },
          required: ['english', 'japaneseNote'],
        },
        naturalOption: {
          type: 'OBJECT',
          properties: {
            english: { type: 'STRING', description: 'Natural, native-sounding English phrase.' },
            japaneseNote: { type: 'STRING', description: 'Short Japanese nuance or usage note.' },
          },
          required: ['english', 'japaneseNote'],
        },
        explanation: {
          type: 'STRING',
          description: 'Concise, encouraging Japanese explanation comparing the two options.',
        },
        repeatPrompt: {
          type: 'STRING',
          description: 'Short Japanese prompt asking the learner to say one of the English options aloud.',
        },
      },
      required: ['simpleOption', 'naturalOption', 'explanation', 'repeatPrompt'],
    },
    grammarFeedback: {
      type: 'OBJECT',
      nullable: true,
      description:
        'Populated when the user spoke English; null when the user asked for Japanese help in coach mode.',
      properties: {
        original: { type: 'STRING', description: 'What the user actually said.' },
        corrected: { type: 'STRING', description: 'Grammatically accurate version of the user utterance.' },
        naturalAlternative: {
          type: 'STRING',
          description: 'A more natural spoken English alternative.',
        },
        explanationJa: {
          type: 'STRING',
          description: 'Brief, kind Japanese explanation of why the suggestion sounds good.',
        },
        isGreat: {
          type: 'BOOLEAN',
          description: 'True when the user English is already clear and natural.',
        },
      },
      required: ['original', 'corrected', 'naturalAlternative', 'explanationJa', 'isGreat'],
    },
    extractedPhrase: {
      type: 'OBJECT',
      nullable: true,
      description:
        'Phrase worth saving to the phrasebook when the user needed Japanese help or made a notable phrasing mistake; null otherwise.',
      properties: {
        english: { type: 'STRING', description: 'Natural target English phrase to memorize.' },
        japanese: { type: 'STRING', description: 'Japanese meaning of the phrase.' },
        simpleAlternative: {
          type: 'STRING',
          nullable: true,
          description: 'Optional simpler English alternative.',
        },
        nuanceNote: {
          type: 'STRING',
          description: 'Short Japanese tip to recall when speaking next time.',
        },
      },
      required: ['english', 'japanese', 'nuanceNote'],
    },
    coachRepeatPassed: {
      type: 'BOOLEAN',
      description:
        'True when the user was in coach mode and just repeated the target English phrase well enough to resume the roleplay.',
    },
  },
  required: [
    'mode',
    'detectedLanguage',
    'userTranscript',
    'aiMessage',
    'japaneseTranslation',
    'suggestedResponses',
    'coachAdvice',
    'grammarFeedback',
    'extractedPhrase',
    'coachRepeatPassed',
  ],
} as const;

export const REVIEW_EVAL_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    passed: {
      type: 'BOOLEAN',
      description: 'True if the learner conveyed the target meaning clearly in English.',
    },
    userTranscript: {
      type: 'STRING',
      description: 'Accurate transcription of what the learner said or typed.',
    },
    feedbackJa: {
      type: 'STRING',
      description: 'Warm, concise Japanese feedback encouraging the learner.',
    },
    naturalExample: {
      type: 'STRING',
      description: 'One natural English sentence matching the prompt meaning.',
    },
  },
  required: ['passed', 'userTranscript', 'feedbackJa', 'naturalExample'],
} as const;

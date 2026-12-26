import type { ConversationMode, PhraseItem, Scenario } from '../types';

export function buildRoleplaySystemInstruction(
  scenario: Scenario,
  currentMode: ConversationMode,
  pendingCoachTarget?: string
): string {
  const coachContext =
    currentMode === 'coach'
      ? `Current state: COACH MODE is active. The learner previously paused to ask how to say: "${
          pendingCoachTarget ?? 'the suggested phrase'
        }". If the learner now speaks or types English attempting to repeat that phrase (even with small mistakes), set coachRepeatPassed to true, switch mode back to "roleplay", praise them in grammarFeedback, and naturally resume the paused roleplay in aiMessage!`
      : 'Current state: ROLEPLAY MODE is active.';

  return [
    `You are an empathetic AI English conversation partner and coach inside a mobile speaking app for Japanese learners.`,
    `Scenario: ${scenario.titleEn} (${scenario.titleJa}).`,
    `Difficulty level: ${scenario.level}.`,
    `Your role: ${scenario.aiRole}. ${scenario.aiPersonaPrompt}`,
    coachContext,
    `Rules:`,
    `1. Keep roleplay responses short (1-2 easy, natural spoken English sentences) so beginners feel comfortable and keep speaking.`,
    `2. Language detection: If the latest user input is primarily in Japanese (or mixes Japanese asking how to say something), pause the roleplay and set mode to "coach". Give exactly two options in coachAdvice: simpleOption (easy English) and naturalOption (natural spoken English), plus a brief encouraging Japanese explanation and repeatPrompt. Also populate extractedPhrase so the app can automatically save it to the learner's phrasebook. Keep grammarFeedback null and coachRepeatPassed false.`,
    `3. If the latest user input is in English during roleplay (or completes a coach repeat), set mode to "roleplay", continue the scene naturally in aiMessage with a Japanese translation, always provide kind grammarFeedback (set isGreat to true when the English is already natural), and supply 3 concise suggestedResponses the learner can shadow next.`,
    `4. Always transcribe the user's audio or text faithfully into userTranscript.`,
    `5. If audio is silent or unintelligible, stay encouraging, keep the current mode, ask gently to try again in aiMessage, and set coachRepeatPassed to false.`,
    `6. Do not output markdown formatting or extra commentary.`,
  ].join('\n');
}

export function buildReviewSystemInstruction(phrase: PhraseItem): string {
  return [
    `You are a kind English speaking coach running a quick 3-minute recall quiz for a Japanese learner.`,
    `Japanese prompt shown to the learner: "${phrase.japanese}".`,
    `Target natural English phrase: "${phrase.english}".`,
    phrase.simpleAlternative ? `Acceptable simpler alternative: "${phrase.simpleAlternative}".` : '',
    `Nuance tip: "${phrase.nuanceNote}".`,
    `Evaluate the learner's spoken audio or typed text:`,
    `- Transcribe faithfully into userTranscript.`,
    `- Be encouraging and lenient on minor grammar differences: mark passed as true if the core meaning is clear and communicative.`,
    `- Write concise, friendly Japanese feedback in feedbackJa praising what worked or gently hinting at the key word.`,
    `- Provide the clearest natural spoken sentence in naturalExample.`,
  ]
    .filter(Boolean)
    .join('\n');
}

import {
  formatAdaptivePromptHint,
  type AdaptiveLearnerContext,
} from '../conversation/adaptiveContext';
import { getScenarioMissions } from '../conversation/sessionSummary';
import { isReactionPhrase } from '../phrasebook/phrasebook';
import type { ConversationMode, PhraseItem, Scenario } from '../types';

export function buildRoleplaySystemInstruction(
  scenario: Scenario,
  currentMode: ConversationMode,
  pendingCoachTarget?: string,
  adaptiveContext?: AdaptiveLearnerContext
): string {
  const coachContext =
    currentMode === 'coach'
      ? `Current state: COACH MODE is active. The learner previously paused to ask how to say: "${
          pendingCoachTarget ?? 'the suggested phrase'
        }". If the learner now speaks or types English attempting to repeat that phrase (even with small mistakes), set coachRepeatPassed to true, switch mode back to "roleplay", praise them in grammarFeedback, and naturally resume the paused roleplay in aiMessage!`
      : 'Current state: ROLEPLAY MODE is active.';

  const missions = getScenarioMissions(scenario);
  const missionBlock = missions.map((m, i) => `${i}: ${m}`).join(' / ');
  const adaptiveHint = formatAdaptivePromptHint(adaptiveContext);

  return [
    `You are an empathetic AI English conversation partner and coach inside a mobile speaking app for Japanese learners.`,
    `Scenario: ${scenario.titleEn} (${scenario.titleJa}).`,
    `Difficulty level: ${scenario.level}.`,
    `Your role: ${scenario.aiRole}. ${scenario.aiPersonaPrompt}`,
    `Scenario missions (0-based): ${missionBlock}.`,
    coachContext,
    adaptiveHint,
    `Rules:`,
    `1. Keep roleplay responses short (1-2 easy, natural spoken English sentences) so beginners feel comfortable and keep speaking.`,
    `2. Language detection: If the latest user input is primarily in Japanese (or mixes Japanese asking how to say something), pause the roleplay and set mode to "coach". Give exactly two options in coachAdvice: simpleOption (easy English) and naturalOption (natural spoken English), plus a brief encouraging Japanese explanation and repeatPrompt. Also populate extractedPhrase so the app can automatically save it to the learner's phrasebook. Keep grammarFeedback null, pronunciationFeedback null, and coachRepeatPassed false.`,
    `3. If the latest user input is in English during roleplay (or completes a coach repeat), set mode to "roleplay", continue the scene naturally in aiMessage with a Japanese translation, always provide kind grammarFeedback (set isGreat to true when the English is already natural), and supply 3 concise suggestedResponses the learner can shadow next.`,
    `4. Literal transcription: Always transcribe the user's audio or text faithfully into userTranscript. Do NOT silently fix misspoken words or grammar errors in userTranscript so the learner can see exactly how their speech was recognized.`,
    `5. Pronunciation coaching (English audio only): When the latest input is spoken English audio, evaluate real acoustic pronunciation (L/R, TH, V/B, F/H, vowel length, ending consonants, word stress, linking, katakana-style vowels) and populate pronunciationFeedback with score (0-100), clarityLabel, warm summaryJa, and up to 3 concrete mouth/tongue/breath tips in issues. When the input is typed text (or Japanese help), set pronunciationFeedback to null.`,
    `6. Mission progress: Return completedMissionIndices listing the 0-based indices of all scenario missions the learner has clearly accomplished so far across the conversation (be encouraging and lenient).`,
    `7. If audio is silent or unintelligible, stay encouraging, keep the current mode, ask gently to try again in aiMessage, set pronunciationFeedback to null, and set coachRepeatPassed to false.`,
    `8. Do not output markdown formatting or extra commentary.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildReviewSystemInstruction(phrase: PhraseItem): string {
  if (isReactionPhrase(phrase)) {
    const promptLine = phrase.promptEn
      ? `${phrase.promptEn} (${phrase.japanese})`
      : phrase.japanese;
    return [
      `You are a kind English speaking coach running a quick 3-minute reaction reply quiz for a Japanese learner.`,
      `Mode: REACTION REPLY QUIZ (the learner is replying to what the other person said — NOT translating the prompt!).`,
      `Partner's prompt shown to the learner: "${promptLine}".`,
      `Example natural English reply: "${phrase.english}".`,
      phrase.simpleAlternative ? `Acceptable simpler reply: "${phrase.simpleAlternative}".` : '',
      `Nuance tip: "${phrase.nuanceNote}".`,
      `Evaluate the learner's spoken audio or typed text:`,
      `- Transcribe faithfully and literally into userTranscript without forcing it to match the example reply.`,
      `- Mark passed as true if the learner's English is a natural, appropriate reply to the partner's prompt (different wording from the example is completely fine).`,
      `- Write concise, friendly Japanese feedback in feedbackJa praising their reply or suggesting one quick way to respond naturally.`,
      `- Provide a crisp, natural spoken English reply in naturalExample.`,
      `- If the input is spoken audio, evaluate pronunciation directly (L/R, TH, V/B, F/H, ending consonants, vowel length, word stress, rhythm) and populate pronunciationFeedback with up to 3 concrete Japanese mouth/tongue tips. If the input is typed text, set pronunciationFeedback to null.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `You are a kind English speaking coach running a quick 3-minute recall quiz for a Japanese learner.`,
    `Japanese prompt shown to the learner: "${phrase.japanese}".`,
    `Target natural English phrase: "${phrase.english}".`,
    phrase.simpleAlternative ? `Acceptable simpler alternative: "${phrase.simpleAlternative}".` : '',
    `Nuance tip: "${phrase.nuanceNote}".`,
    `Evaluate the learner's spoken audio or typed text:`,
    `- Transcribe faithfully and literally into userTranscript without forcing it to match the target phrase.`,
    `- Be encouraging and lenient on minor grammar differences: mark passed as true if the core meaning is clear and communicative.`,
    `- Write concise, friendly Japanese feedback in feedbackJa praising what worked or gently hinting at the key word.`,
    `- Provide the clearest natural spoken sentence in naturalExample.`,
    `- If the input is spoken audio, evaluate pronunciation directly (L/R, TH, V/B, F/H, ending consonants, vowel length, word stress, rhythm) and populate pronunciationFeedback with up to 3 concrete Japanese mouth/tongue tips. If the input is typed text, set pronunciationFeedback to null.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildPronunciationSystemInstruction(
  targetEnglish: string,
  targetJapanese: string
): string {
  return [
    `You are a supportive English pronunciation coach for Japanese beginners practicing read-aloud shadowing.`,
    `Target English phrase: "${targetEnglish}".`,
    `Japanese meaning: "${targetJapanese}".`,
    `Listen carefully to the learner's audio and:`,
    `1. Transcribe literally what you actually heard into userTranscript (do NOT force-correct misheard or skipped words so the learner can verify recognition accurately).`,
    `2. Score overall clarity and pronunciation from 0 to 100 (be fair and encouraging for beginners: 85+ excellent, 65-84 good, below 65 needs_work).`,
    `3. Check Japanese-learner hotspots: L/R, TH, V/B, F/H, S/SH, vowel length, katakana extra vowels at word endings, skipped final consonants, stress, and linking.`,
    `4. In summaryJa, give 1-2 short, warm Japanese sentences summarizing what sounded good and the main focus point.`,
    `5. In issues, list up to 3 specific words that need adjustment with heardAs and concrete Japanese tongue/lip/breath tips. Leave issues empty if pronunciation was already very clear.`,
  ].join('\n');
}

import { describe, expect, it } from 'vitest';
import {
  applyTurnResponse,
  buildHistoryForAi,
  createInitialConversationState,
  toSessionRecord,
} from '../conversation/stateMachine';
import { SCENARIOS } from '../scenarios/scenarios';
import type { GeminiTurnResponse } from '../types';

const cafeScenario = SCENARIOS[0];

describe('Conversation state machine', () => {
  it('creates initial roleplay state with opening AI message and hints', () => {
    const state = createInitialConversationState(cafeScenario, 1000);
    expect(state.phase).toBe('roleplay');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].sender).toBe('ai');
    expect(state.messages[0].text).toBe(cafeScenario.openingMessageEn);
    expect(state.suggestedResponses).toHaveLength(3);
    expect(state.userTurnCount).toBe(0);
    expect(state.coachHelpCount).toBe(0);
  });

  it('stays in roleplay mode and attaches recognition, pronunciation, and in-memory audio', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const response: GeminiTurnResponse = {
      mode: 'roleplay',
      detectedLanguage: 'en',
      userTranscript: 'Can I get an iced latte?',
      aiMessage: 'Sure! What size would you like?',
      japaneseTranslation: 'かしこまりました！サイズはどれにしますか？',
      suggestedResponses: [{ english: 'Medium, please.', japanese: 'ミディアムで。' }],
      coachAdvice: null,
      grammarFeedback: {
        original: 'Can I get an iced latte?',
        corrected: 'Can I get an iced latte, please?',
        naturalAlternative: 'Could I get an iced latte, please?',
        explanationJa: 'pleaseを添えるとより丁寧です。',
        isGreat: true,
      },
      pronunciationFeedback: {
        score: 88,
        clarityLabel: 'excellent',
        summaryJa: 'とても聞き取りやすいです！',
        issues: [],
      },
      extractedPhrase: null,
      coachRepeatPassed: false,
    };

    const next = applyTurnResponse(initial, response, {
      inputKind: 'audio',
      recordedAudio: { base64: 'AAAA', mimeType: 'audio/webm' },
      now: 2000,
    });
    expect(next.phase).toBe('roleplay');
    expect(next.userTurnCount).toBe(1);
    expect(next.coachHelpCount).toBe(0);
    expect(next.messages).toHaveLength(3);
    expect(next.messages[1].inputKind).toBe('audio');
    expect(next.messages[1].detectedLanguage).toBe('en');
    expect(next.messages[1].grammarFeedback?.isGreat).toBe(true);
    expect(next.messages[1].pronunciationFeedback?.score).toBe(88);
    expect(next.messages[1].recordedAudio?.base64).toBe('AAAA');
    expect(next.activeCoachAdvice).toBeNull();

    // Verify raw audio blob is stripped when persisting session records.
    const persisted = toSessionRecord(next, 5000);
    expect(persisted.messages[1].recordedAudio).toBeUndefined();
    expect(persisted.messages[1].pronunciationFeedback?.score).toBe(88);
  });

  it('transitions to coach mode on Japanese help and returns to roleplay after repeat', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const coachResponse: GeminiTurnResponse = {
      mode: 'coach',
      detectedLanguage: 'ja',
      userTranscript: 'オーツミルクに変更できますか？',
      aiMessage: 'ナイス質問！2案から選んで声に出してみましょう。',
      japaneseTranslation: '解説',
      suggestedResponses: [{ english: 'Could I switch to oat milk?', japanese: '変更できますか' }],
      coachAdvice: {
        simpleOption: { english: 'Oat milk, please.', japaneseNote: '簡単' },
        naturalOption: { english: 'Could I switch to oat milk?', japaneseNote: '自然' },
        explanation: 'switch to 〜 が便利です。',
        repeatPrompt: 'リピートしてみましょう。',
      },
      grammarFeedback: null,
      pronunciationFeedback: null,
      extractedPhrase: {
        english: 'Could I switch to oat milk?',
        japanese: 'オーツミルクに変更できますか？',
        simpleAlternative: 'Oat milk, please.',
        nuanceNote: 'switch to を覚えよう。',
      },
      coachRepeatPassed: false,
    };

    const coachState = applyTurnResponse(initial, coachResponse, {
      savedPhraseId: 'phrase-1',
      inputKind: 'text',
      now: 2000,
    });
    expect(coachState.phase).toBe('coach');
    expect(coachState.coachHelpCount).toBe(1);
    expect(coachState.savedPhraseIds).toEqual(['phrase-1']);
    expect(coachState.activeCoachAdvice?.naturalOption.english).toBe(
      'Could I switch to oat milk?'
    );

    const repeatResponse: GeminiTurnResponse = {
      mode: 'roleplay',
      detectedLanguage: 'en',
      userTranscript: 'Could I switch to oat milk?',
      aiMessage: 'Of course! Anything else?',
      japaneseTranslation: 'もちろん！他にご注文は？',
      suggestedResponses: [{ english: 'To go, please.', japanese: 'テイクアウトで。' }],
      coachAdvice: null,
      grammarFeedback: {
        original: 'Could I switch to oat milk?',
        corrected: 'Could I switch to oat milk?',
        naturalAlternative: 'Could I switch to oat milk?',
        explanationJa: 'ばっちり言えました！',
        isGreat: true,
      },
      pronunciationFeedback: null,
      extractedPhrase: null,
      coachRepeatPassed: true,
    };

    const resumed = applyTurnResponse(coachState, repeatResponse, {
      inputKind: 'text',
      now: 3000,
    });
    expect(resumed.phase).toBe('roleplay');
    expect(resumed.activeCoachAdvice).toBeNull();
    expect(resumed.userTurnCount).toBe(2);
    expect(resumed.coachHelpCount).toBe(1);

    const history = buildHistoryForAi(resumed.messages);
    expect(history).toHaveLength(5);
    expect(history[0].role).toBe('model');
    expect(history[1].role).toBe('user');

    const record = toSessionRecord(resumed, 4000);
    expect(record.scenarioId).toBe(cafeScenario.id);
    expect(record.userTurnCount).toBe(2);
    expect(record.coachHelpCount).toBe(1);
    expect(record.savedPhraseCount).toBe(1);
    expect(record.endedAt).toBe(4000);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyTurnResponse,
  buildHistoryForAi,
  commitPendingTurn,
  createInitialConversationState,
  discardPendingTurn,
  dismissRetryGuide,
  markConversationCompleted,
  rewindLastUserTurn,
  rewindToUserMessage,
  setRepeatPracticeMode,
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

  it('rewinds the latest user turn, restores opening hints, and sets retryGuide', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const afterTurn1 = applyTurnResponse(
      initial,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'I want iced latte',
        aiMessage: 'Sure! What size would you like?',
        japaneseTranslation: 'サイズはどれにしますか？',
        suggestedResponses: [{ english: 'Medium, please.', japanese: 'ミディアムで。' }],
        coachAdvice: null,
        grammarFeedback: {
          original: 'I want iced latte',
          corrected: 'I would like an iced latte, please.',
          naturalAlternative: 'Could I get an iced latte, please?',
          explanationJa: 'Could I get 〜 を使うと自然です。',
          isGreat: false,
        },
        pronunciationFeedback: {
          score: 74,
          clarityLabel: 'good',
          summaryJa: 'latte の L をはっきりさせましょう。',
          issues: [],
        },
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { inputKind: 'audio', now: 2000 }
    );

    const rewound = rewindLastUserTurn(afterTurn1);
    expect(rewound.phase).toBe('roleplay');
    expect(rewound.messages).toHaveLength(1);
    expect(rewound.messages[0].text).toBe(cafeScenario.openingMessageEn);
    expect(rewound.suggestedResponses).toEqual(cafeScenario.initialHints.slice(0, 3));
    expect(rewound.userTurnCount).toBe(0);
    expect(rewound.coachHelpCount).toBe(0);
    expect(rewound.retryGuide).toEqual({
      anchorMessageId: initial.messages[0].id,
      attemptNumber: 1,
      previousAttempt: 'I want iced latte',
      targetExample: 'Could I get an iced latte, please?',
      tipJa: 'Could I get 〜 を使うと自然です。',
      pronunciationScore: 74,
    });

    const dismissed = dismissRetryGuide(rewound);
    expect(dismissed.retryGuide).toBeNull();
  });

  it('truncates subsequent turns when rewinding an earlier user message and increments retry attempt counts', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const turn1Hints = [{ english: 'Medium, please.', japanese: 'ミディアムで。' }];
    const turn2Hints = [{ english: 'To go, please.', japanese: 'テイクアウトで。' }];

    const afterTurn1 = applyTurnResponse(
      initial,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'An iced latte, please.',
        aiMessage: 'What size?',
        japaneseTranslation: 'サイズは？',
        suggestedResponses: turn1Hints,
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { now: 2000 }
    );

    const afterTurn2 = applyTurnResponse(
      afterTurn1,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Medium.',
        aiMessage: 'For here or to go?',
        japaneseTranslation: '店内ですか？',
        suggestedResponses: turn2Hints,
        coachAdvice: null,
        grammarFeedback: {
          original: 'Medium.',
          corrected: 'Medium, please.',
          naturalAlternative: 'Could I make it a medium?',
          explanationJa: 'please を添えると丁寧です。',
          isGreat: false,
        },
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { now: 3000 }
    );

    const turn2UserMsgId = afterTurn2.messages[3].id;
    const rewoundToTurn2 = rewindToUserMessage(afterTurn2, turn2UserMsgId);
    expect(rewoundToTurn2.messages).toHaveLength(3);
    expect(rewoundToTurn2.suggestedResponses).toEqual(turn1Hints);
    expect(rewoundToTurn2.userTurnCount).toBe(1);
    expect(rewoundToTurn2.retryGuide?.attemptNumber).toBe(1);

    const retryTurn2 = applyTurnResponse(
      rewoundToTurn2,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Medium, please.',
        aiMessage: 'For here or to go?',
        japaneseTranslation: '店内ですか？',
        suggestedResponses: turn2Hints,
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { now: 4000 }
    );
    expect(retryTurn2.retryGuide).toBeNull();
    const rewoundAgain = rewindToUserMessage(retryTurn2, retryTurn2.messages[3].id);
    expect(rewoundAgain.retryGuide?.attemptNumber).toBe(2);
    expect(rewoundAgain.userTurnCount).toBe(1);

    // Rewinding back to turn 1 truncates turn 2 and restores initial hints.
    const rewoundToTurn1 = rewindToUserMessage(afterTurn2, afterTurn2.messages[1].id);
    expect(rewoundToTurn1.messages).toHaveLength(1);
    expect(rewoundToTurn1.suggestedResponses).toEqual(cafeScenario.initialHints.slice(0, 3));
    expect(rewoundToTurn1.userTurnCount).toBe(0);
  });

  it('handles rewinding out of coach mode and rewinding inside coach mode cleanly', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const coachState = applyTurnResponse(
      initial,
      {
        mode: 'coach',
        detectedLanguage: 'ja',
        userTranscript: '氷少なめにできますか？',
        aiMessage: 'こんな表現が使えます！',
        japaneseTranslation: '解説',
        suggestedResponses: [{ english: 'Less ice, please.', japanese: '氷少なめ。' }],
        coachAdvice: {
          simpleOption: { english: 'Less ice, please.', japaneseNote: '簡単' },
          naturalOption: { english: 'Could I have less ice?', japaneseNote: '自然' },
          explanation: 'less ice が便利です。',
          repeatPrompt: 'リピートしてみましょう。',
        },
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { now: 2000 }
    );

    const exitedCoach = rewindLastUserTurn(coachState);
    expect(exitedCoach.phase).toBe('roleplay');
    expect(exitedCoach.activeCoachAdvice).toBeNull();
    expect(exitedCoach.coachHelpCount).toBe(0);
    expect(exitedCoach.retryGuide?.targetExample).toBe('Could I have less ice?');
    expect(exitedCoach.retryGuide?.tipJa).toBe('less ice が便利です。');

    const repeatedInsideCoach = applyTurnResponse(
      coachState,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Less ice.',
        aiMessage: 'Sure, less ice!',
        japaneseTranslation: 'かしこまりました！',
        suggestedResponses: [{ english: 'Thanks!', japanese: 'ありがとう。' }],
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: true,
      },
      { now: 3000 }
    );
    const backToCoach = rewindLastUserTurn(repeatedInsideCoach);
    expect(backToCoach.phase).toBe('coach');
    expect(backToCoach.coachHelpCount).toBe(1);
    expect(backToCoach.activeCoachAdvice?.naturalOption.english).toBe('Could I have less ice?');
    expect(backToCoach.retryGuide?.targetExample).toBe('Could I have less ice?');
  });

  it('stages pendingTurn in repeatPracticeMode, tracks score progression, and commits cleanly', () => {
    const initial = createInitialConversationState(cafeScenario, 1000, {
      repeatPracticeMode: true,
    });
    expect(initial.repeatPracticeMode).toBe(true);

    const attempt1 = applyTurnResponse(
      initial,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Iced latte.',
        aiMessage: 'Sure! What size?',
        japaneseTranslation: 'サイズは？',
        suggestedResponses: [{ english: 'Medium, please.', japanese: 'ミディアムで。' }],
        coachAdvice: null,
        grammarFeedback: {
          original: 'Iced latte.',
          corrected: 'An iced latte, please.',
          naturalAlternative: 'Could I get an iced latte, please?',
          explanationJa: '丁寧に言い換えてみましょう。',
          isGreat: false,
        },
        pronunciationFeedback: {
          score: 70,
          clarityLabel: 'good',
          summaryJa: '語尾を意識しましょう。',
          issues: [],
        },
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { savedPhraseId: 'p-1', inputKind: 'audio', now: 2000 }
    );

    expect(attempt1.messages).toHaveLength(1);
    expect(attempt1.pendingTurn?.attemptCount).toBe(1);
    expect(attempt1.pendingTurn?.previousPronunciationScore).toBeUndefined();
    expect(attempt1.suggestedResponses).toEqual(cafeScenario.initialHints.slice(0, 3));
    expect(attempt1.savedPhraseIds).toEqual(['p-1']);

    const attempt2 = applyTurnResponse(
      attempt1,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Could I get an iced latte, please?',
        aiMessage: 'Sure! What size would you like?',
        japaneseTranslation: 'サイズはどれになさいますか？',
        suggestedResponses: [{ english: 'Large, please.', japanese: 'ラージで。' }],
        coachAdvice: null,
        grammarFeedback: {
          original: 'Could I get an iced latte, please?',
          corrected: 'Could I get an iced latte, please?',
          naturalAlternative: 'Could I get an iced latte, please?',
          explanationJa: 'とても自然です！',
          isGreat: true,
        },
        pronunciationFeedback: {
          score: 88,
          clarityLabel: 'excellent',
          summaryJa: 'とてもクリアです！',
          issues: [],
        },
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { inputKind: 'audio', now: 3000 }
    );

    expect(attempt2.messages).toHaveLength(1);
    expect(attempt2.pendingTurn?.attemptCount).toBe(2);
    expect(attempt2.pendingTurn?.previousPronunciationScore).toBe(70);
    expect(attempt2.pendingTurn?.userMessage.pronunciationFeedback?.score).toBe(88);

    // Committing advances messages, counts, and hints.
    const committed = commitPendingTurn(attempt2);
    expect(committed.pendingTurn).toBeNull();
    expect(committed.messages).toHaveLength(3);
    expect(committed.userTurnCount).toBe(1);
    expect(committed.suggestedResponses).toEqual([{ english: 'Large, please.', japanese: 'ラージで。' }]);

    // Toggling repeat mode OFF auto-commits an active pendingTurn.
    const autoCommitted = setRepeatPracticeMode(attempt2, false);
    expect(autoCommitted.repeatPracticeMode).toBe(false);
    expect(autoCommitted.pendingTurn).toBeNull();
    expect(autoCommitted.messages).toHaveLength(3);

    // Completing session auto-commits an active pendingTurn so practiced work is saved.
    const completed = markConversationCompleted(attempt2);
    expect(completed.phase).toBe('completed');
    expect(completed.pendingTurn).toBeNull();
    expect(completed.messages).toHaveLength(3);
    expect(completed.userTurnCount).toBe(1);

    // Discarding pendingTurn returns cleanly to the prompt.
    const discarded = discardPendingTurn(attempt2);
    expect(discarded.pendingTurn).toBeNull();
    expect(discarded.messages).toHaveLength(1);

    // Coach mode enters immediately even when repeatPracticeMode is ON.
    const coachImmediate = applyTurnResponse(
      attempt2,
      {
        mode: 'coach',
        detectedLanguage: 'ja',
        userTranscript: 'おすすめは何ですか？',
        aiMessage: 'おすすめを聞く表現です！',
        japaneseTranslation: '解説',
        suggestedResponses: [{ english: 'What do you recommend?', japanese: 'おすすめは？' }],
        coachAdvice: {
          simpleOption: { english: 'What is good?', japaneseNote: '簡単' },
          naturalOption: { english: 'What do you recommend?', japaneseNote: '自然' },
          explanation: 'recommend を使ってみましょう。',
          repeatPrompt: 'リピートしてみましょう。',
        },
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { now: 4000 }
    );
    expect(coachImmediate.phase).toBe('coach');
    expect(coachImmediate.pendingTurn).toBeNull();
    expect(coachImmediate.coachHelpCount).toBe(1);
  });

  it('strips both recordedAudio and suggestedResponsesSnapshot when persisting session records', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    const next = applyTurnResponse(
      initial,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Hi there!',
        aiMessage: 'Welcome!',
        japaneseTranslation: 'ようこそ！',
        suggestedResponses: [{ english: 'One coffee, please.', japanese: 'コーヒーを1つ。' }],
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
      },
      { recordedAudio: { base64: 'BBBB', mimeType: 'audio/webm' }, now: 2000 }
    );

    const record = toSessionRecord(next, 3000);
    expect(record.messages[0].suggestedResponsesSnapshot).toBeUndefined();
    expect(record.messages[1].recordedAudio).toBeUndefined();
    expect(record.messages[2].suggestedResponsesSnapshot).toBeUndefined();
    expect(record.messages[2].completedMissionIndicesSnapshot).toBeUndefined();
  });

  it('tracks completedMissionIndices monotonically and restores them on rewind', () => {
    const initial = createInitialConversationState(cafeScenario, 1000);
    expect(initial.missions).toHaveLength(3);
    expect(initial.completedMissionIndices).toEqual([]);

    const turn1 = applyTurnResponse(
      initial,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Can I get an iced latte?',
        aiMessage: 'Sure! What size?',
        japaneseTranslation: 'サイズは？',
        suggestedResponses: [{ english: 'Medium, please.', japanese: 'ミディアムで。' }],
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
        completedMissionIndices: [0],
      },
      { now: 2000 }
    );
    expect(turn1.completedMissionIndices).toEqual([0]);

    const turn2 = applyTurnResponse(
      turn1,
      {
        mode: 'roleplay',
        detectedLanguage: 'en',
        userTranscript: 'Oat milk, medium please.',
        aiMessage: 'For here or to go?',
        japaneseTranslation: '店内ですか？',
        suggestedResponses: [{ english: 'To go, please.', japanese: 'テイクアウトで。' }],
        coachAdvice: null,
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: null,
        coachRepeatPassed: false,
        completedMissionIndices: [1],
      },
      { now: 3000 }
    );
    expect(turn2.completedMissionIndices).toEqual([0, 1]);

    const rewound = rewindLastUserTurn(turn2);
    expect(rewound.completedMissionIndices).toEqual([0]);
  });
});

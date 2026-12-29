import { describe, expect, it, vi } from 'vitest';
import { ClaudeClient } from '../ai/claudeClient';
import { LocalAiClient } from '../ai/localAiClient';
import { OpenAiCompatibleClient } from '../ai/openAiClient';
import { GeminiClient } from '../gemini/client';
import { DemoConversationClient } from '../gemini/demoClient';
import {
  buildLocalSentenceExplanation,
  buildLocalSentenceQuestionAnswer,
  buildTutorCacheKey,
  normalizeSentenceExplanation,
  normalizeSentenceQuestionAnswer,
  type SentenceTutorTarget,
} from '../tutor/sentenceTutor';

const SAMPLE_TARGET: SentenceTutorTarget = {
  english: 'Could I switch to oat milk, please?',
  japanese: 'オーツミルクに変更できますか？',
  tipJa: 'switch to 〜 で「〜に変更する」',
  contextJa: 'カフェ注文',
  scenarioTitleJa: 'カフェでカスタマイズ注文',
};

describe('sentenceTutor core helpers', () => {
  it('normalizes cache key regardless of casing and spacing', () => {
    expect(buildTutorCacheKey({ english: '  Could  I   switch to oat milk? ' })).toBe(
      'could i switch to oat milk?'
    );
  });

  it('builds rule-based local explanation with chunks, pattern tip, and casual alternative', () => {
    const res = buildLocalSentenceExplanation(SAMPLE_TARGET);
    expect(res.source).toBe('local');
    expect(res.chunks.length).toBeGreaterThanOrEqual(2);
    expect(res.chunks[0].phrase.toLowerCase()).toBe('could i');
    expect(res.grammarPointsJa.some((g) => g.includes('Could I'))).toBe(true);
    expect(res.grammarPointsJa.some((g) => g.includes('switch to'))).toBe(true);
    expect(res.casualAlternative?.english).toMatch(/^Can I switch to oat milk/i);
  });

  it('handles local Q&A keyword branches cleanly', () => {
    const simpler = buildLocalSentenceQuestionAnswer({
      target: SAMPLE_TARGET,
      question: 'もっと簡単に言うと？',
    });
    expect(simpler.source).toBe('local');
    expect(simpler.suggestedExpression?.english).toMatch(/^Can I/i);

    const politeness = buildLocalSentenceQuestionAnswer({
      target: SAMPLE_TARGET,
      question: '丁寧さの度合いは？',
    });
    expect(politeness.answerJa).toContain('店員さん');

    const grammar = buildLocalSentenceQuestionAnswer({
      target: SAMPLE_TARGET,
      question: 'なぜこの語順になるの？',
    });
    expect(grammar.answerJa).toContain('Could I');

    const other = buildLocalSentenceQuestionAnswer({
      target: SAMPLE_TARGET,
      question: 'oat の発音は？',
    });
    expect(other.answerJa).toContain('ローカル簡易モード');
  });

  it('normalizes valid AI responses and falls back cleanly on malformed payloads', () => {
    const explanation = normalizeSentenceExplanation(
      {
        summaryJa: '丁寧にミルク変更をお願いする一言です。',
        chunks: [
          { phrase: 'Could I', meaningJa: '〜できますか' },
          { phrase: 'switch to oat milk', meaningJa: 'オーツミルクに変える' },
        ],
        grammarPointsJa: ['Could I + 動詞原形 で丁寧な依頼。'],
        nuanceJa: 'カフェやレストランでとても自然です。',
        casualAlternativeEnglish: 'Can I do oat milk instead?',
        casualAlternativeNoteJa: 'より短くカジュアルな注文。',
      },
      SAMPLE_TARGET,
      'ai'
    );
    expect(explanation.source).toBe('ai');
    expect(explanation.casualAlternative?.english).toBe('Can I do oat milk instead?');

    const badExp = normalizeSentenceExplanation(null, SAMPLE_TARGET, 'ai');
    expect(badExp.source).toBe('local');
    expect(badExp.chunks.length).toBeGreaterThanOrEqual(2);

    const qa = normalizeSentenceQuestionAnswer(
      {
        answerJa: 'Can I でも全く問題なく通じます。',
        suggestedEnglish: 'Can I get oat milk instead?',
        suggestedJapanese: '代わりにオーツミルクにできますか？',
        suggestedNoteJa: 'より気軽なカフェ表現。',
      },
      { target: SAMPLE_TARGET, question: 'Can I でもいい？' },
      'ai'
    );
    expect(qa.source).toBe('ai');
    expect(qa.suggestedExpression?.english).toBe('Can I get oat milk instead?');

    const badQa = normalizeSentenceQuestionAnswer(
      { answerJa: '' },
      { target: SAMPLE_TARGET, question: 'もっと簡単に言うと？' },
      'ai'
    );
    expect(badQa.answerJa).toContain('Can I');
    expect(badQa.suggestedExpression).toBeUndefined();
  });
});

describe('multi-provider sentence tutor client wiring', () => {
  const aiExplainPayload = {
    summaryJa: '要約テスト',
    chunks: [{ phrase: 'Could I', meaningJa: '〜できますか' }],
    grammarPointsJa: ['ポイント1'],
    nuanceJa: 'ニュアンス1',
    casualAlternativeEnglish: '',
    casualAlternativeNoteJa: '',
  };

  const aiQaPayload = {
    answerJa: '回答テスト',
    suggestedEnglish: 'Can I try oat milk?',
    suggestedJapanese: 'オーツミルクを試せますか？',
    suggestedNoteJa: 'メモ',
  };

  it('wires GeminiClient explainSentence and askSentenceQuestion', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(aiExplainPayload) }] } }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(aiQaPayload) }] } }],
          }),
          { status: 200 }
        )
      );

    const client = new GeminiClient({
      apiKey: 'AIzaTestKey123456',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const exp = await client.explainSentence({ target: SAMPLE_TARGET });
    expect(exp.source).toBe('ai');
    expect(exp.summaryJa).toBe('要約テスト');

    const qa = await client.askSentenceQuestion({
      target: SAMPLE_TARGET,
      question: 'Can I でもいい？',
      history: [{ question: '前の質問', answerJa: '前の回答' }],
    });
    expect(qa.source).toBe('ai');
    expect(qa.answerJa).toBe('回答テスト');
    expect(qa.suggestedExpression?.english).toBe('Can I try oat milk?');
  });

  it('wires OpenAiCompatibleClient explainSentence and askSentenceQuestion', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(aiExplainPayload) } }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(aiQaPayload) } }],
          }),
          { status: 200 }
        )
      );

    const client = new OpenAiCompatibleClient({
      kind: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test-123',
      model: 'gpt-4o-mini',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const exp = await client.explainSentence({ target: SAMPLE_TARGET });
    expect(exp.source).toBe('ai');
    const qa = await client.askSentenceQuestion({ target: SAMPLE_TARGET, question: 'Can I?' });
    expect(qa.source).toBe('ai');
    expect(qa.suggestedExpression?.english).toBe('Can I try oat milk?');
  });

  it('wires ClaudeClient explainSentence and askSentenceQuestion', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: JSON.stringify(aiExplainPayload) }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: JSON.stringify(aiQaPayload) }],
          }),
          { status: 200 }
        )
      );

    const client = new ClaudeClient({
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-20250514',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const exp = await client.explainSentence({ target: SAMPLE_TARGET });
    expect(exp.source).toBe('ai');
    const qa = await client.askSentenceQuestion({ target: SAMPLE_TARGET, question: 'Can I?' });
    expect(qa.source).toBe('ai');
  });

  it('wires LocalAiClient (runtime + fallback) and DemoConversationClient', async () => {
    const demo = new DemoConversationClient();
    expect((await demo.explainSentence({ target: SAMPLE_TARGET })).source).toBe('local');
    expect(
      (await demo.askSentenceQuestion({ target: SAMPLE_TARGET, question: 'もっと簡単に言うと？' }))
        .source
    ).toBe('local');

    const localOffline = new LocalAiClient();
    expect((await localOffline.explainSentence({ target: SAMPLE_TARGET })).source).toBe('local');
    expect(
      (
        await localOffline.askSentenceQuestion({
          target: SAMPLE_TARGET,
          question: '丁寧さの度合いは？',
        })
      ).source
    ).toBe('local');

    const localWithRuntime = new LocalAiClient({
      runtime: {
        getStatus: async () => ({ availability: 'ready', reason: 'ok' }),
        prompt: vi
          .fn()
          .mockResolvedValueOnce(JSON.stringify(aiExplainPayload))
          .mockResolvedValueOnce(JSON.stringify(aiQaPayload)),
      },
    });
    expect((await localWithRuntime.explainSentence({ target: SAMPLE_TARGET })).source).toBe('ai');
    expect(
      (await localWithRuntime.askSentenceQuestion({ target: SAMPLE_TARGET, question: 'Can I?' }))
        .source
    ).toBe('ai');
  });
});

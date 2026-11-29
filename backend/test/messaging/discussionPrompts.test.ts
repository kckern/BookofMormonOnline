import { describe, expect, test } from 'vitest';
import { NO_LONG_QUOTES, openerPrompts, turnPrompts, validatePromptBundle } from '../../src/bots/discussionPrompts.js';

describe('discussion prompt localization', () => {
  test('reports every missing surface in an incomplete bundle', () => {
    expect(validatePromptBundle({ openerTask: '과제' })).toContain('openerLength');
    expect(validatePromptBundle({ openerTask: '과제' })).toContain('moves.respond');
  });

  test('substitutes localized block text into an authored highlight instruction', () => {
    const prompts = openerPrompts({ highlightInstruction: '다음 본문: {{blockText}}' }, '니파이의 기록');
    expect(prompts).toContain('다음 본문: 니파이의 기록');
  });
});

describe('no long direct quotations (the rights gate rejects 6+ quoted words)', () => {
  const shape = { band: 'short', targetWords: 60, minWords: 40, maxWords: 80, targetSentences: 3, wantsLink: false } as never;

  test('is part of every opener prompt, even when a stored bundle overrides the other rules', () => {
    const custom = { noMetaLeak: 'x', openerLength: 'y', highlightInstruction: 'z {{blockText}}', openerTask: 't' };
    expect(openerPrompts(custom, 'text')).toContain(NO_LONG_QUOTES);
    expect(openerPrompts(null, 'text')).toContain(NO_LONG_QUOTES);
  });

  test('is part of every reply prompt', () => {
    expect(turnPrompts({ noMetaLeak: 'x' }, null, shape)).toContain(NO_LONG_QUOTES);
    expect(turnPrompts(null, null, shape)).toContain(NO_LONG_QUOTES);
  });

  test('says to paraphrase and cite, and keeps quoted spans under six words', () => {
    expect(NO_LONG_QUOTES).toMatch(/five/i);
    expect(NO_LONG_QUOTES).toMatch(/paraphrase/i);
    expect(NO_LONG_QUOTES).toMatch(/HIGHLIGHT/);
  });
});

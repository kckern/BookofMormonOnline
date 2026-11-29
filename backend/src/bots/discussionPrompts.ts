import { moveInstruction, type DiscussionMove } from './discussionMoves.js';
import { OPENER_LENGTH_INSTRUCTION, replyLengthInstruction, type ReplyShape } from './replyShape.js';

export interface DiscussionPromptBundle {
  openerTask: string;
  openerLength: string;
  highlightInstruction: string;
  highlightReviewInstruction?: string;
  noMetaLeak: string;
  replyLengths: Record<'1' | '2' | '3' | '4', string>;
  replyLength?: string;
  replyRewrite?: string;
  replyLinkSuffix: string;
  moves: Record<DiscussionMove, string>;
}

const DEFAULT_NO_META_LEAK =
  'Never mention retrieval, tools, a corpus, sources, whether sources were "available"/"returned", ' +
  'or that you are reasoning "from persona/profile" — just make the argument in character.';

/**
 * Fixed rule, deliberately NOT overridable by a stored prompt bundle: the rights gate
 * (mastra/rag.ts hasUnverifiedQuotation) rejects any quoted span of six or more words,
 * so a model that quotes scripture at length wastes a paid generation and posts nothing.
 */
export const NO_LONG_QUOTES =
  'Never put more than five consecutive words inside quotation marks: paraphrase the text and cite its reference ' +
  'instead. Write the HIGHLIGHT line without quotation marks.';

function parse(raw: unknown): Partial<DiscussionPromptBundle> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Partial<DiscussionPromptBundle>;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) as Partial<DiscussionPromptBundle>; } catch { return null; }
  }
  return null;
}

export function promptBundle(raw: unknown): Partial<DiscussionPromptBundle> {
  return parse(raw) ?? {};
}

export function openerPrompts(raw: unknown, blockText: string): string[] {
  const bundle = promptBundle(raw);
  const highlight = bundle.highlightInstruction
    ? bundle.highlightInstruction.replaceAll('{{blockText}}', blockText)
    : 'After your argument, add two final separate lines: "THESIS: " followed by your central claim in one sentence, ' +
      'then "HIGHLIGHT: " followed by the exact 3-10 word phrase from the linked text that most directly proves that thesis. ' +
      `Do not choose a phrase supporting only a peripheral sentence.\n"${blockText}"`;
  return [
    bundle.noMetaLeak ?? DEFAULT_NO_META_LEAK,
    NO_LONG_QUOTES,
    bundle.openerLength ?? OPENER_LENGTH_INSTRUCTION,
    highlight,
    bundle.openerTask ?? 'Make one clear, text-centered opening argument about this selected block.',
  ];
}

export function highlightReviewPrompt(
  raw: unknown,
  blockText: string,
  thesis: string,
  commentary: string,
): string {
  const bundle = promptBundle(raw);
  const template = bundle.highlightReviewInstruction ??
    'Select the verbatim 3-10 word phrase from the passage that most directly supports the commentary central thesis. ' +
    'Reject a phrase that supports only a peripheral or concluding sentence. Output exactly one line: HIGHLIGHT: <phrase>.\n' +
    'PASSAGE:\n{{blockText}}\nTHESIS:\n{{thesis}}\nCOMMENTARY:\n{{commentary}}';
  return template
    .replaceAll('{{blockText}}', blockText)
    .replaceAll('{{thesis}}', thesis)
    .replaceAll('{{commentary}}', commentary);
}

export function turnPrompts(raw: unknown, move: DiscussionMove | null, shape: ReplyShape): string[] {
  const bundle = promptBundle(raw);
  const legacyKey = String(Math.min(4, shape.targetSentences)) as '1' | '2' | '3' | '4';
  const configuredLength = bundle.replyLength ?? bundle.replyLengths?.[legacyKey];
  const length = configuredLength
    ? configuredLength
      .replaceAll('{{targetWords}}', String(shape.targetWords))
      .replaceAll('{{minWords}}', String(shape.minWords))
      .replaceAll('{{maxWords}}', String(shape.maxWords))
      .replaceAll('{{band}}', shape.band)
    : replyLengthInstruction(shape);
  return [
    bundle.noMetaLeak ?? DEFAULT_NO_META_LEAK,
    NO_LONG_QUOTES,
    move ? (bundle.moves?.[move] ?? moveInstruction(move)) : '',
    length,
    shape.wantsLink && configuredLength
      ? (bundle.replyLinkSuffix ?? 'Weave in one additional supporting scripture, ideally from the Book of Mormon.')
      : '',
  ].filter(Boolean);
}

export function replyRewritePrompt(raw: unknown, shape: ReplyShape, actualWords: number): string {
  const bundle = promptBundle(raw);
  const template = bundle.replyRewrite ??
    'Rewrite your preceding draft in the same language, preserving its strongest point, in {{minWords}}-{{maxWords}} words. ' +
    'The draft was {{actualWords}} words. Output only the replacement comment.';
  return template
    .replaceAll('{{actualWords}}', String(actualWords))
    .replaceAll('{{targetWords}}', String(shape.targetWords))
    .replaceAll('{{minWords}}', String(shape.minWords))
    .replaceAll('{{maxWords}}', String(shape.maxWords));
}

export function validatePromptBundle(raw: unknown): string[] {
  const bundle = parse(raw);
  if (!bundle) return ['prompt bundle is missing or invalid JSON'];
  const missing: string[] = [];
  for (const key of ['openerTask', 'openerLength', 'highlightInstruction', 'noMetaLeak', 'replyLinkSuffix'] as const) {
    if (!bundle[key]?.trim()) missing.push(key);
  }
  if (!bundle.replyLength?.trim()) {
    for (const target of ['1', '2', '3', '4'] as const) if (!bundle.replyLengths?.[target]?.trim()) missing.push(`replyLengths.${target}`);
  }
  for (const move of ['expand', 'clarify', 'pushback', 'probe', 'reframe', 'concede_qualify', 'respond'] as DiscussionMove[]) {
    if (!bundle.moves?.[move]?.trim()) missing.push(`moves.${move}`);
  }
  return missing;
}

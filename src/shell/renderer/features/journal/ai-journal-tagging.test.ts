import { describe, expect, it, vi } from 'vitest';
import { JournalTaggingError, parseJournalTagSuggestion, suggestJournalTags } from './ai-journal-tagging.js';
import { runParentosTextGenerate } from '../settings/parentos-ai-runtime.js';
import type { ObservationDimension } from '../../knowledge-base/index.js';
vi.mock('../settings/parentos-ai-runtime.js', () => ({ runParentosTextGenerate: vi.fn() }));

const candidateDimensions: ObservationDimension[] = [
  {
    dimensionId: 'PO-OBS-SOCL-001',
    displayName: 'Social interaction',
    description: '',
    ageRange: { startMonths: 0, endMonths: -1 },
    parentQuestion: 'How did the child relate to others?',
    observableSignals: [],
    guidedQuestions: [],
    quickTags: ['Shared toys', 'Asked for help', 'Watched others'],
    source: 'test',
  },
  {
    dimensionId: 'PO-OBS-LANG-001',
    displayName: 'Language',
    description: '',
    ageRange: { startMonths: 0, endMonths: -1 },
    parentQuestion: 'How did the child communicate?',
    observableSignals: [],
    guidedQuestions: [],
    quickTags: ['Asked questions', 'Long sentence'],
    source: 'test',
  },
];

describe('parseJournalTagSuggestion', () => {
  it('accepts a closed-set dimension and tags suggestion', () => {
    expect(parseJournalTagSuggestion(JSON.stringify({
      dimensionId: 'PO-OBS-SOCL-001',
      tags: ['Shared toys', 'Asked for help'],
    }), candidateDimensions)).toEqual({
      dimensionId: 'PO-OBS-SOCL-001',
      tags: ['Shared toys', 'Asked for help'],
    });
  });

  it('rejects unknown dimension ids instead of reporting no match', () => {
    expect(() => parseJournalTagSuggestion(JSON.stringify({
      dimensionId: 'PO-OBS-UNKNOWN',
      tags: [],
    }), candidateDimensions)).toThrow(JournalTaggingError);
  });

  it('fails closed when any tag is outside the allowed quick-tag vocabulary', () => {
    expect(() => parseJournalTagSuggestion(JSON.stringify({
      dimensionId: 'PO-OBS-SOCL-001',
      tags: ['Invented tag', 'Shared toys'],
    }), candidateDimensions)).toThrow(JournalTaggingError);
  });

  it('rejects tags without a dimension', () => {
    expect(() => parseJournalTagSuggestion(JSON.stringify({
      dimensionId: null,
      tags: ['Shared toys'],
    }), candidateDimensions)).toThrow(JournalTaggingError);
  });

  it.each(['null', '[]', '{}', '{"tags":[]}', '{"dimensionId":null}', '{"dimensionId":5,"tags":[]}', '{"dimensionId":null,"tags":[5]}', '{"dimensionId":null,"tags":[],"advice":"x"}', 'not JSON', '```json\n{"dimensionId":null,"tags":[]}\n```'])('rejects malformed output %s', (raw) => {
    expect(() => parseJournalTagSuggestion(raw, candidateDimensions)).toThrow(JournalTaggingError);
  });

  it.each([null, 'PO-OBS-SOCL-001'])('accepts a valid empty result for %s', (dimensionId) => {
    expect(parseJournalTagSuggestion(JSON.stringify({ dimensionId, tags: [] }), candidateDimensions)).toEqual({ dimensionId, tags: [] });
  });

  it.each(['length', 'content-filter'] as const)('rejects %s output even if its JSON happens to be valid', async (finishReason) => {
    vi.mocked(runParentosTextGenerate).mockResolvedValueOnce({ ok: true, finishReason, traceId: 'trace', text: '{"dimensionId":null,"tags":[]}' });
    await expect(suggestJournalTags({ draftText: 'A journal observation', candidateDimensions })).rejects.toMatchObject({ reason: 'incomplete-output' });
  });

  it('explains an actual input limit failure without presenting it as no match', async () => {
    vi.mocked(runParentosTextGenerate).mockResolvedValueOnce({ ok: false, error: { reasonCode: 'parentos-ai-input-over-budget', message: 'unary bound' } });
    await expect(suggestJournalTags({ draftText: 'A long journal entry', candidateDimensions })).rejects.toThrow('文字过长');
  });
});

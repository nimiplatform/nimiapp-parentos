// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JournalEntryTimeline } from './journal-entry-timeline.js';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (value: string) => value,
}));

vi.mock('../../bridge/media-src.js', () => ({
  toMediaSrc: (value: string) => `nimi-app-asset://test/${encodeURIComponent(value)}`,
}));

vi.mock('../../knowledge-base/index.js', () => ({
  OBSERVATION_DIMENSIONS: [
    {
      dimensionId: 'PO-OBS-SOCL-001',
      displayName: 'Social interaction',
    },
  ],
}));

function createJournalEntry(overrides: Record<string, unknown> = {}) {
  return {
    entryId: 'entry-1',
    childId: 'child-1',
    contentType: 'text',
    textContent: 'Shared toys with a friend.',
    voicePath: null,
    photoPaths: null,
    recordedAt: '2026-04-05T09:48:00.000Z',
    ageMonths: 27,
    observationMode: 'quick-capture',
    dimensionId: 'PO-OBS-SOCL-001',
    selectedTags: JSON.stringify(['Shared toys']),
    guidedAnswers: null,
    observationDuration: null,
    keepsake: 0,
    keepsakeTitle: null,
    keepsakeReason: null,
    moodTag: null,
    recorderId: 'rec-1',
    createdAt: '2026-04-05T09:48:00.000Z',
    updatedAt: '2026-04-05T09:48:00.000Z',
    ...overrides,
  };
}

describe('JournalEntryTimeline', () => {
  it('exposes saved audio for voice-only and mixed entries, including after remount', () => {
    const entries = [
      createJournalEntry({ contentType: 'voice', textContent: null, voicePath: 'C:/voice/one.webm' }),
      createJournalEntry({ entryId: 'entry-2', contentType: 'mixed', voicePath: 'C:/voice/two.webm' }),
    ];
    const view = () => <JournalEntryTimeline entries={entries} entryFilter="all" onFilterChange={() => {}}
      recorderProfiles={null} onEditEntry={() => {}} />;
    const first = render(view());
    expect(screen.getAllByLabelText('录音回听')).toHaveLength(2);
    expect(first.container.querySelectorAll('audio[controls]')).toHaveLength(2);
    expect(screen.queryByText('语音记录已保存')).toBeNull();
    first.unmount();
    render(view());
    expect(screen.getAllByRole('button', { name: '播放录音' })).toHaveLength(2);
  });

  it('calls the AI callback with the clicked entry', () => {
    const entry = createJournalEntry();
    const onAskAiAboutEntry = vi.fn();

    render(
      <JournalEntryTimeline
        entries={[entry]}
        entryFilter="all"
        onFilterChange={() => {}}
        recorderProfiles={[{ id: 'rec-1', name: 'Mom' }]}
        onEditEntry={() => {}}
        onAskAiAboutEntry={onAskAiAboutEntry}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '和 AI 聊这条记录' }));

    expect(onAskAiAboutEntry).toHaveBeenCalledTimes(1);
    expect(onAskAiAboutEntry).toHaveBeenCalledWith(entry);
  });

  it('shows keepsake title and reason when present', () => {
    const entry = createJournalEntry({
      keepsake: 1,
      keepsakeTitle: 'First solo puzzle',
      keepsakeReason: 'achievement',
    });

    render(
      <JournalEntryTimeline
        entries={[entry]}
        entryFilter="keepsake"
        onFilterChange={() => {}}
        recorderProfiles={[{ id: 'rec-1', name: 'Mom' }]}
        onEditEntry={() => {}}
      />,
    );

    expect(screen.getByText('First solo puzzle')).toBeTruthy();
    expect(screen.getByText(/珍藏原因/i)).toBeTruthy();
  });
});

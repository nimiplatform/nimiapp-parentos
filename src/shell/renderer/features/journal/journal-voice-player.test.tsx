// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalVoicePlayer } from './journal-voice-player.js';

const readAudio = vi.hoisted(() => vi.fn());
vi.mock('../../bridge/journal-audio-bridge.js', () => ({ readJournalVoiceAudio: readAudio }));
const entry = { childId: 'child-1', entryId: 'entry-1', voicePath: '/one.webm', updatedAt: '2026-10-28T00:00:00Z' };

describe('saved journal voice playback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    readAudio.mockReset().mockResolvedValue({ audioBase64: btoa('audio'), mimeType: 'audio/webm' });
    URL.createObjectURL = vi.fn(() => 'blob:recording');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });

  it('loads by child and entry only on demand, then releases audio on unmount', async () => {
    const view = render(<JournalVoicePlayer entry={entry} />);
    expect(readAudio).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '播放录音' }));
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());
    expect(readAudio).toHaveBeenCalledWith('child-1', 'entry-1');
    expect(screen.getByLabelText('录音回听').getAttribute('src')).toBe('blob:recording');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording');
  });

  it('shows a read failure and retries the original recording', async () => {
    readAudio.mockRejectedValueOnce(new Error('missing audio'));
    render(<JournalVoicePlayer entry={entry} />);
    fireEvent.click(screen.getByRole('button', { name: '播放录音' }));
    expect((await screen.findByRole('alert')).textContent).toContain('无法播放');
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());
    expect(readAudio).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('pauses another recording when playback begins', () => {
    render(<><JournalVoicePlayer entry={entry} /><JournalVoicePlayer entry={{ ...entry, entryId: 'entry-2' }} /></>);
    const [first, second] = screen.getAllByLabelText('录音回听') as HTMLAudioElement[];
    Object.defineProperty(first!, 'paused', { configurable: true, value: false });
    const pause = vi.spyOn(first!, 'pause').mockImplementation(() => {});
    fireEvent.play(second!);
    expect(pause).toHaveBeenCalledOnce();
  });

  it('clears a previous file error when the recording changes', () => {
    const view = render(<JournalVoicePlayer entry={entry} />);
    fireEvent.error(screen.getByLabelText('录音回听'));
    expect(screen.getByRole('alert')).toBeTruthy();
    view.rerender(<JournalVoicePlayer entry={{ ...entry, updatedAt: '2026-10-28T01:00:00Z' }} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

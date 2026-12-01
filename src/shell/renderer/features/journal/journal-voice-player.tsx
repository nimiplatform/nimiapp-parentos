import { useEffect, useRef, useState } from 'react';
import { Button } from '@nimiplatform/kit/ui';
import { readJournalVoiceAudio } from '../../bridge/journal-audio-bridge.js';
import type { JournalEntryRow } from '../../bridge/sqlite-bridge.js';
import { i18nText } from '../../i18n/index.js';

/** Keep draft previews and saved recordings from talking over each other. */
export function pauseOtherJournalAudio(current: HTMLAudioElement) {
  document.querySelectorAll<HTMLAudioElement>('audio[data-journal-audio]').forEach((audio) => {
    if (audio !== current && !audio.paused) audio.pause();
  });
}

// @nimi-authority: rule.parentos.jour.r007
export function JournalVoicePlayer({ entry }: {
  entry: Pick<JournalEntryRow, 'childId' | 'entryId' | 'voicePath' | 'updatedAt'>;
}) {
  return <SavedVoicePlayer key={`${entry.entryId}:${entry.voicePath}:${entry.updatedAt}`} childId={entry.childId} entryId={entry.entryId} />;
}

function SavedVoicePlayer({ childId, entryId }: { childId: string; entryId: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    if (attempt === 0) return;
    const audio = audioRef.current;
    if (!audio) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    void (async () => {
      try {
        const result = await readJournalVoiceAudio(childId, entryId);
        if (cancelled) return;
        const binary = atob(result.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) {
          bytes[index] = binary.charCodeAt(index);
        }
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: result.mimeType }));
        audio.src = objectUrl;
        setSrc(objectUrl);
        await audio.play();
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      audio.pause();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt, childId, entryId]);

  const load = () => {
    setFailed(false);
    setLoading(true);
    setAttempt((current) => current + 1);
  };

  return (
    <div className="space-y-2 rounded-xl bg-[var(--nimi-action-secondary-bg)] p-3">
      <p className="text-[12px] font-medium text-[var(--nimi-text-muted)]">
        {i18nText('Journal.voicePlayer.label')}
      </p>
      <audio
        ref={audioRef}
        data-journal-audio
        hidden={!src}
        controls
        preload="metadata"
        aria-label={i18nText('Journal.voicePlayer.label')}
        className={src ? 'block h-10 w-full min-w-0' : 'hidden'}
        onPlay={(event) => pauseOtherJournalAudio(event.currentTarget)}
        onError={() => setFailed(true)}
      />
      {!src && !failed ? (
        <Button type="button" tone="secondary" size="sm" disabled={loading} onClick={load}>
          {i18nText(loading ? 'Journal.voicePlayer.loading' : 'Journal.voicePlayer.play')}
        </Button>
      ) : null}
      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="text-[12px] text-[var(--nimi-status-danger)]">
            {i18nText('Journal.voicePlayer.failed')}
          </p>
          <Button
            type="button"
            tone="ghost"
            size="sm"
            disabled={loading}
            onClick={load}
          >
            {i18nText('Journal.voicePlayer.retry')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

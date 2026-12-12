import { useEffect, useState } from 'react';
import { getNimiShell, type NimiShellEvents } from '@nimiplatform/app-shell';
import type { ParentosAISlotId } from './parentos-ai-config.js';

export function openParentosModel(slotId: ParentosAISlotId) {
  const shell = getNimiShell();
  shell?.openCenter(shell.scope ? { section: 'models', slotId } : { section: 'account' });
}

/** A late probe must never disable a feature the parent has just configured. */
export function useSlotAvailability(slotId: ParentosAISlotId, check: () => Promise<boolean>) {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      void check().then(
        ready => { if (current === revision) setAvailable(ready); },
        () => { if (current === revision) setAvailable(false); },
      );
    };
    const changed = (event: Event) => {
      if ((event as NimiShellEvents['nimi:slot-change']).detail.slotId === slotId) refresh();
    };
    document.addEventListener('nimi:slot-change', changed);
    document.addEventListener('nimi:scope-change', refresh);
    window.addEventListener('focus', refresh);
    refresh();
    return () => {
      revision++;
      document.removeEventListener('nimi:slot-change', changed);
      document.removeEventListener('nimi:scope-change', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [slotId, check]);
  return available;
}

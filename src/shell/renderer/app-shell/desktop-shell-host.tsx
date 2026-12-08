import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type {
  NimiAppSession,
  NimiDeclaredAiSlot,
  NimiShellAccessMode,
  NimiShellBootstrap,
  NimiShellElement,
  NimiShellSurfaceTone,
} from '@nimiplatform/app-shell';
import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';
import { i18nText } from '../i18n/index.js';
import {
  PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT,
  PARENTOS_SPEECH_SLOT_ID,
  PARENTOS_TEXT_CAPABILITY_CONTRACT,
  PARENTOS_TEXT_SLOT_ID,
} from '../features/settings/parentos-ai-config.js';

function declaredParentosAiSlots(): readonly NimiDeclaredAiSlot[] {
  return [
    {
      slotId: PARENTOS_TEXT_SLOT_ID,
      capabilityContract: PARENTOS_TEXT_CAPABILITY_CONTRACT,
      label: i18nText('AISettings.declared.capabilities.textGenerate'),
      description: i18nText('AISettings.modelConfig.capabilityDescription.textGenerate'),
      required: false,
    },
    {
      slotId: PARENTOS_SPEECH_SLOT_ID,
      capabilityContract: PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT,
      label: i18nText('AISettings.declared.capabilities.audioTranscribe'),
      description: i18nText('AISettings.modelConfig.capabilityDescription.audioTranscribe'),
      required: false,
    },
  ];
}

export function DesktopNimiShellHost({
  session,
  appId,
  displayName,
  accessMode = 'guest-preview',
  surfaceTone = 'light',
  className = 'flex h-full min-h-0 flex-col',
  children,
}: {
  readonly session: NimiAppSession;
  readonly appId: string;
  readonly displayName?: string;
  readonly accessMode?: NimiShellAccessMode;
  readonly surfaceTone?: NimiShellSurfaceTone;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<NimiShellElement | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    registerNimiShellElements();

    const doc = container.ownerDocument;
    let createdBootstrapScript: HTMLScriptElement | null = null;
    if (!doc.getElementById('nimi-shell-bootstrap')) {
      const bootstrap: NimiShellBootstrap = {
        appId,
        ...(displayName ? { displayName } : {}),
        ...(session.officialWebBaseUrl ? { officialWebBaseUrl: session.officialWebBaseUrl } : {}),
        accessMode,
        surfaceTone,
        aiSlots: declaredParentosAiSlots(),
        carrier: 'native',
      };
      const script = doc.createElement('script');
      script.id = 'nimi-shell-bootstrap';
      script.type = 'application/json';
      script.textContent = JSON.stringify(bootstrap);
      (doc.head ?? doc.documentElement).appendChild(script);
      createdBootstrapScript = script;
    }

    const shell = doc.createElement('nimi-shell') as NimiShellElement;
    shell.setAttribute('app-id', appId);
    shell.setAttribute('access-mode', accessMode);
    shell.setAttribute('surface-tone', surfaceTone);
    shell.attachSession(session, { autoStart: false });
    container.prepend(shell);
    shellRef.current = shell;

    return () => {
      shellRef.current = null;
      shell.remove();
      createdBootstrapScript?.remove();
    };
  }, [session, appId, displayName, accessMode]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    shell.setAttribute('surface-tone', surfaceTone);
  }, [surfaceTone]);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}

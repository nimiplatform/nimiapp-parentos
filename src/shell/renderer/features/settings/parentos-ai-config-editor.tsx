import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getNimiShell } from '@nimiplatform/app-shell';
import { Button } from '@nimiplatform/kit/ui';
import {
  PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT,
  PARENTOS_SPEECH_SLOT_ID,
  PARENTOS_TEXT_CAPABILITY_CONTRACT,
  PARENTOS_TEXT_SLOT_ID,
} from './parentos-ai-config.js';

type ParentosAIConfigEditorProps = {
  readonly disabled?: boolean;
  readonly onSlotChange?: () => void;
};

// Model selection is owned by the Nimi App Shell (nimi-model-pill and
// shell.openModelDrawer), keeping Local, Local Service, and Cloud route choices
// open without App-level route narrowing.
// @nimi-authority: rule.parentos.shell.r006
export function ParentosAIConfigEditor({
  disabled = false,
  onSlotChange,
}: ParentosAIConfigEditorProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!onSlotChange || typeof document === 'undefined') return;
    const handleSlotChange = () => {
      onSlotChange();
    };
    document.addEventListener('nimi:slot-change', handleSlotChange);
    return () => {
      document.removeEventListener('nimi:slot-change', handleSlotChange);
    };
  }, [onSlotChange]);

  return (
    <div
      className="mt-4 space-y-3"
      data-nimi-model-config-owner="app-ai-config"
      data-nimi-model-config-app-id="nimi.parentos"
    >
      <div
        className="flex flex-col gap-3 rounded-[var(--nimi-radius-lg)] border border-[var(--nimi-border-subtle)] bg-[var(--nimi-surface-panel)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        data-nimi-model-config-capability={PARENTOS_TEXT_CAPABILITY_CONTRACT}
        data-nimi-ai-slot={PARENTOS_TEXT_SLOT_ID}
      >
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[var(--nimi-text-primary)]">
            {t('AISettings.declared.capabilities.textGenerate')}
          </p>
          <p className="mt-0.5 text-[12px] leading-5 text-[var(--nimi-text-muted)]">
            {t('AISettings.modelConfig.capabilityDescription.textGenerate')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <nimi-model-pill slot-id="main" />
          <Button
            type="button"
            tone="secondary"
            size="sm"
            disabled={disabled}
            data-testid="parentos-slot-configure:main"
            onClick={() => {
              if (!disabled) getNimiShell()?.openModelDrawer('main');
            }}
          >
            {t('AISettings.modelConfig.pickerTitle')}
          </Button>
        </div>
      </div>

      <div
        className="flex flex-col gap-3 rounded-[var(--nimi-radius-lg)] border border-[var(--nimi-border-subtle)] bg-[var(--nimi-surface-panel)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        data-nimi-model-config-capability={PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT}
        data-nimi-ai-slot={PARENTOS_SPEECH_SLOT_ID}
      >
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[var(--nimi-text-primary)]">
            {t('AISettings.declared.capabilities.audioTranscribe')}
          </p>
          <p className="mt-0.5 text-[12px] leading-5 text-[var(--nimi-text-muted)]">
            {t('AISettings.modelConfig.capabilityDescription.audioTranscribe')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <nimi-model-pill slot-id="speech" />
          <Button
            type="button"
            tone="secondary"
            size="sm"
            disabled={disabled}
            data-testid="parentos-slot-configure:speech"
            onClick={() => {
              if (!disabled) getNimiShell()?.openModelDrawer('speech');
            }}
          >
            {t('AISettings.modelConfig.pickerTitle')}
          </Button>
        </div>
      </div>
    </div>
  );
}

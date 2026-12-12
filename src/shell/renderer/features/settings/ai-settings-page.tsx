import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DestinationLink } from '../../app-shell/app-navigation.js';
import { ChevronLeft, RefreshCw } from 'lucide-react';
import { Button, Surface, buttonVariants, cn } from '@nimiplatform/kit/ui';
import {
  readParentosAIConfig,
  hasReadyParentosCapability,
  PARENTOS_SPEECH_SLOT_ID,
  PARENTOS_TEXT_SLOT_ID,
  type ParentosAIConfigCapabilityContract,
  type ParentosAIConfigSnapshot,
  type ParentosAISlotId,
} from './parentos-ai-config.js';
import { openParentosModel } from './use-ai-slot.js';
import { isParentosAISurfaceExecutable } from './parentos-ai-surface-policy.js';
import { i18nText } from '../../i18n/index.js';

type ParentosAIFeatureRow = {
  readonly labelKey: string;
  readonly supported: boolean;
  readonly capabilityContract: ParentosAIConfigCapabilityContract | null;
  readonly slotId: ParentosAISlotId | null;
};

type ParentosAIFeatureStatus =
  | 'checking'
  | 'available'
  | 'unavailable'
  | 'needs-access'
  | 'unknown'
  | 'needs-configuration'
  | 'not-supported';

type SlotConfigState = {
  readonly snapshot: ParentosAIConfigSnapshot | null;
  readonly reasonCode: string | null;
};

const PARENTOS_AI_FEATURE_ROWS: readonly ParentosAIFeatureRow[] = [
  { labelKey: 'AISettings.features.advisor', supported: isParentosAISurfaceExecutable('parentos.advisor'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.report', supported: isParentosAISurfaceExecutable('parentos.report'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.journalTagging', supported: isParentosAISurfaceExecutable('parentos.journal.ai-tagging'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.profileSummary', supported: isParentosAISurfaceExecutable('parentos.profile.summary.growth'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.medicalInsights', supported: isParentosAISurfaceExecutable('parentos.medical.smart-insight'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.ocrIntake', supported: isParentosAISurfaceExecutable('parentos.profile.checkup-ocr'), capabilityContract: null, slotId: null },
  { labelKey: 'AISettings.features.voiceTranscribe', supported: isParentosAISurfaceExecutable('parentos.journal.voice-observation'), capabilityContract: 'audio.transcribe', slotId: PARENTOS_SPEECH_SLOT_ID },
];

function featureStatusLabelKey(status: ParentosAIFeatureStatus): string {
  switch (status) {
    case 'available':
      return 'AISettings.features.available';
    case 'needs-access':
      return 'AISettings.features.needsAccess';
    case 'needs-configuration':
      return 'AISettings.features.needsConfiguration';
    case 'unknown':
      return 'AISettings.features.unknown';
    case 'unavailable':
      return 'AISettings.features.unavailable';
    case 'not-supported':
      return 'AISettings.features.notSupported';
    default:
      return 'AISettings.features.checking';
  }
}

// @nimi-authority: rule.parentos.shell.r006
export default function AiSettingsPage() {
  const { t } = useTranslation();
  const [slotConfigs, setSlotConfigs] = useState<Record<ParentosAISlotId, SlotConfigState>>({
    main: { snapshot: null, reasonCode: null },
    speech: { snapshot: null, reasonCode: null },
  });
  const [aiConfigLoaded, setAiConfigLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    setRefreshing(true);
    try {
      const [mainConfig, speechConfig] = await Promise.all([
        readParentosAIConfig(PARENTOS_TEXT_SLOT_ID),
        readParentosAIConfig(PARENTOS_SPEECH_SLOT_ID),
      ]);
      if (sequence !== refreshSequence.current) return;
      setSlotConfigs({
        main: {
          snapshot: mainConfig.state === 'ready' ? mainConfig.snapshot : null,
          reasonCode: mainConfig.state === 'ready' ? null : mainConfig.reasonCode,
        },
        speech: {
          snapshot: speechConfig.state === 'ready' ? speechConfig.snapshot : null,
          reasonCode: speechConfig.state === 'ready' ? null : speechConfig.reasonCode,
        },
      });
      setAiConfigLoaded(true);
    } finally {
      if (sequence === refreshSequence.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { refreshSequence.current += 1; };
  }, [refresh]);

  useEffect(() => {
    const refreshStatus = () => { void refresh(); };
    const refreshOnVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('nimi:slot-change', refreshStatus);
    document.addEventListener('nimi:scope-change', refreshStatus);
    window.addEventListener('focus', refreshStatus);
    document.addEventListener('visibilitychange', refreshOnVisibility);
    return () => {
      document.removeEventListener('nimi:slot-change', refreshStatus);
      document.removeEventListener('nimi:scope-change', refreshStatus);
      window.removeEventListener('focus', refreshStatus);
      document.removeEventListener('visibilitychange', refreshOnVisibility);
    };
  }, [refresh]);

  const isHardReadError = (reason: string | null) => reason !== null && reason !== 'ai-config-not-found';
  const committedRouteFor = (
    slotId: ParentosAISlotId,
    contract: ParentosAIConfigCapabilityContract,
  ) => slotConfigs[slotId].snapshot?.config?.capabilities.find(
    (capability) => capability.capabilityContract === contract,
  )?.route.oneofKind;
  const featureStatus = (row: ParentosAIFeatureRow): ParentosAIFeatureStatus => {
    if (!row.supported || row.capabilityContract === null || row.slotId === null) return 'not-supported';
    if (!aiConfigLoaded || refreshing) return 'checking';
    const slotState = slotConfigs[row.slotId];
    if (slotState.reasonCode === 'nimi-shell-runtime-bridge-unavailable') return 'needs-access';
    if (isHardReadError(slotState.reasonCode)) return 'unknown';
    const route = committedRouteFor(row.slotId, row.capabilityContract);
    if (!route) return 'needs-configuration';
    return slotState.snapshot && hasReadyParentosCapability(slotState.snapshot, row.capabilityContract)
      ? 'available'
      : 'unavailable';
  };

  // Parents see where each feature's model runs, as chosen in AI models.
  const featureRouteKey = (row: ParentosAIFeatureRow): string | null => {
    if (!row.capabilityContract || !row.slotId) return null;
    const route = committedRouteFor(row.slotId, row.capabilityContract);
    if (route === 'local') return 'AISettings.features.routeLocal';
    if (route === 'cloud') return 'AISettings.features.routeCloud';
    if (route === 'external') return 'AISettings.features.routeExternal';
    return null;
  };

  return (
    <div className="h-full overflow-y-auto bg-transparent">
      <div className="mx-auto max-w-4xl px-6 pb-8 pt-[72px]">
        <div className="mb-6 flex items-center gap-3">
          <DestinationLink
            destination={{ id: '/settings' }}
            className={cn(buttonVariants({ tone: 'ghost', size: 'sm' }), 'h-8 min-h-8 w-8 px-0')}
            aria-label={i18nText('AISettings.page.backToSettings')}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </DestinationLink>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--nimi-text-primary)]">{i18nText('AISettings.page.title')}</h1>
            <p className="mt-1 text-[13px] text-[var(--nimi-text-muted)]">
              {i18nText('AISettings.page.subtitle')}
            </p>
          </div>
        </div>

        <Surface tone="card" material="solid" elevation="base" padding="lg" className="mb-5 parentos-radius-xl p-5">
          <p className="text-sm leading-6 text-[var(--nimi-text-secondary)]">{t('AISettings.page.privacy')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" tone="secondary" onClick={() => openParentosModel('main')}>{t('AISettings.page.text')}</Button>
            <Button size="sm" tone="secondary" onClick={() => openParentosModel('speech')}>{t('AISettings.page.speech')}</Button>
            <Button size="sm" tone="ghost" onClick={() => void refresh()} disabled={refreshing} leadingIcon={<RefreshCw size={14} aria-hidden="true" />}>
              {t('AISettings.page.refreshRuntime')}
            </Button>
          </div>
        </Surface>

        <Surface tone="card" material="solid" elevation="base" padding="lg" className="parentos-radius-xl p-5">
          <h2 className="text-[16px] font-bold text-[var(--nimi-text-primary)]">{i18nText('AISettings.features.title')}</h2>
          <p className="mt-0.5 text-[13px] leading-[1.6] text-[var(--nimi-text-muted)]">
            {i18nText('AISettings.features.description')}
          </p>
          <div className="mt-4 space-y-2">
            {PARENTOS_AI_FEATURE_ROWS.map((row) => {
              const status = featureStatus(row);
              const available = status === 'available';
              const routeKey = status === 'available' || status === 'unavailable' ? featureRouteKey(row) : null;
              return (
              <div
                key={row.labelKey}
                className="flex items-start justify-between gap-4 rounded-[var(--nimi-radius-md)] border border-[var(--nimi-border-subtle)] bg-[var(--nimi-surface-panel)] px-4 py-3"
              >
                <span className="text-[13px] font-medium text-[var(--nimi-text-primary)]">{t(row.labelKey)}</span>
                <div className="max-w-[52%] shrink-0 text-right">
                  <span
                    className={cn(
                      'text-[12px] font-semibold',
                      available ? 'text-[var(--nimi-status-success)]' : 'text-[var(--nimi-text-muted)]',
                    )}
                  >
                    {t(featureStatusLabelKey(status))}
                  </span>
                  {routeKey ? (
                    <p className="mt-0.5 text-[11px] leading-4 text-[var(--nimi-text-muted)]">
                      {t(routeKey)}
                    </p>
                  ) : null}
                  {status === 'not-supported' ? (
                    <p className="mt-0.5 text-[11px] leading-4 text-[var(--nimi-text-muted)]">
                      {t('AISettings.features.notSupportedHint')}
                    </p>
                  ) : null}
                </div>
              </div>
              );
            })}
          </div>
        </Surface>
      </div>
    </div>
  );
}

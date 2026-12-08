import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DestinationLink } from '../../app-shell/app-navigation.js';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ChevronLeft,
  CircleDashed,
  RefreshCw,
} from 'lucide-react';
import { Button, Surface, buttonVariants, cn } from '@nimiplatform/kit/ui';
import { openDesktopIntent } from '@nimiplatform/kit/shell/renderer/bridge';
import {
  readParentosAIConfig,
  hasReadyParentosCapability,
  PARENTOS_SPEECH_SLOT_ID,
  PARENTOS_TEXT_SLOT_ID,
  type ParentosAIConfigCapabilityContract,
  type ParentosAIConfigSnapshot,
  type ParentosAISlotId,
} from './parentos-ai-config.js';
import { useParentOSWebView } from '../../infra/web-workspace.js';
import { ParentosAIConfigEditor } from './parentos-ai-config-editor.js';
import {
  probeParentosNimiAccess,
  type ParentosNimiAccessPosture,
} from '../../infra/runtime-status.js';
import { isParentOSWebMode } from '../../infra/parentos-nimi-client.js';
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

const PARENTOS_APP_ID = 'nimi.parentos';

const PARENTOS_AI_FEATURE_ROWS: readonly ParentosAIFeatureRow[] = [
  { labelKey: 'AISettings.features.advisor', supported: isParentosAISurfaceExecutable('parentos.advisor'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.report', supported: isParentosAISurfaceExecutable('parentos.report'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.journalTagging', supported: isParentosAISurfaceExecutable('parentos.journal.ai-tagging'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.profileSummary', supported: isParentosAISurfaceExecutable('parentos.profile.summary.growth'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.medicalInsights', supported: isParentosAISurfaceExecutable('parentos.medical.smart-insight'), capabilityContract: 'text.generate', slotId: PARENTOS_TEXT_SLOT_ID },
  { labelKey: 'AISettings.features.ocrIntake', supported: isParentosAISurfaceExecutable('parentos.profile.checkup-ocr'), capabilityContract: null, slotId: null },
  { labelKey: 'AISettings.features.voiceTranscribe', supported: isParentosAISurfaceExecutable('parentos.journal.voice-observation'), capabilityContract: 'audio.transcribe', slotId: PARENTOS_SPEECH_SLOT_ID },
];

function postureLabelKey(posture: ParentosNimiAccessPosture | null): string {
  if (!posture) {
    return 'AISettings.posture.checking';
  }
  switch (posture.state) {
    case 'ready':
      return 'AISettings.posture.ready';
    case 'action-required':
      return 'AISettings.posture.actionRequired';
    case 'bridge-absent':
      return 'AISettings.posture.bridgeAbsent';
    default:
      return 'AISettings.posture.unavailable';
  }
}

function postureRecoveryKey(posture: ParentosNimiAccessPosture): string {
  switch (posture.reasonCode) {
    case 'runtime-service-untrusted':
      return 'AISettings.access.recovery.untrusted';
    case 'runtime-unauthenticated':
    case 'account-changed':
      return 'AISettings.access.recovery.account';
    case 'process-replaced':
    case 'runtime-restarted':
    case 'revoked':
      return 'AISettings.access.recovery.session';
  }
  switch (posture.state) {
    case 'bridge-absent':
      return 'AISettings.access.recovery.bridgeAbsent';
    case 'action-required':
      return 'AISettings.access.recovery.actionRequired';
    default:
      return 'AISettings.access.recovery.unavailable';
  }
}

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
  const webView = useParentOSWebView();
  const { t } = useTranslation();
  if (!webView) return <DesktopAiSettingsPage />;
  return <div className="h-full overflow-y-auto">
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <DestinationLink destination={{ id: '/settings' }} className="inline-flex items-center gap-1 text-sm">
        <ChevronLeft size={16} />{t('AISettings.page.backToSettings')}
      </DestinationLink>
      <h1 className="mb-2 mt-4 text-2xl font-bold">{t('AISettings.page.title')}</h1>
      <p className="mb-5 text-sm text-[var(--nimi-text-muted)]">{t('AISettings.declared.description')}</p>
      {webView.scope ? <ParentosAIConfigEditor />
        : <p role="status">{t('AISettings.features.needsAccess')}</p>}
    </main>
  </div>;
}

function DesktopAiSettingsPage() {
  const { t } = useTranslation();
  const [posture, setPosture] = useState<ParentosNimiAccessPosture | null>(null);
  const [slotConfigs, setSlotConfigs] = useState<Record<ParentosAISlotId, SlotConfigState>>({
    main: { snapshot: null, reasonCode: null },
    speech: { snapshot: null, reasonCode: null },
  });
  const [aiConfigLoaded, setAiConfigLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ownerHandoffPending, setOwnerHandoffPending] = useState(false);
  const [ownerHandoffFailure, setOwnerHandoffFailure] = useState<string | null>(null);
  const refreshSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    setRefreshing(true);
    try {
      const [nextPosture, mainConfig, speechConfig] = await Promise.all([
        probeParentosNimiAccess(),
        readParentosAIConfig(PARENTOS_TEXT_SLOT_ID),
        readParentosAIConfig(PARENTOS_SPEECH_SLOT_ID),
      ]);
      if (sequence !== refreshSequence.current) return;
      setPosture(nextPosture);
      setSlotConfigs((current) => ({
        main: {
          snapshot: mainConfig.state === 'unavailable' ? current.main.snapshot : mainConfig.snapshot,
          reasonCode: mainConfig.state === 'ready' ? null : mainConfig.reasonCode,
        },
        speech: {
          snapshot: speechConfig.state === 'unavailable' ? current.speech.snapshot : speechConfig.snapshot,
          reasonCode: speechConfig.state === 'ready' ? null : speechConfig.reasonCode,
        },
      }));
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
    const refreshOnFocus = () => { void refresh(); };
    const refreshOnVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnVisibility);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnVisibility);
    };
  }, [refresh]);

  // @nimi-authority: rule.parentos.shell.r001
  const openOwnerConfiguration = useCallback(async () => {
    if (ownerHandoffPending) return;
    setOwnerHandoffPending(true);
    setOwnerHandoffFailure(null);
    try {
      const result = await openDesktopIntent({
        intent: { kind: 'open-apps', appId: PARENTOS_APP_ID, section: 'ai-models' },
      });
      if (result.status === 'rejected') {
        setOwnerHandoffFailure(result.reasonCode);
      }
    } catch (error) {
      const reasonCode = error && typeof error === 'object'
        && 'reasonCode' in error && typeof error.reasonCode === 'string'
        ? error.reasonCode
        : 'desktop-open-host-unavailable';
      setOwnerHandoffFailure(reasonCode);
    } finally {
      setOwnerHandoffPending(false);
    }
  }, [ownerHandoffPending]);

  const postureReady = posture?.state === 'ready';
  const mainReason = slotConfigs.main.reasonCode;
  const speechReason = slotConfigs.speech.reasonCode;
  const isHardReadError = (reason: string | null) => reason !== null && reason !== 'ai-config-not-found';
  const configReadFailed = aiConfigLoaded && (isHardReadError(mainReason) || isHardReadError(speechReason));
  const aiConfigReasonCode = (isHardReadError(mainReason) ? mainReason : null)
    ?? (isHardReadError(speechReason) ? speechReason : null);
  const configCurrent = aiConfigLoaded && !configReadFailed && !refreshing;
  const hasAnyRetainedSnapshot = slotConfigs.main.snapshot !== null || slotConfigs.speech.snapshot !== null;

  const committedRouteFor = (
    slotId: ParentosAISlotId,
    contract: ParentosAIConfigCapabilityContract,
  ) => slotConfigs[slotId].snapshot?.config?.capabilities.find(
    (capability) => capability.capabilityContract === contract,
  )?.route.oneofKind;

  const configuredCapabilityCount =
    (committedRouteFor('main', 'text.generate') ? 1 : 0)
    + (committedRouteFor('speech', 'audio.transcribe') ? 1 : 0);

  const featureStatus = (row: ParentosAIFeatureRow): ParentosAIFeatureStatus => {
    if (!row.supported || row.capabilityContract === null || row.slotId === null) return 'not-supported';
    if (!posture || !aiConfigLoaded || refreshing) return 'checking';
    if (!postureReady) return 'needs-access';
    const slotState = slotConfigs[row.slotId];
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
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center parentos-radius-14 bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_10%,var(--nimi-surface-card))] text-[var(--nimi-action-primary-bg)]">
                <Bot size={20} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[16px] font-bold text-[var(--nimi-text-primary)]">{i18nText('AISettings.access.title')}</h2>
                <p className="mt-0.5 text-[13px] leading-[1.6] text-[var(--nimi-text-muted)]">
                  {i18nText('AISettings.access.description')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold',
                  postureReady
                    ? 'border-[color-mix(in_srgb,var(--nimi-status-success)_26%,transparent)] bg-[color-mix(in_srgb,var(--nimi-status-success)_9%,var(--nimi-surface-card))] text-[var(--nimi-status-success)]'
                    : 'border-[var(--nimi-border-subtle)] bg-[var(--nimi-surface-panel)] text-[var(--nimi-text-muted)]',
                )}
              >
                {postureReady
                  ? <CheckCircle2 size={13} aria-hidden="true" />
                  : <CircleDashed size={13} aria-hidden="true" />}
                {t(postureLabelKey(posture))}
              </span>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refresh()}
                className={cn(buttonVariants({ tone: 'secondary', size: 'sm' }), 'h-8 min-h-8 w-8 px-0')}
                aria-label={i18nText('AISettings.page.refreshRuntime')}
              >
                <RefreshCw size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          {posture && !postureReady ? (
            <div className="mt-4 rounded-[var(--nimi-radius-md)] border border-[color-mix(in_srgb,var(--nimi-status-warning)_28%,var(--nimi-border-subtle))] bg-[color-mix(in_srgb,var(--nimi-status-warning)_7%,var(--nimi-surface-panel))] p-4" role="status">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 shrink-0 text-[var(--nimi-status-warning)]" size={18} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[var(--nimi-text-primary)]">
                    {t(posture.reasonCode === 'runtime-service-untrusted'
                      ? 'AISettings.access.recovery.untrustedTitle'
                      : 'AISettings.access.recovery.title')}
                  </p>
                  <p className="mt-1 text-[12px] leading-5 text-[var(--nimi-text-secondary)]">
                    {t(postureRecoveryKey(posture))}
                  </p>
                  <Button
                    type="button"
                    tone="secondary"
                    size="sm"
                    className="mt-3"
                    disabled={refreshing}
                    onClick={() => void refresh()}
                  >
                    {t('AISettings.access.recovery.retry')}
                  </Button>
                </div>
              </div>
              <details className="mt-3 border-t border-[var(--nimi-border-subtle)] pt-3">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-[var(--nimi-text-muted)]">
                  {t('AISettings.access.technicalDetails')}
                </summary>
                <p className="mt-1 break-words text-xs leading-5 text-[var(--nimi-text-muted)]">
                  {posture.reasonCode} · {posture.actionHint}
                </p>
                {posture.reasonCode === 'runtime-service-untrusted' ? (
                  <p className="mt-1 text-xs leading-5 text-[var(--nimi-text-muted)]">{t('AISettings.access.recovery.untrustedTechnical')}</p>
                ) : null}
              </details>
            </div>
          ) : null}
        </Surface>

        <Surface tone="card" material="solid" elevation="base" padding="lg" className="mb-5 parentos-radius-xl p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-bold text-[var(--nimi-text-primary)]">{i18nText('AISettings.declared.title')}</h2>
            {configCurrent && postureReady && configuredCapabilityCount > 0 ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--nimi-border-subtle)] px-3 py-1 text-[12px] font-semibold text-[var(--nimi-text-muted)]">
                {t('AISettings.declared.configuredCount', { count: configuredCapabilityCount })}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[13px] leading-[1.6] text-[var(--nimi-text-muted)]">
            {i18nText('AISettings.declared.description')}
          </p>
          {!aiConfigLoaded || !configReadFailed || hasAnyRetainedSnapshot ? (
            <ParentosAIConfigEditor
              disabled={!postureReady || !configCurrent}
              onSlotChange={() => void refresh()}
            />
          ) : null}
          {aiConfigLoaded && !configReadFailed && !isParentOSWebMode() ? (
            <div className="mt-4 flex flex-col gap-3 border-t border-[var(--nimi-border-subtle)] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] leading-5 text-[var(--nimi-text-muted)]">
                {t('AISettings.declared.platformManaged')}
              </p>
              <Button
                type="button"
                tone="secondary"
                size="sm"
                disabled={ownerHandoffPending}
                onClick={() => void openOwnerConfiguration()}
              >
                {t(ownerHandoffPending
                  ? 'AISettings.declared.openingOwnerConfiguration'
                  : 'AISettings.declared.openOwnerConfiguration')}
              </Button>
            </div>
          ) : null}
          {configReadFailed ? (
            <div className="mt-3 rounded-[var(--nimi-radius-md)] border border-[var(--nimi-border-subtle)] bg-[var(--nimi-surface-panel)] px-4 py-3" role="status">
              <p className="text-[13px] font-semibold text-[var(--nimi-text-primary)]">
                {t('AISettings.declared.loadFailed')}
              </p>
              <p className="mt-1 text-[12px] leading-5 text-[var(--nimi-text-muted)]">
                {t(postureReady ? 'AISettings.declared.loadFailedGuidance' : 'AISettings.declared.waitingForAccess')}
              </p>
              {hasAnyRetainedSnapshot ? <p className="mt-1 text-[12px] leading-5 text-[var(--nimi-text-muted)]">{t('AISettings.declared.stale')}</p> : null}
              <Button type="button" tone="secondary" size="sm" className="mt-3" disabled={refreshing} onClick={() => void refresh()}>
                {t('AISettings.declared.retry')}
              </Button>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--nimi-text-muted)]">
                  {t('AISettings.access.technicalDetails')}
                </summary>
                <p className="mt-1 break-words text-xs leading-5 text-[var(--nimi-text-muted)]">{aiConfigReasonCode}</p>
              </details>
            </div>
          ) : null}
          {ownerHandoffFailure ? (
            <div className="mt-3 rounded-[var(--nimi-radius-md)] border border-[color-mix(in_srgb,var(--nimi-status-warning)_28%,var(--nimi-border-subtle))] bg-[color-mix(in_srgb,var(--nimi-status-warning)_7%,var(--nimi-surface-panel))] px-4 py-3" role="alert">
              <p className="text-[13px] font-semibold text-[var(--nimi-text-primary)]">
                {t('AISettings.declared.ownerHandoffFailed')}
              </p>
              <p className="mt-1 text-[12px] leading-5 text-[var(--nimi-text-secondary)]">
                {t('AISettings.declared.ownerHandoffFallback')}
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--nimi-text-muted)]">
                  {t('AISettings.access.technicalDetails')}
                </summary>
                <p className="mt-1 break-words text-xs leading-5 text-[var(--nimi-text-muted)]">{ownerHandoffFailure}</p>
              </details>
            </div>
          ) : null}
        </Surface>

        <Surface tone="card" material="solid" elevation="base" padding="lg" className="parentos-radius-xl p-5">
          <h2 className="text-[16px] font-bold text-[var(--nimi-text-primary)]">{i18nText('AISettings.features.title')}</h2>
          <p className="mt-0.5 text-[13px] leading-[1.6] text-[var(--nimi-text-muted)]">
            {i18nText('AISettings.features.description')}
          </p>
          <p className="mt-2 text-[12px] leading-5 text-[var(--nimi-text-muted)]">
            {t('AISettings.features.configurationHint')}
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

import { getNimiShell } from '@nimiplatform/app-shell';
import type { ChildProfile } from '../../app-shell/app-store.js';
import { getGrowthReports, insertGrowthReport } from '../../bridge/sqlite-bridge.js';
import { isoNow, ulid } from '../../bridge/ulid.js';
import { generateNarrativeReport } from './narrative-prompt.js';
import { catchLog } from '../../infra/telemetry/catch-log.js';
import { hasReportTextRuntime, loadReportDomainData } from './report-ai-refresh.js';
import { findNextEligibleRollingReportPeriod, requireValidGrowthReports } from './report-cycle.js';
import { buildStructuredGrowthReport } from './structured-report.js';

const inFlightByChild = new Map<string, Promise<string | null>>();

function createScopedAbort(signal?: AbortSignal) {
  const controller = new AbortController();
  const scopeSignal = getNimiShell()?.scope?.signal;
  const abort = () => controller.abort();
  if (signal?.aborted || scopeSignal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', abort, { once: true });
    scopeSignal?.addEventListener('abort', abort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      signal?.removeEventListener('abort', abort);
      scopeSignal?.removeEventListener('abort', abort);
    },
  };
}

async function generateNextEligibleMonthlyReport(
  child: ChildProfile,
  options?: { signal?: AbortSignal },
): Promise<string | null> {
  const scoped = createScopedAbort(options?.signal);
  try {
    if (scoped.signal.aborted) return null;
    const existing = await getGrowthReports(child.childId);
    if (scoped.signal.aborted) return null;
    const period = findNextEligibleRollingReportPeriod(child.createdAt, existing);
    if (!period) return null;

    const now = isoNow();
    const data = await loadReportDomainData(child.childId);
    if (scoped.signal.aborted) return null;

    let report: Awaited<ReturnType<typeof generateNarrativeReport>> | ReturnType<typeof buildStructuredGrowthReport> | null = null;
    if (await hasReportTextRuntime()) {
      if (scoped.signal.aborted) return null;
      try {
        report = await generateNarrativeReport(child, { start: period.periodStart, end: period.periodEnd }, data, scoped.signal);
      } catch (error) {
        if (scoped.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
          return null;
        }
        catchLog('reports', 'action:auto-generate-narrative-report-failed', 'warn')(error);
      }
    }
    if (scoped.signal.aborted) return null;

    if (!report) {
      report = buildStructuredGrowthReport({
        child,
        reportType: 'monthly',
        now,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        measurements: data.measurements,
        milestones: data.milestones,
        vaccines: data.vaccines,
        journalEntries: data.journalEntries,
        reminderStates: data.reminderStates,
      });
    }

    // Runtime narration can take time. Re-check immediately before persistence so
    // route changes or a second surface cannot produce the same period twice.
    const latest = requireValidGrowthReports(child.createdAt, await getGrowthReports(child.childId));
    if (scoped.signal.aborted) return null;
    if (latest.some((item) => item.reportType === 'monthly' && item.periodStart === period.periodStart)) {
      return null;
    }

    const reportId = ulid();
    await insertGrowthReport({
      reportId, childId: child.childId, reportType: report.reportType,
      periodStart: report.periodStart, periodEnd: report.periodEnd,
      ageMonthsStart: report.ageMonthsStart, ageMonthsEnd: report.ageMonthsEnd,
      content: JSON.stringify(report.content), generatedAt: now, now,
    });

    return reportId;
  } finally {
    scoped.dispose();
  }
}

export function autoGenerateMonthlyReport(
  child: ChildProfile,
  options?: { signal?: AbortSignal },
): Promise<string | null> {
  const existing = inFlightByChild.get(child.childId);
  if (existing) return existing;

  const pending = generateNextEligibleMonthlyReport(child, options).finally(() => {
    inFlightByChild.delete(child.childId);
  });
  inFlightByChild.set(child.childId, pending);
  return pending;
}

export interface ParentOSDesktopInvalidationHost {
  onSessionInvalidated(listener: () => void): () => void;
}

export interface ParentOSDesktopInvalidationSession {
  disconnectRuntime(): void;
  recheck(): Promise<void>;
}

const desktopInvalidationListeners = new Set<() => void>();

/**
 * Subscribes renderer features to desktop session invalidation without
 * registering additional listeners on `window.parentOSHost`.
 */
export function onDesktopSessionInvalidated(listener: () => void): () => void {
  desktopInvalidationListeners.add(listener);
  return () => {
    desktopInvalidationListeners.delete(listener);
  };
}

/**
 * Stops the ended session's runtime scope synchronously so no in-flight AI or
 * publication work can outlive invalidation, then rechecks auth posture so
 * stale identity clears or an account switch triggers a clean reload without
 * waiting for a window focus cycle.
 */
export function bindDesktopSessionInvalidation(
  host: ParentOSDesktopInvalidationHost | undefined,
  session: ParentOSDesktopInvalidationSession,
): (() => void) | undefined {
  return host?.onSessionInvalidated(() => {
    session.disconnectRuntime();
    for (const listener of [...desktopInvalidationListeners]) {
      try {
        listener();
      } catch {
        // Best-effort feature teardown; still run remaining listeners and auth recheck.
      }
    }
    void session.recheck().catch(() => undefined);
  });
}

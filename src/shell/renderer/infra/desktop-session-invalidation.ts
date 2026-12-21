export interface ParentOSDesktopInvalidationHost {
  onSessionInvalidated(listener: () => void): () => void;
}

export interface ParentOSDesktopInvalidationSession {
  disconnectRuntime(): void;
  recheck(): Promise<void>;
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
    void session.recheck().catch(() => undefined);
  });
}

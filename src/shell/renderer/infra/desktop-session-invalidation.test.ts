import { describe, expect, it, vi } from 'vitest';
import {
  bindDesktopSessionInvalidation,
  type ParentOSDesktopInvalidationHost,
} from './desktop-session-invalidation.js';

describe('bindDesktopSessionInvalidation', () => {
  it('synchronously disconnects runtime before triggering auth recheck on session invalidation', async () => {
    const order: string[] = [];
    let listener: (() => void) | null = null;
    const unsubscribe = vi.fn(() => {
      listener = null;
    });
    const host: ParentOSDesktopInvalidationHost = {
      onSessionInvalidated(cb) {
        listener = cb;
        return unsubscribe;
      },
    };
    const session = {
      disconnectRuntime: vi.fn(() => {
        order.push('disconnectRuntime');
      }),
      recheck: vi.fn(async () => {
        order.push('recheck');
      }),
    };

    const stop = bindDesktopSessionInvalidation(host, session);
    expect(listener).not.toBeNull();

    listener!();
    expect(order).toEqual(['disconnectRuntime', 'recheck']);
    expect(session.disconnectRuntime).toHaveBeenCalledTimes(1);
    expect(session.recheck).toHaveBeenCalledTimes(1);

    stop?.();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(listener).toBeNull();
  });

  it('handles missing host and swallows rejected recheck after disconnect', async () => {
    const session = {
      disconnectRuntime: vi.fn(),
      recheck: vi.fn().mockRejectedValue(new Error('bridge closed')),
    };

    expect(bindDesktopSessionInvalidation(undefined, session)).toBeUndefined();

    let listener: (() => void) | null = null;
    bindDesktopSessionInvalidation(
      {
        onSessionInvalidated(cb) {
          listener = cb;
          return () => { listener = null; };
        },
      },
      session,
    );

    expect(() => listener?.()).not.toThrow();
    await Promise.resolve();
    expect(session.disconnectRuntime).toHaveBeenCalledTimes(1);
    expect(session.recheck).toHaveBeenCalledTimes(1);
  });
});

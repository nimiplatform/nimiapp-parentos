import { describe, expect, it, vi } from 'vitest';
import {
  bindDesktopSessionInvalidation,
  onDesktopSessionInvalidated,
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

  it('notifies desktop invalidation subscribers synchronously after disconnect and isolates subscriber errors', async () => {
    const order: string[] = [];
    const hostListeners = new Set<() => void>();
    const session = {
      disconnectRuntime: vi.fn(() => {
        order.push('disconnectRuntime');
      }),
      recheck: vi.fn(async () => {
        order.push('recheck');
      }),
    };

    const stopBad = onDesktopSessionInvalidated(() => {
      order.push('badListener');
      throw new Error('teardown failed');
    });
    const stopGood = onDesktopSessionInvalidated(() => {
      order.push('goodListener');
    });

    bindDesktopSessionInvalidation(
      {
        onSessionInvalidated(cb) {
          hostListeners.add(cb);
          return () => { hostListeners.delete(cb); };
        },
      },
      session,
    );

    const triggerHostInvalidation = () => {
      for (const listener of [...hostListeners]) {
        listener();
      }
    };

    expect(() => triggerHostInvalidation()).not.toThrow();
    expect(order).toEqual(['disconnectRuntime', 'badListener', 'goodListener', 'recheck']);

    stopBad();
    stopGood();
    order.length = 0;

    triggerHostInvalidation();
    expect(order).toEqual(['disconnectRuntime', 'recheck']);
  });
});

import { useEffect, useRef } from 'react';
import { useParentOSNavigation } from '../../app-shell/app-navigation.js';
import { nimiToast } from '@nimiplatform/kit/ui';
import { useAppStore } from '../../app-shell/app-store.js';
import { useParentOSScope } from '../../infra/parentos-nimi-client.js';
import { i18nText } from '../../i18n/index.js';
import {
  beginReminderActivitySession,
  endReminderActivitySession,
  registerReminderOpenHandler,
  requestReminderActivitySync,
  retryReminderActivity,
  subscribeReminderActivitySync,
} from './reminder-activity.js';

export function ReminderActivityBridge() {
  const owner = useParentOSNavigation();
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const activeChildId = useAppStore((state) => state.activeChildId);
  const children = useAppStore((state) => state.children);

  const scope = useParentOSScope();
  useEffect(() => {
    if (!scope || scope.signal.aborted) return;
    beginReminderActivitySession((childId) => useAppStore.getState().children.find((child) => child.childId === childId));
    const registration = registerReminderOpenHandler({
      openReminder: (childId, focus) => ownerRef.current.switchChild(childId, { id: '/reminders', focus }),
    });
    return () => {
      void registration.stop();
      endReminderActivitySession();
    };
  }, [scope]);

  useEffect(() => {
    if (scope && activeChildId) requestReminderActivitySync(activeChildId);
  }, [activeChildId, children, scope]);

  useUnsyncedReminderNotice();
  return null;
}

function useUnsyncedReminderNotice() {
  useEffect(() => {
    let toastId: string | null = null;
    let shown = 0;
    const show = (count: number) => {
      if (toastId) nimiToast.dismiss(toastId);
      toastId = nimiToast.warning(i18nText('Reminders.activity.unsynced'), {
        sticky: true,
        action: {
          label: i18nText('Reminders.activity.retryNow'),
          onClick: () => {
            void retryReminderActivity().then((remaining) => { if (remaining) show(remaining); }).catch(() => show(shown));
          },
        },
      });
      shown = count;
    };
    const unsubscribe = subscribeReminderActivitySync((count) => {
      if (count === 0) {
        if (toastId) nimiToast.dismiss(toastId);
        toastId = null;
        shown = 0;
      } else if (shown === 0) {
        show(count);
      }
    });
    return () => {
      unsubscribe();
      if (toastId) nimiToast.dismiss(toastId);
    };
  }, []);
}

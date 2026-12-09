import { z } from 'zod';
import { rpc } from '@/services/api';

/** VAPID public key for browser push. Without it only email reminders are offered. */
const VAPID = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';

export const reminderSchema = z.object({ on: z.boolean(), email: z.boolean(), push: z.number(), hour: z.number(), timezone: z.string() });
export type Reminder = z.infer<typeof reminderSchema>;

const tz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

export const reminderApi = {
  get: () => rpc('get_reminder', {}, reminderSchema),
  set: (on: boolean) => rpc('set_reminder', { p_on: on, p_timezone: tz() }, reminderSchema),
};

/** True when this browser can receive push reminders (and the site has a push key). */
export function pushSupported(): boolean {
  return !!VAPID && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function keyBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Asks for notification permission, subscribes this browser and saves it. Throws 'push_denied' when refused. */
export async function enablePush(): Promise<Reminder> {
  if (!pushSupported()) throw new Error('push_unsupported');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('push_denied');
  const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) as BufferSource }));
  const j = sub.toJSON();
  return rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_timezone: tz() }, reminderSchema);
}

/** 'granted', 'denied', 'default', or 'unsupported' when this browser cannot get push reminders. */
export function pushPermission(): NotificationPermission | 'unsupported' {
  return pushSupported() ? Notification.permission : 'unsupported';
}

/**
 * Keeps this browser's push subscription saved while the reminder is on (Ahmad 2026-12-08). Browsers rotate or drop
 * subscriptions, and a subscription the server dropped (404/410) is gone for good, so once a day, when permission is
 * already granted, subscribe again if needed and save it. Never asks for permission.
 */
export async function refreshPush(r: Reminder): Promise<Reminder | null> {
  if (!r.on || pushPermission() !== 'granted') return null;
  const day = new Date().toISOString().slice(0, 10);
  const key = 'kz-push-refresh';
  try {
    if (localStorage.getItem(key) === day) return null;
    localStorage.setItem(key, day);
  } catch {
    return null;
  }
  try {
    // Check the saved setting first: saving a subscription turns the reminder on, so a stale "on" must not undo an
    // opt-out made in another tab.
    if (!(await reminderApi.get()).on) return null;
    return await enablePush();
  } catch {
    return null;
  }
}

/** Turns reminders off everywhere and removes this browser's subscription. */
export async function disableReminders(): Promise<Reminder> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    /* the server side is what matters */
  }
  return reminderApi.set(false);
}

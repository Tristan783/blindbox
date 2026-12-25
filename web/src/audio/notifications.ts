import type { BlindTestItem } from '../types/catalog';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function showRevealNotification(
  item: BlindTestItem,
  categoryLabel: string,
): void {
  if (!isNotificationSupported() || Notification.permission !== 'granted') return;

  const title =
    item.releaseYear !== null
      ? `${item.titleFr} (${item.releaseYear})`
      : item.titleFr;
  const body = item.artist
    ? `${item.trackTitle} — ${item.artist} • ${categoryLabel}`
    : `${item.trackTitle} • ${categoryLabel}`;

  try {
    const notification = new Notification(title, {
      body,
      tag: 'blindbox-reveal',
      icon: item.imageUrl ?? './icon.svg',
      silent: true,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration.showNotification().
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            tag: 'blindbox-reveal',
            icon: item.imageUrl ?? './icon.svg',
            silent: true,
          }),
        )
        .catch(() => {});
    }
  }
}

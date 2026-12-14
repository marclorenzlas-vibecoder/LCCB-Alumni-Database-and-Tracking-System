const SEEN_EVENT_NAME = 'notifications:seen-updated';

const getSeenStorageKey = (user) => {
  const idPart = user?.id ? String(user.id) : '';
  const emailPart = user?.email ? String(user.email).trim().toLowerCase() : '';
  const identity = emailPart || idPart || 'guest';
  return `notifications_last_seen_at:${identity}`;
};

export const getLatestNotificationTimestamp = (notifications = []) => {
  if (!Array.isArray(notifications) || notifications.length === 0) return 0;
  let latest = 0;
  for (const n of notifications) {
    const ts = new Date(n?.created_at || 0).getTime();
    if (Number.isFinite(ts) && ts > latest) {
      latest = ts;
    }
  }
  return latest;
};

export const getNotificationsLastSeenAt = (user) => {
  try {
    const raw = localStorage.getItem(getSeenStorageKey(user));
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
};

export const markNotificationsSeenNow = (user, notifications = []) => {
  const latestTs = getLatestNotificationTimestamp(notifications);
  const nextSeenAt = Math.max(Date.now(), latestTs);
  try {
    localStorage.setItem(getSeenStorageKey(user), String(nextSeenAt));
  } catch {
    // Ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(SEEN_EVENT_NAME, { detail: { seenAt: nextSeenAt } }));
  } catch {
    // Ignore SSR/non-browser environments
  }
  return nextSeenAt;
};

export const countUnseenNotifications = (notifications = [], user = null) => {
  if (!Array.isArray(notifications) || notifications.length === 0) return 0;
  const lastSeenAt = getNotificationsLastSeenAt(user);
  return notifications.reduce((count, n) => {
    if (!n || n.is_read) return count;
    const createdAt = new Date(n.created_at || 0).getTime();
    if (!lastSeenAt || (Number.isFinite(createdAt) && createdAt > lastSeenAt)) {
      return count + 1;
    }
    return count;
  }, 0);
};

export const subscribeToNotificationsSeen = (callback) => {
  const handler = () => callback();
  window.addEventListener(SEEN_EVENT_NAME, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SEEN_EVENT_NAME, handler);
    window.removeEventListener('storage', handler);
  };
};

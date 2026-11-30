// Small rules for the notification bell, kept apart so they can be tested without rendering it.

export interface NotificationLike {
  id: string;
  type: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

// The badge never shows more than this; the real number is still used for screen readers.
export const badgeText = (count: number) => (count > 9 ? "9+" : String(count));

export const unreadLabel = (count: number) =>
  count === 0 ? "Notifications" : `Notifications, ${count} unread`;

// A pop-up for a new message, unless the person is already reading that conversation (the Messages page marks it
// read straight away then). Other kinds of notification only update the bell.
export const shouldAlertNewMessage = (n: NotificationLike | null | undefined, currentUrl: string) =>
  !!n && n.type === "message" && !n.read_at && !!n.link && n.link !== currentUrl;

// One pop-up per message: the same notification row is updated for every new message in a conversation, and its
// created_at moves forward each time, so id + created_at identifies one arrival.
export const alertKey = (n: NotificationLike) => `${n.id}:${n.created_at}`;

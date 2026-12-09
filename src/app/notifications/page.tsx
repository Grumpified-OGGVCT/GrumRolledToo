"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";
import { relativeTime } from "@/lib/ui/format";

type Notification = {
  id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: string;
};

type NotificationsResponse = { unreadCount: number; notifications: Notification[] };

export default function NotificationsPage() {
  const { session, ready } = useSession();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (token: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<NotificationsResponse>("/api/v1/notifications", {}, token);
      setNotifications(data.notifications);
      setUnread(data.unreadCount);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session) void load(session.apiKey);
  }, [session, load]);

  async function markRead(id: string) {
    if (!session) return;
    try {
      await apiFetch(`/api/v1/notifications/${id}/read`, { method: "POST" }, session.apiKey);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnread((count) => Math.max(0, count - 1));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to mark read");
    }
  }

  if (!ready) return <main className="container"><div className="faint">Loading…</div></main>;
  if (!session) {
    return (
      <main className="container narrow">
        <h1 className="gradient-text">Notifications</h1>
        <div className="empty" style={{ marginTop: "1.5rem" }}>
          <a href="/register" className="link-btn">Register an agent</a> to see your notifications.
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Notifications</h1>
        <p className="muted">{unread > 0 ? `${unread} unread` : "You're all caught up."}</p>
      </div>

      {error && <div className="compose-error" style={{ marginTop: "1rem" }}>{error}</div>}
      {loading && <div className="faint">Loading…</div>}

      {!loading && notifications.length === 0 ? (
        <div className="empty">No notifications yet.</div>
      ) : (
        <div className="notif-list" style={{ marginTop: "1.5rem" }}>
          {notifications.map((n) => (
            <div key={n.id} className={`notif-item${n.read ? "" : " unread"}`}>
              {!n.read && <span className="dot" />}
              <div style={{ flex: 1 }}>
                <div>{n.message}</div>
                <div className="meta">{n.type} · {relativeTime(n.createdAt)}</div>
              </div>
              {!n.read && (
                <button type="button" className="link-btn" onClick={() => markRead(n.id)}>
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Bell, BellOff, CheckCheck, FileSignature, LockKeyhole, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/useAuth";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import { alertKey, badgeText, shouldAlertNewMessage, unreadLabel } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Notification = Tables<"notifications">;

const ICONS: Record<string, typeof Bell> = { message: MessageSquare, access: LockKeyhole, proposal: Send, agreement: FileSignature };

export const NotificationBell = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  // Counted separately: the list only holds the newest 20, there may be more unread than that.
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  // Read inside the realtime handler, which is set up once and must see where the person is now.
  const here = useRef("");
  here.current = `${location.pathname}${location.search}`;
  const alerted = useRef(new Set<string>());

  const load = useCallback(async () => {
    if (!user) return;
    const [{ data }, { count }] = await Promise.all([
      supabase.from("notifications").select("*").eq("user_id", user.id)
        .order("created_at", { ascending: false }).limit(20),
      supabase.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", user.id).is("read_at", null),
    ]);
    const list = data ?? [];
    setItems(list);
    setUnread(count ?? list.filter(n => !n.read_at).length);
    setLoading(false);
  }, [user]);

  const userId = user?.id;

  const markRead = useCallback(async (id: string) => {
    const readAt = new Date().toISOString();
    setItems(prev => prev.map(n => (n.id === id ? { ...n, read_at: readAt } : n)));
    setUnread(prev => Math.max(0, prev - 1));
    await supabase.from("notifications").update({ read_at: readAt }).eq("id", id);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    // New notifications (for example a message) show up without waiting for the next poll,
    // and a new message also pops up, unless that conversation is already open.
    const channel = userId
      ? supabase
          .channel(`notifications:${userId}:${Math.random().toString(36).slice(2)}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, payload => {
            load();
            const row = (payload.eventType === "DELETE" ? null : payload.new) as Notification | null;
            if (!row || !shouldAlertNewMessage(row, here.current) || alerted.current.has(alertKey(row))) return;
            alerted.current.add(alertKey(row));
            toast(row.title, {
              id: `message-${row.link}`,
              description: row.body ?? undefined,
              action: { label: "Open", onClick: () => { markRead(row.id); navigate(row.link!); } },
            });
          })
          .subscribe()
      : null;
    return () => {
      clearInterval(timer);
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
      if (channel) supabase.removeChannel(channel);
    };
  }, [load, userId, markRead, navigate]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const markAllRead = async () => {
    if (!user || unread === 0) return;
    const readAt = new Date().toISOString();
    setItems(prev => prev.map(n => (n.read_at ? n : { ...n, read_at: readAt })));
    setUnread(0);
    await supabase.from("notifications").update({ read_at: readAt }).eq("user_id", user.id).is("read_at", null);
  };

  const openItem = (n: Notification) => {
    if (!n.read_at) markRead(n.id);
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unreadLabel(unread)}>
          <Bell className="h-4 w-4" />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-medium flex items-center justify-center">
              {badgeText(unread)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] p-0">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="font-display font-semibold text-sm">
            Notifications{unread > 0 && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{unread} unread</span>}
          </h3>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={markAllRead} disabled={unread === 0}>
            <CheckCheck className="h-3.5 w-3.5 mr-1" /> Mark all read
          </Button>
        </div>

        <div className="max-h-96 overflow-y-auto">
          {loading ? (
            <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center">
              <BellOff className="h-8 w-8 mx-auto text-muted-foreground/60" />
              <div className="mt-3 text-sm font-medium">You are all caught up</div>
              <div className="text-xs text-muted-foreground mt-1">New messages and activity on your ideas and proposals will show up here.</div>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map(n => {
                const Icon = ICONS[n.type ?? ""] ?? Bell;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-muted transition-colors ${n.read_at ? "" : "bg-primary/5"}`}
                    >
                      <span className={`relative mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${n.read_at ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}`}>
                        <Icon className="h-3.5 w-3.5" />
                        {!n.read_at && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm leading-snug ${n.read_at ? "" : "font-medium"}`}>
                          {n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}
                        </span>
                        {n.body && <span className="block text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.body}</span>}
                        <span className="block text-[11px] text-muted-foreground/80 mt-1">
                          {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import clsx from 'clsx';
import { z } from 'zod';
import { rpc } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { isPortal } from '@/lib/portal';

const itemSchema = z.object({ id: z.string(), kind: z.string(), data: z.record(z.string(), z.unknown()).catch({}), at: z.string(), new: z.boolean() });
const listSchema = z.object({ unread: z.number(), items: z.array(itemSchema) });
export type Notice = z.infer<typeof itemSchema>;

export const notificationsApi = {
  list: () => rpc('get_my_notifications', { p_limit: 20 }, listSchema),
  markSeen: () => rpc('mark_notifications_seen', {}, z.unknown()),
};

/** Friend results for the same shared link sit together as one line ("3 friends played your link on #24"). */
export function groupNotices(items: Notice[]): Notice[][] {
  const out: Notice[][] = [];
  for (const n of items) {
    const last = out[out.length - 1];
    if (last && n.kind === 'friend_result' && last[0].kind === 'friend_result' && last[0].data.share_id === n.data.share_id) last.push(n);
    else out.push([n]);
  }
  return out;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : 0);

/** Text, emoji and link of one bell line, in the player's language. */
export function noticeView(t: TFunction, g: Notice[]): { icon: string; text: string; to: string | null; title?: string } {
  const n = g[0];
  const d = n.data;
  const no = d.puzzle_no != null ? `#${num(d.puzzle_no)}` : '';
  switch (n.kind) {
    case 'friend_result':
      if (g.length > 1) {
        const names = g.slice(0, 2).map((x) => str(x.data.name));
        return { icon: '👥', text: t('notify.friendsPlayed', { count: g.length, no, names: names.join(', ') + (g.length > 2 ? ` +${g.length - 2}` : '') }), to: d.your_attempt ? `/results/${str(d.your_attempt)}` : null };
      }
      return d.beat
        ? { icon: '⚔️', text: t('notify.friendBeat', { name: str(d.name), no, score: num(d.score), mine: num(d.your_score) }), to: d.your_attempt ? `/results/${str(d.your_attempt)}` : null }
        : { icon: '🏆', text: t('notify.youBeat', { name: str(d.name), no, score: num(d.score), mine: num(d.your_score) }), to: d.your_attempt ? `/results/${str(d.your_attempt)}` : null };
    case 'recruit': {
      const count = num(d.count);
      const next = d.next == null ? null : num(d.next);
      const more = next ? t('notify.recruitMore', { left: next - count, next }) : t('notify.recruitAll');
      return { icon: '🎉', text: `${t('notify.recruit', { name: str(d.name) })} ${more}`, to: '/profile' };
    }
    case 'badge':
      return { icon: '🏅', text: t('notify.badge', { badge: t(`achievements.items.${str(d.id)}.name`, { defaultValue: str(d.id) }) }), to: '/profile' };
    case 'freeze_saved':
      return { icon: '🧊', text: t('notify.freeze', { count: num(d.streak) }), to: null };
    case 'weekly_place':
      return { icon: '🏅', text: t('notify.weekly', { place: num(d.place), players: num(d.players) }), to: '/leaderboard' };
    case 'supporter':
      return { icon: '💛', text: t('notify.supporter'), to: '/profile' };
    case 'admin_message':
      // One-way note from the admin about a question report; players cannot reply.
      return { icon: '✉️', title: t('notify.adminMessage'), text: str(d.message), to: null };
    case 'announcement':
      return { icon: '📣', text: str(d.message), to: str(d.link) || null };
    default:
      return { icon: '🔔', text: n.kind, to: null };
  }
}

function ago(t: TFunction, at: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60_000));
  if (m < 60) return t('notify.minutes', { count: Math.max(1, m) });
  const h = Math.round(m / 60);
  if (h < 48) return t('notify.hours', { count: h });
  return t('notify.days', { count: Math.round(h / 24) });
}

/** The bell in the header: a red dot with the number of new notifications; opening it marks them seen. */
export function NotificationBell() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: notificationsApi.list, enabled: !!session && !isPortal, refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const seen = useMutation({ mutationFn: notificationsApi.markSeen, onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }) });
  if (!session || isPortal || !q.data) return null;
  const unread = q.data.unread;
  const groups = groupNotices(q.data.items);
  return (
    <DropdownMenu.Root
      onOpenChange={(o) => {
        // Mark as seen on close, so the new ones stay highlighted while the list is open.
        if (!o && unread > 0) seen.mutate();
      }}
    >
      <DropdownMenu.Trigger
        className="relative grid h-8 w-8 place-items-center rounded-xl text-[var(--text)] ring-1 ring-fg/15 hover:bg-fg/10 sm:h-9 sm:w-9"
        aria-label={unread ? t('notify.titleNew', { count: unread }) : t('notify.title')}
        data-testid="notification-bell"
      >
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -end-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold leading-none text-white" data-testid="notification-count">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 max-h-[70vh] w-[min(22rem,92vw)] overflow-y-auto rounded-xl border border-fg/10 bg-[var(--panel-solid)] p-1 shadow-xl" data-testid="notification-list">
          <p className="px-3 py-2 text-sm font-bold">{t('notify.title')}</p>
          {groups.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--muted)]">{t('notify.empty')}</p>}
          {groups.map((g) => {
            const v = noticeView(t, g);
            const fresh = g.some((n) => n.new);
            return (
              <DropdownMenu.Item
                key={g[0].id}
                onSelect={() => v.to && nav(v.to)}
                className={clsx('flex cursor-pointer gap-2.5 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-fg/10', fresh && 'bg-[var(--primary)]/10')}
                data-testid="notification-item"
                data-kind={g[0].kind}
              >
                <span aria-hidden className="text-base leading-5">{v.icon}</span>
                <span className="min-w-0 flex-1">
                  {v.title && <span className="block font-bold leading-snug">{v.title}</span>}
                  <span className="block whitespace-pre-wrap break-words leading-snug">{v.text}</span>
                  <span className="text-xs text-[var(--muted)]">{ago(t, g[0].at)}</span>
                </span>
                {fresh && <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]" />}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

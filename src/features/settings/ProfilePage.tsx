import { ReminderSettings } from '@/features/reminders/ReminderSettings';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type Achievement, type HistoryPage, type ProfileData } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Badge, Button, buttonClass, Card, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { LANGUAGES } from '@/i18n';
import { toAppError } from '@/lib/errors';
import { formatDate } from '@/utils/format';
import { COUNTRIES, countryName } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { BadgeArt } from '@/features/achievements/BadgeArt';
import { ACHIEVEMENTS_KEY, useAchievements } from '@/features/achievements/AchievementUnlocks';
import { Avatar } from '@/features/avatars/Avatar';
import { AVATARS, DEFAULT_AVATAR } from '@/features/avatars/avatars';
import { isPortal } from '@/lib/portal';

type HistoryItem = HistoryPage['items'][number];
const HISTORY_PAGE = 10;

const pct = (won: number, played: number) => (played > 0 ? `${Math.round((100 * won) / played)}%` : '—');

export default function ProfilePage() {
  const { t, i18n } = useTranslation();
  const { profile, session, isGuest } = useAuth();
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats });
  const prof = useQuery({ queryKey: ['my-profile'], queryFn: api.profile });
  const ach = useAchievements();
  const [picking, setPicking] = useState(false);
  if (!profile) return <PageSpinner />;
  const featured = ach.data?.items.find((i) => i.id === ach.data?.featured && i.unlocked_at) ?? null;
  const p = prof.data;
  const s = stats.data;
  const cells: [string, string | number, string][] = p
    ? [
        [t('profile.played'), p.played, 'played'],
        [t('profile.won'), p.won, 'won'],
        [t('profile.winRate'), pct(p.won, p.played), 'win-rate'],
        [t('profile.streak'), p.streak, 'streak'],
        [t('profile.worldWins'), p.world_won, 'world-wins'],
        [t('profile.continentWins'), p.continent_won, 'continent-wins'],
        [t('profile.bestAccuracy'), s?.best_accuracy != null ? `${s.best_accuracy}%` : '—', 'best-accuracy'],
        [t('profile.perfect'), s?.perfect_games ?? '—', 'perfect'],
      ]
    : [];
  const unlockedCount = ach.data?.items.filter((i) => i.unlocked_at).length ?? 0;

  return (
    <div className="space-y-6 cz-fade">
      <Card className="flex flex-wrap items-center gap-4" data-testid="profile-header">
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="group relative shrink-0 rounded-full ring-2 ring-[var(--primary)]/30 transition hover:ring-[var(--primary)] focus-visible:ring-[var(--primary)]"
          aria-label={t('profile.changeAvatar')}
          title={t('profile.changeAvatar')}
          data-testid="profile-avatar"
        >
          <Avatar id={profile.avatar} size={80} className="block" />
          <span aria-hidden className="absolute -bottom-0.5 -end-0.5 grid h-7 w-7 place-items-center rounded-full bg-[var(--panel-solid)] text-sm shadow ring-1 ring-fg/15 transition group-hover:scale-110">
            ✎
          </span>
        </button>
        <AvatarPicker open={picking} current={profile.avatar ?? DEFAULT_AVATAR} onClose={() => setPicking(false)} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl sm:text-3xl" data-testid="profile-name">{profile.display_name}</h1>
          <p className="text-sm text-[var(--muted)]">{isGuest ? t('guest.guest') : session?.user.email}</p>
          {profile.country && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm" data-testid="profile-country">
              <Flag id={profile.country} size={16} /> {countryName(profile.country, i18n.language)}
            </p>
          )}
          {featured && (
            <p className="mt-1 text-sm" data-testid="profile-featured">
              <span className="text-[var(--muted)]">{t('achievements.featured')}: </span>
              <span className="font-semibold">{t(`achievements.items.${featured.id}.name`, { defaultValue: featured.id })}</span>
            </p>
          )}
        </div>
        {ach.data && (
          <a href="#badges" onClick={(e) => { e.preventDefault(); document.getElementById('badges')?.scrollIntoView({ behavior: 'smooth' }); }} className="text-sm font-semibold text-[var(--primary)] hover:underline">
            {t('achievements.countLabel', { unlocked: unlockedCount, total: ach.data.items.length })}
          </a>
        )}
      </Card>

      {isGuest && !isPortal && (
        <Card className="flex flex-wrap items-center justify-between gap-3" data-testid="profile-guest-note">
          <p className="text-sm">{t('profile.guestNote')}</p>
          <Link to="/register?next=%2Fprofile" className={buttonClass('primary', 'sm')}>{t('nav.register')}</Link>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-display text-xl">{t('profile.stats')}</h2>
          {prof.isLoading ? (
            <PageSpinner />
          ) : prof.error ? (
            <ErrorBox error={prof.error} onRetry={() => prof.refetch()} />
          ) : (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="stats">
              {cells.map(([k, v, id]) => (
                <div key={id} data-testid={`stat-${id}`}>
                  <dt className="text-xs text-[var(--muted)]">{k}</dt>
                  <dd className="cz-num text-2xl">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
        <Card>
          <h2 className="mb-4 font-display text-xl">{t('profile.regions')}</h2>
          {p ? <Regions p={p} /> : prof.isLoading ? <PageSpinner /> : null}
        </Card>
      </div>

      <Card id="badges" className="scroll-mt-20">
        <h2 className="mb-4 font-display text-xl">{t('achievements.title')}</h2>
        {ach.isLoading ? <PageSpinner /> : ach.error ? <ErrorBox error={ach.error} onRetry={() => ach.refetch()} /> : ach.data ? <BadgeCollection items={ach.data.items} featured={ach.data.featured} /> : null}
      </Card>

      <Card>
        <h2 className="mb-4 font-display text-xl">{t('profile.history')}</h2>
        <MyHistory />
      </Card>

      {!isGuest && <SettingsForm />}
      {/* Reminders need an email sign-in or push, neither of which a portal build offers. */}
      {!isPortal && <ReminderSettings />}
    </div>
  );
}

export function Regions({ p }: { p: Pick<ProfileData, 'regions'> }) {
  const { t } = useTranslation();
  return (
    <ul className="space-y-3" data-testid="region-stats">
      {p.regions.map((r) => {
        const rate = r.played ? r.won / r.played : 0;
        return (
          <li key={r.continent} data-testid={`region-${r.continent}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{t(`modes.${r.continent}`)}</span>
              <span className="text-[var(--muted)]">
                {t('profile.regionLine', { won: r.won, played: r.played })} · {t('profile.best')} {r.best_score ?? '—'}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-fg/10" role="presentation">
              <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${Math.round(rate * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function History({ items }: { items: HistoryItem[] }) {
  const { t, i18n } = useTranslation();
  if (items.length === 0) return <p className="text-sm text-[var(--muted)]">{t('profile.noHistory')}</p>;
  return (
    <ul className="divide-y divide-fg/10" data-testid="game-history">
      {items.map((h, i) => {
        const date = h.schedule_date ?? h.finished_at?.slice(0, 10);
        const place = h.mode === 'world' ? t('modes.world') : t(`modes.${h.continent ?? 'continent'}`);
        const what = h.retired ? t('profile.retired') : h.kind === 'daily' ? t('profile.dailyPuzzle', { place }) : place;
        const label = h.practice && !h.retired ? `${what} · ${t('game.recovery')}` : what;
        const row = (
          <>
            <span className="w-24 shrink-0 text-xs text-[var(--muted)]">{date ? formatDate(date, i18n.language) : '—'}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{label}</span>
            <Badge tone={h.status === 'won' ? 'good' : 'bad'}>{t(h.status === 'won' ? 'profile.outcomeWon' : 'profile.outcomeLost')}</Badge>
            <span className="cz-num w-16 text-end text-sm">
              {h.score ?? 0}/{h.starting_points}
            </span>
          </>
        );
        // Another player's history has no attempt ids, so it is not clickable.
        return (
          <li key={h.attempt_id ?? `${h.finished_at}-${i}`}>
            {h.attempt_id && !h.retired ? (
              <Link to={`/results/${h.attempt_id}`} className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-fg/5">{row}</Link>
            ) : (
              <div className="flex items-center gap-3 px-1 py-2.5">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The player's own games, 10 per page, fetched a page at a time. */
function MyHistory() {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const q = useQuery({ queryKey: ['my-history', page], queryFn: () => api.myHistory(page * HISTORY_PAGE, HISTORY_PAGE), placeholderData: keepPreviousData });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / HISTORY_PAGE));
  return (
    <div className={clsx(q.isFetching && 'opacity-70 transition-opacity')}>
      <History items={q.data?.items ?? []} />
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between gap-3" aria-label={t('profile.history')} data-testid="history-pager">
          <Button variant="ghost" onClick={() => setPage((n) => n - 1)} disabled={page === 0} data-testid="history-prev">
            ‹ {t('profile.prevPage')}
          </Button>
          <span className="cz-num text-sm text-[var(--muted)]" data-testid="history-page">
            {t('profile.pageOf', { page: page + 1, pages })}
          </span>
          <Button variant="ghost" onClick={() => setPage((n) => n + 1)} disabled={page + 1 >= pages} data-testid="history-next">
            {t('profile.nextPage')} ›
          </Button>
        </nav>
      )}
    </div>
  );
}

/** Pick one of the 20 avatars. Saved on the server, so it shows on the leaderboard and to other players. */
function AvatarPicker({ open, current, onClose }: { open: boolean; current: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { refreshProfile } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const choose = async (id: string) => {
    if (id === current) return onClose();
    setBusy(id);
    setErr(null);
    try {
      await api.setAvatar(id);
      refreshProfile();
      void qc.invalidateQueries({ queryKey: ['leaderboard'] });
      onClose();
    } catch (e) {
      setErr(t(`errors.${toAppError(e).code}`, { defaultValue: t('errors.unknown') }));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={t('profile.chooseAvatar')} testId="avatar-picker">
      <ul className="grid grid-cols-4 gap-3 sm:grid-cols-5" role="list">
        {AVATARS.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => void choose(a.id)}
              disabled={!!busy}
              aria-pressed={a.id === current}
              aria-label={t(`avatars.${a.id}`)}
              title={t(`avatars.${a.id}`)}
              className={clsx(
                'grid w-full place-items-center rounded-full p-1 transition hover:scale-105 disabled:opacity-60',
                a.id === current ? 'ring-[3px] ring-[var(--gold)]' : 'ring-1 ring-fg/10 hover:ring-[var(--primary)]',
                busy === a.id && 'animate-pulse',
              )}
              data-testid={`avatar-option-${a.id}`}
            >
              <Avatar id={a.id} size={64} className="h-auto w-full max-w-16" />
            </button>
          </li>
        ))}
      </ul>
      {err && <p className="mt-3 text-sm text-[var(--danger)]">{err}</p>}
    </Dialog>
  );
}

/** Only the badges the player has earned, newest first; locked ones stay out of the way. */
function BadgeCollection({ items, featured }: { items: Achievement[]; featured: string | null }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Achievement | null>(null);
  const earned = useMemo(() => items.filter((i) => i.unlocked_at).sort((a, b) => b.unlocked_at!.localeCompare(a.unlocked_at!)), [items]);
  if (!earned.length) return <p className="text-sm text-[var(--muted)]" data-testid="badges-empty">{t('achievements.empty')}</p>;
  return (
    <>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8" data-testid="badges-unlocked">
        {earned.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => setOpen(a)}
              title={t(`achievements.items.${a.id}.name`, { defaultValue: a.id })}
              className={clsx('flex h-full w-full flex-col items-center gap-1 rounded-2xl p-2 text-center ring-1 ring-fg/10 hover:bg-fg/5', featured === a.id && 'ring-2 ring-[var(--gold)]')}
              data-testid={`badge-${a.id}`}
              data-unlocked="1"
            >
              <BadgeArt id={a.id} rarity={a.rarity} size={48} />
              <span className="text-[11px] font-semibold leading-tight">{t(`achievements.items.${a.id}.name`, { defaultValue: a.id })}</span>
            </button>
          </li>
        ))}
      </ul>
      <BadgeDetails a={open} featured={featured} onClose={() => setOpen(null)} />
    </>
  );
}

function Progress({ value, target }: { value: number; target: number }) {
  return (
    <span className="w-full">
      <span className="block h-1.5 overflow-hidden rounded-full bg-fg/10">
        <span className="block h-full rounded-full bg-[var(--primary)]" style={{ width: `${Math.min(100, Math.round((100 * value) / target))}%` }} />
      </span>
      <span className="cz-num mt-0.5 block text-[10px] text-[var(--muted)]">
        {value}/{target}
      </span>
    </span>
  );
}

function BadgeDetails({ a, featured, onClose }: { a: Achievement | null; featured: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!a) return null;
  const isFeatured = featured === a.id;
  const feature = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.setFeaturedAchievement(isFeatured ? null : a.id);
      await qc.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
      onClose();
    } catch (e) {
      const code = toAppError(e).code;
      setErr(t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t(`achievements.items.${a.id}.name`, { defaultValue: a.id })} testId="badge-details">
      <div className="flex flex-col items-center gap-3 text-center">
        <BadgeArt id={a.id} rarity={a.rarity} locked={!a.unlocked_at} size={96} />
        <Badge tone={a.rarity === 'legendary' ? 'warn' : a.rarity === 'common' ? 'good' : 'accent'}>{t(`achievements.rarity.${a.rarity}`)}</Badge>
        <p>{t(`achievements.items.${a.id}.desc`, { defaultValue: '' })}</p>
        {a.unlocked_at ? (
          <p className="text-sm text-[var(--muted)]" data-testid="badge-unlocked-at">
            {t('achievements.unlockedOn', { date: formatDate(a.unlocked_at.slice(0, 10), i18n.language) })}
          </p>
        ) : (
          <div className="w-48">
            <p className="mb-1 text-sm text-[var(--muted)]">{t('achievements.progress')}</p>
            <Progress value={a.progress} target={a.target} />
          </div>
        )}
        {a.unlocked_at && (
          <Button variant={isFeatured ? 'secondary' : 'gold'} onClick={() => void feature()} disabled={busy} data-testid="badge-feature">
            {isFeatured ? t('achievements.unfeature') : t('achievements.feature')}
          </Button>
        )}
        {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      </div>
    </Dialog>
  );
}

function SettingsForm() {
  const { t, i18n } = useTranslation();
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState('');
  const [lang, setLang] = useState('en');
  const [country, setCountry] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (profile) {
      setName(profile.display_name);
      setLang(profile.language);
      setCountry(profile.country ?? '');
    }
  }, [profile]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      // Timezone is kept as it is (set from the browser); only name, language and country are edited here.
      await api.updateProfile(name.trim(), lang, profile!.timezone);
      if ((country || null) !== (profile!.country ?? null)) await api.setCountry(country || null);
      if (lang !== i18n.language) await i18n.changeLanguage(lang);
      refreshProfile();
      setMsg({ ok: true, text: t('profile.saved') });
    } catch (err) {
      const code = toAppError(err).code;
      setMsg({ ok: false, text: t(`errors.${code}`, { defaultValue: t('errors.unknown') }) });
    } finally {
      setBusy(false);
    }
  };
  const options = useMemo(
    () => COUNTRIES.map((c) => ({ id: c.id, name: countryName(c.id, i18n.language) })).sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
    [i18n.language],
  );
  return (
    <Card>
      <h2 className="mb-4 font-display text-xl">{t('profile.settings')}</h2>
      <form onSubmit={save} className="grid gap-4 md:grid-cols-3" data-testid="profile-form">
        <div>
          <label htmlFor="pf-name" className="mb-1 block text-sm font-semibold">{t('profile.displayName')}</label>
          <input id="pf-name" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2" />
        </div>
        <div>
          <label htmlFor="pf-lang" className="mb-1 block text-sm font-semibold">{t('profile.language')}</label>
          <select id="pf-lang" value={lang} onChange={(e) => setLang(e.target.value)} className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2">
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="pf-country" className="mb-1 block text-sm font-semibold">{t('profile.country')}</label>
          <select id="pf-country" value={country} onChange={(e) => setCountry(e.target.value)} className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2" data-testid="profile-country-select">
            <option value="">{t('profile.countryNone')}</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 md:col-span-3">
          <Button type="submit" disabled={busy}>{t('common.save')}</Button>
          {msg && (
            <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-[var(--teal)]' : 'text-sm text-[var(--danger)]'}>
              {msg.text}
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}

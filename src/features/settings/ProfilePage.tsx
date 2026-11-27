import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type Achievement, type ProfileData } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Badge, Button, buttonClass, Card, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { LANGUAGES } from '@/i18n';
import { toAppError } from '@/lib/errors';
import { formatDate } from '@/utils/format';
import { BadgeArt } from '@/features/achievements/BadgeArt';
import { ACHIEVEMENTS_KEY, useAchievements } from '@/features/achievements/AchievementUnlocks';
import { CATEGORIES } from '@/features/achievements/catalog';

function timezones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['UTC'];
  } catch {
    return ['UTC'];
  }
}
const pct = (won: number, played: number) => (played > 0 ? `${Math.round((100 * won) / played)}%` : '—');

export default function ProfilePage() {
  const { t } = useTranslation();
  const { profile, session, isGuest } = useAuth();
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats });
  const prof = useQuery({ queryKey: ['my-profile'], queryFn: api.profile });
  const ach = useAchievements();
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
        <div className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-[var(--primary)]/15 ring-2 ring-[var(--primary)]/30" data-testid="profile-avatar">
          {featured ? (
            <BadgeArt id={featured.id} rarity={featured.rarity} size={64} />
          ) : (
            <span className="font-display text-3xl text-[var(--primary)]">{profile.display_name.slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl sm:text-3xl" data-testid="profile-name">{profile.display_name}</h1>
          <p className="text-sm text-[var(--muted)]">{isGuest ? t('guest.guest') : session?.user.email}</p>
          {featured && (
            <p className="mt-1 text-sm" data-testid="profile-featured">
              <span className="text-[var(--muted)]">{t('achievements.featured')}: </span>
              <span className="font-semibold">{t(`achievements.items.${featured.id}.name`, { defaultValue: featured.id })}</span>
            </p>
          )}
        </div>
        {ach.data && (
          <a href="#badges" className="text-sm font-semibold text-[var(--primary)] hover:underline">
            {t('achievements.countLabel', { unlocked: unlockedCount, total: ach.data.items.length })}
          </a>
        )}
      </Card>

      {isGuest && (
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
        {p ? <History p={p} /> : prof.isLoading ? <PageSpinner /> : null}
      </Card>

      {!isGuest && <SettingsForm />}
    </div>
  );
}

function Regions({ p }: { p: ProfileData }) {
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

function History({ p }: { p: ProfileData }) {
  const { t, i18n } = useTranslation();
  if (p.history.length === 0) return <p className="text-sm text-[var(--muted)]">{t('profile.noHistory')}</p>;
  return (
    <ul className="divide-y divide-fg/10" data-testid="game-history">
      {p.history.map((h) => {
        const date = h.schedule_date ?? h.finished_at?.slice(0, 10);
        const what = h.mode === 'world' ? (h.slot ? t('profile.worldChallenge', { slot: h.slot }) : t('modes.world')) : t(`modes.${h.continent ?? 'continent'}`);
        return (
          <li key={h.attempt_id}>
            <Link to={`/results/${h.attempt_id}`} className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-fg/5">
              <span className="w-24 shrink-0 text-xs text-[var(--muted)]">{date ? formatDate(date, i18n.language) : '—'}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{what}</span>
              <Badge tone={h.status === 'won' ? 'good' : 'bad'}>{t(h.status === 'won' ? 'profile.outcomeWon' : 'profile.outcomeLost')}</Badge>
              <span className="cz-num w-16 text-end text-sm">
                {h.score ?? 0}/{h.starting_points}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

type Filter = 'all' | 'unlocked' | 'locked';
function BadgeCollection({ items, featured }: { items: Achievement[]; featured: string | null }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Achievement | null>(null);
  const shown = useMemo(() => items.filter((i) => (filter === 'all' ? true : filter === 'unlocked' ? !!i.unlocked_at : !i.unlocked_at)), [items, filter]);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1" role="group" aria-label={t('achievements.filter')}>
        {(['all', 'unlocked', 'locked'] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={clsx('rounded-full px-3 py-1 text-sm font-semibold', filter === f ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'bg-fg/10 hover:bg-fg/15')}
            data-testid={`badge-filter-${f}`}
          >
            {t(`achievements.filters.${f}`)}
          </button>
        ))}
      </div>
      {CATEGORIES.map((cat) => {
        const list = shown.filter((i) => i.category === cat);
        if (!list.length) return null;
        return (
          <section key={cat} className="mb-5">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t(`achievements.categories.${cat}`)}</h3>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" data-testid={`badges-${cat}`}>
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(a)}
                    className={clsx('flex h-full w-full flex-col items-center gap-1.5 rounded-2xl p-3 text-center ring-1 ring-fg/10 hover:bg-fg/5', featured === a.id && 'ring-2 ring-[var(--gold)]')}
                    data-testid={`badge-${a.id}`}
                    data-unlocked={a.unlocked_at ? '1' : '0'}
                  >
                    <BadgeArt id={a.id} rarity={a.rarity} locked={!a.unlocked_at} size={56} />
                    <span className={clsx('text-xs font-semibold leading-tight', !a.unlocked_at && 'text-[var(--muted)]')}>{t(`achievements.items.${a.id}.name`, { defaultValue: a.id })}</span>
                    {!a.unlocked_at && a.target > 1 && <Progress value={a.progress} target={a.target} />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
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
  const [tz, setTz] = useState('UTC');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (profile) {
      setName(profile.display_name);
      setLang(profile.language);
      setTz(profile.timezone);
    }
  }, [profile]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.updateProfile(name.trim(), lang, tz);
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
  const tzs = timezones();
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
          <label htmlFor="pf-tz" className="mb-1 block text-sm font-semibold">{t('profile.timezone')}</label>
          <select id="pf-tz" value={tz} onChange={(e) => setTz(e.target.value)} aria-describedby="pf-tz-hint" className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2">
            {(tzs.includes(tz) ? tzs : [tz, ...tzs]).map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>
          <p id="pf-tz-hint" className="mt-1 text-xs text-[var(--muted)]">{t('profile.timezoneHint')}</p>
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

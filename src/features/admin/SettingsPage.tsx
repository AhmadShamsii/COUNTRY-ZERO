import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi, type Category, type CategoryGroup } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg, Table } from './common';

/** Settings: the data-driven category taxonomy and the (read-only) game configuration. */
export function SettingsPage() {
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: adminApi.groups });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const lib = useQuery({ queryKey: ['admin', 'library'], queryFn: adminApi.library });
  const cfg = useQuery({ queryKey: ['admin', 'config'], queryFn: adminApi.gameConfig });
  if (groups.isLoading || cats.isLoading) return <PageSpinner />;
  if (groups.error || cats.error) return <ErrorBox error={groups.error ?? cats.error} onRetry={() => void groups.refetch().then(() => cats.refetch())} />;
  const counts = new Map<string, { all: number; published: number }>();
  for (const r of lib.data ?? []) {
    const c = counts.get(r.category_id ?? '') ?? { all: 0, published: 0 };
    c.all++;
    if (r.status === 'published') c.published++;
    counts.set(r.category_id ?? '', c);
  }
  return (
    <div className="space-y-8">
      <Announcements />
      <Taxonomy groups={groups.data ?? []} cats={cats.data ?? []} counts={counts} />
      <section>
        <H1>Game configuration</H1>
        <p className="mb-3 text-sm text-[var(--muted)]">Values the server uses for every game. Shown read-only: changing a rule goes through a reviewed database migration so it is never changed silently.</p>
        {cfg.error ? (
          <ErrorBox error={cfg.error} onRetry={() => cfg.refetch()} />
        ) : (
          <Table head={['Key', 'Value', 'Visible to players', 'Meaning']}>
            {(cfg.data ?? []).map((c) => (
              <tr key={c.key}>
                <td className="font-mono text-xs">{c.key}</td>
                <td className="font-mono text-xs">{JSON.stringify(c.value)}</td>
                <td>{c.is_public ? 'yes' : 'no'}</td>
                <td className="text-xs text-[var(--muted)]">{c.description ?? ''}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </div>
  );
}

function Taxonomy({ groups, cats, counts }: { groups: CategoryGroup[]; cats: Category[]; counts: Map<string, { all: number; published: number }> }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editCat, setEditCat] = useState<Category | null>(null);
  const [editGroup, setEditGroup] = useState<CategoryGroup | null>(null);
  const byGroup = useMemo(() => {
    const m = new Map<string, Category[]>();
    for (const c of cats) m.set(c.group_id ?? 'other', [...(m.get(c.group_id ?? 'other') ?? []), c]);
    return m;
  }, [cats]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'pool'] });
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      setEditCat(null);
      setEditGroup(null);
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  const toggleCat = (c: Category) => run(() => adminApi.saveCategory(c.id, { ...c, enabled: !c.enabled }), c.enabled ? `${c.name} disabled` : `${c.name} enabled`);

  return (
    <section data-testid="taxonomy">
      <H1
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => setEditGroup({ id: '', name: '', names: {}, description: '', sort_order: 200, enabled: true })}>
              New group
            </Button>
            <Button size="sm" onClick={() => setEditCat({ id: '', name: '', names: {}, group_id: groups[0]?.id ?? 'other', description: '', enabled: true, sort_order: 100 })} data-testid="new-category">
              New category
            </Button>
          </>
        }
      >
        Categories
      </H1>
      <p className="mb-3 text-sm text-[var(--muted)]">
        Disabling a category or group keeps its questions but stops new challenges from using them. Existing challenges are not changed. Category ids never change, because published questions refer to them.
      </p>
      <div className="mb-3">
        <Msg m={msg} />
      </div>
      {editGroup && <GroupForm g={editGroup} isNew={!groups.some((x) => x.id === editGroup.id && editGroup.id)} onCancel={() => setEditGroup(null)} onSave={(g) => run(() => adminApi.saveGroup(g.id, g), 'Group saved')} />}
      {editCat && <CategoryForm c={editCat} groups={groups} isNew={!cats.some((x) => x.id === editCat.id && editCat.id)} onCancel={() => setEditCat(null)} onSave={(c) => run(() => adminApi.saveCategory(c.id, c), 'Category saved')} />}
      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.id} className={g.enabled ? '' : 'opacity-60'}>
            <div className="mb-1 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold">
                  {g.name} {!g.enabled && <Badge tone="warn">disabled</Badge>}
                </h3>
                <p className="text-xs text-[var(--muted)]">{g.description}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditGroup(g)}>
                Edit
              </Button>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {(byGroup.get(g.id) ?? []).map((c) => {
                const n = counts.get(c.id);
                return (
                  <li key={c.id} className="flex items-center justify-between gap-2" data-testid={`cat-${c.id}`}>
                    <span className={c.enabled ? '' : 'line-through opacity-60'}>
                      {c.name} <span className="text-xs text-[var(--muted)]">({c.id})</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs">
                      <span className="tabular-nums text-[var(--muted)]" title="published / all questions">
                        {n?.published ?? 0}/{n?.all ?? 0}
                      </span>
                      <button type="button" className="underline" onClick={() => setEditCat(c)}>
                        edit
                      </button>
                      <button type="button" className="underline" onClick={() => void toggleCat(c)} data-testid={`toggle-${c.id}`}>
                        {c.enabled ? 'disable' : 'enable'}
                      </button>
                    </span>
                  </li>
                );
              })}
              {!(byGroup.get(g.id) ?? []).length && <li className="text-xs text-[var(--muted)]">No categories yet.</li>}
            </ul>
          </Card>
        ))}
      </div>
    </section>
  );
}

function CategoryForm({ c, groups, isNew, onSave, onCancel }: { c: Category; groups: CategoryGroup[]; isNew: boolean; onSave: (c: Category) => void; onCancel: () => void }) {
  const [f, setF] = useState(c);
  return (
    <Card className="mb-4 space-y-3" data-testid="category-form">
      <h3 className="font-bold">{isNew ? 'New category' : `Edit ${c.name}`}</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <Labeled label="Id (snake_case, cannot change later)">
          <input className={inputCls} value={f.id} disabled={!isNew} onChange={(e) => setF({ ...f, id: e.target.value })} aria-label="Category id" />
        </Labeled>
        <Labeled label="Name">
          <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Category name" />
        </Labeled>
        <Labeled label="Group">
          <select className={inputCls} value={f.group_id ?? ''} onChange={(e) => setF({ ...f, group_id: e.target.value })} aria-label="Group">
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Order">
          <input type="number" className={inputCls} value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} />
        </Labeled>
      </div>
      <Labeled label="Description">
        <input className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Labeled>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => onSave({ ...f, names: { ...f.names, en: f.name } })} disabled={!f.id || !f.name}>
          Save category
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

function GroupForm({ g, isNew, onSave, onCancel }: { g: CategoryGroup; isNew: boolean; onSave: (g: CategoryGroup) => void; onCancel: () => void }) {
  const [f, setF] = useState(g);
  return (
    <Card className="mb-4 space-y-3">
      <h3 className="font-bold">{isNew ? 'New group' : `Edit ${g.name}`}</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <Labeled label="Id">
          <input className={inputCls} value={f.id} disabled={!isNew} onChange={(e) => setF({ ...f, id: e.target.value })} />
        </Labeled>
        <Labeled label="Name">
          <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Labeled>
        <Labeled label="Order">
          <input type="number" className={inputCls} value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} />
        </Labeled>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Enabled
        </label>
      </div>
      <Labeled label="Description">
        <input className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Labeled>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => onSave(f)} disabled={!f.id || !f.name}>
          Save group
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

/** "New feature" announcements: shown in every player's notification bell for 30 days. At most one a week. */
function Announcements() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'announcements'], queryFn: adminApi.announcements });
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const last = list.data?.[0];
  const tooSoon = !!last && Date.now() - new Date(last.created_at).getTime() < 7 * 864e5;
  const send = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await adminApi.announce(message.trim(), link.trim() || null);
      setMessage('');
      setLink('');
      setMsg({ ok: true, text: 'Sent. Players see it in their notification bell.' });
      void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] });
    } catch (e) {
      const t = errText(e);
      setMsg({ ok: false, text: t === 'announcement_too_soon' ? 'Only one announcement a week.' : t });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section data-testid="announcements">
      <H1>Announcements</H1>
      <p className="mb-3 text-sm text-[var(--muted)]">Tell players about a new feature. It shows in every player&apos;s notification bell for 30 days. At most one a week.</p>
      <Card className="space-y-3">
        <Labeled label={`Message (${message.length}/280)`}>
          <input className={inputCls} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="New: practice any puzzle you finished!" />
        </Labeled>
        <Labeled label="Link (optional, a page on the site such as /archive)">
          <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="/archive" />
        </Labeled>
        <div className="flex items-center gap-3">
          <Button onClick={() => void send()} disabled={busy || !message.trim() || tooSoon || (!!link.trim() && !link.trim().startsWith('/'))}>
            Send announcement
          </Button>
          {tooSoon && <span className="text-xs text-[var(--muted)]">Next one possible {new Date(new Date(last.created_at).getTime() + 7 * 864e5).toLocaleDateString()}.</span>}
        </div>
        <Msg m={msg} />
        {!!list.data?.length && (
          <ul className="space-y-1 text-sm">
            {list.data.map((a) => (
              <li key={a.id} className="text-[var(--muted)]">
                {new Date(a.created_at).toLocaleDateString()}: <span className="text-[var(--text)]">{a.message}</span>
                {a.link ? ` (${a.link})` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi, QUESTION_STATUSES, saveCategory } from './adminApi';
import { errText, H1, inputCls, Msg, Table } from './common';

const tone = (s: string) => (s === 'published' ? 'good' : s === 'rejected' || s === 'archived' ? 'bad' : s.endsWith('verified') ? 'accent' : 'warn') as 'good' | 'bad' | 'accent' | 'warn';

export function QuestionsPage() {
  const q = useQuery({ queryKey: ['admin', 'questions'], queryFn: adminApi.questions });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const [status, setStatus] = useState('');
  const [cat, setCat] = useState('');
  const [text, setText] = useState('');
  const rows = useMemo(
    () =>
      (q.data ?? []).filter(
        (r) => (!status || r.status === status) && (!cat || r.category_id === cat) && (!text || `${r.statement} ${r.seed_key ?? ''}`.toLowerCase().includes(text.toLowerCase())),
      ),
    [q.data, status, cat, text],
  );
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-6">
      <H1
        actions={
          <Link to="/admin/questions/new">
            <Button size="sm">New question</Button>
          </Link>
        }
      >
        Questions
      </H1>
      <div className="grid gap-2 sm:grid-cols-3">
        <input className={inputCls} placeholder="Search statement or key" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search" />
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {QUESTION_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {(cats.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-[var(--muted)]">{rows.length} questions</p>
      <Table head={['Statement', 'Category', 'Diff.', 'Type', 'Status', 'Ver.']}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="max-w-[420px]">
              <Link to={`/admin/questions/${r.id}`} className="hover:underline">
                {r.statement || <em className="text-[var(--muted)]">(empty)</em>}
              </Link>
              {r.is_fixture && <Badge className="ms-2">fixture</Badge>}
              {r.is_disputed && <Badge tone="warn" className="ms-2">disputed</Badge>}
            </td>
            <td>{r.category_id}</td>
            <td className="tabular-nums">{r.difficulty}</td>
            <td className="text-xs">{r.answer_type === 'attribute_rule' ? 'rule' : 'explicit'}</td>
            <td>
              <Badge tone={tone(r.status)}>{r.status}</Badge>
            </td>
            <td className="tabular-nums">{r.current_version || '—'}</td>
          </tr>
        ))}
      </Table>
      <Categories cats={cats.data ?? []} />
    </div>
  );
}

function Categories({ cats }: { cats: { id: string; name: string; names: Record<string, string> }[] }) {
  const qc = useQueryClient();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    try {
      const existing = cats.find((c) => c.id === id);
      await saveCategory(id.trim(), name.trim(), existing?.names ?? { en: name.trim() });
      setMsg({ ok: true, text: 'Category saved' });
      void qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  return (
    <Card>
      <h2 className="mb-3 font-bold">Categories</h2>
      <ul className="mb-4 flex flex-wrap gap-2 text-xs">
        {cats.map((c) => (
          <li key={c.id}>
            <button type="button" className="rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20" onClick={() => { setId(c.id); setName(c.name); }}>
              {c.name} <span className="opacity-60">({c.id})</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <input className={`${inputCls} max-w-[180px]`} placeholder="id (snake_case)" value={id} onChange={(e) => setId(e.target.value)} aria-label="Category id" />
        <input className={`${inputCls} max-w-[240px]`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Category name" />
        <Button size="sm" onClick={save} disabled={!id || !name}>
          Save category
        </Button>
      </div>
      <div className="mt-2">
        <Msg m={msg} />
      </div>
    </Card>
  );
}

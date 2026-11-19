import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi } from './adminApi';
import { fmtDate, H1, inputCls, Table } from './common';

const hostOf = (u: string | null) => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};

/** Source Management: datasets used by rules, sources cited by questions, and per-country evidence sources. */
export function SourcesPage() {
  const ds = useQuery({ queryKey: ['admin', 'datasources'], queryFn: adminApi.dataSources });
  const lib = useQuery({ queryKey: ['admin', 'library'], queryFn: adminApi.library });
  const ev = useQuery({ queryKey: ['admin', 'evidence-sources'], queryFn: adminApi.allEvidenceSources });
  const [text, setText] = useState('');

  const cited = useMemo(() => {
    const m = new Map<string, { name: string; questions: number; published: number }>();
    for (const r of lib.data ?? []) {
      const k = r.source_name || '(no source)';
      const v = m.get(k) ?? { name: k, questions: 0, published: 0 };
      v.questions++;
      if (r.status === 'published') v.published++;
      m.set(k, v);
    }
    return [...m.values()].sort((a, b) => b.questions - a.questions);
  }, [lib.data]);

  const evidence = useMemo(() => {
    const m = new Map<string, { host: string; types: Set<string>; items: number; questions: Set<string> }>();
    for (const e of ev.data ?? []) {
      const h = hostOf(e.source_url) || e.source_name;
      const v = m.get(h) ?? { host: h, types: new Set<string>(), items: 0, questions: new Set<string>() };
      v.items++;
      v.types.add(e.source_type);
      v.questions.add(e.question_id);
      m.set(h, v);
    }
    return [...m.values()].sort((a, b) => b.items - a.items);
  }, [ev.data]);

  if (ds.isLoading) return <PageSpinner />;
  if (ds.error) return <ErrorBox error={ds.error} onRetry={() => ds.refetch()} />;
  const q = text.toLowerCase();
  const rows = (ds.data ?? []).filter((d) => !q || `${d.name} ${d.organization} ${d.dataset ?? ''}`.toLowerCase().includes(q));
  return (
    <div className="space-y-8" data-testid="sources-page">
      <section>
        <H1>Datasets</H1>
        <p className="mb-3 text-sm text-[var(--muted)]">Structured datasets loaded by the data build. Attribute-rule questions compute their answers from these; countries without data are reported as unknown, never as “no”.</p>
        <input className={`${inputCls} mb-3 max-w-sm`} placeholder="Search datasets" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search datasets" />
        <Table head={['Name', 'Organization', 'Dataset', 'Licence', 'Retrieved', 'Link']}>
          {rows.map((d) => (
            <tr key={d.id}>
              <td className="font-semibold">{d.name}</td>
              <td>{d.organization}</td>
              <td className="max-w-[260px] text-xs text-[var(--muted)]">{d.dataset ?? '—'}</td>
              <td className="text-xs">{d.license ?? '—'}</td>
              <td className="text-xs">{fmtDate(d.retrieved_at)}</td>
              <td className="text-xs">
                {d.url ? (
                  <a className="underline" href={d.url} target="_blank" rel="noreferrer noopener">
                    {hostOf(d.url)}
                  </a>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </Table>
      </section>
      <section>
        <H1>Sources cited by questions</H1>
        <p className="mb-3 text-sm text-[var(--muted)]">How many questions rely on each source. A source behind many questions deserves extra care when it updates.</p>
        <Table head={['Source', 'Questions', 'Published']}>
          {cited.map((c) => (
            <tr key={c.name}>
              <td>{c.name}</td>
              <td className="tabular-nums">{c.questions}</td>
              <td className="tabular-nums">{c.published}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section>
        <H1>Evidence sources</H1>
        <p className="mb-3 text-sm text-[var(--muted)]">Websites cited in per-country evidence (added from a question’s details).</p>
        {ev.error ? (
          <ErrorBox error={ev.error} onRetry={() => ev.refetch()} />
        ) : evidence.length ? (
          <Table head={['Website', 'Types', 'Evidence items', 'Questions']}>
            {evidence.map((e) => (
              <tr key={e.host}>
                <td>{e.host}</td>
                <td className="text-xs">{[...e.types].join(', ').replace(/_/g, ' ')}</td>
                <td className="tabular-nums">{e.items}</td>
                <td className="tabular-nums">{e.questions.size}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="rounded-xl bg-[var(--chip)] p-4 text-sm text-[var(--muted)]">No evidence has been added yet. Open a question in the Question Library to add per-country evidence.</p>
        )}
      </section>
    </div>
  );
}

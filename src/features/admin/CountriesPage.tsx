import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Card } from '@/components/ui';
import { COUNTRIES, normalizeSearch } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { adminApi } from './adminApi';
import { H1, inputCls, Table } from './common';

export function CountriesPage() {
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState<'all' | 'playable' | 'disabled'>('all');
  const [sel, setSel] = useState<string | null>(null);
  const nq = normalizeSearch(filter);
  const rows = COUNTRIES.filter((c) => (kind === 'all' || (kind === 'playable') === c.playable) && (!nq || c.search.includes(nq) || c.id.toLowerCase().includes(nq)));
  const facts = useQuery({ queryKey: ['admin', 'facts', sel], enabled: !!sel, queryFn: () => adminApi.countryFacts(sel!) });
  return (
    <div className="space-y-4">
      <H1>Countries</H1>
      <p className="text-sm text-[var(--muted)]">
        {COUNTRIES.filter((c) => c.playable).length} playable (193 UN members + 2 observers) · {COUNTRIES.filter((c) => !c.playable).length} visible but disabled. The registry is generated from versioned source data (scripts/build-data.ts).
      </p>
      <div className="flex flex-wrap gap-2">
        <input className={`${inputCls} max-w-xs`} placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter" />
        <select className={`${inputCls} max-w-[160px]`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Kind">
          <option value="all">All</option>
          <option value="playable">Playable</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Table head={['', 'ID', 'Name', 'Continent', 'Type', 'Status']}>
          {rows.map((c) => (
            <tr key={c.id} className={sel === c.id ? 'bg-white/5' : ''}>
              <td><Flag iso2={c.iso2} /></td>
              <td className="font-mono text-xs">{c.id}</td>
              <td>
                <button type="button" className="hover:underline" onClick={() => setSel(c.id)}>{c.name}</button>
              </td>
              <td className="text-xs">{c.continent ?? '—'}</td>
              <td className="text-xs">{c.entityType}</td>
              <td>{c.playable ? <Badge tone="good">playable</Badge> : <Badge>{c.exclusion?.code}</Badge>}</td>
            </tr>
          ))}
        </Table>
        {sel && (
          <Card className="self-start">
            <h2 className="mb-2 font-bold">{COUNTRIES.find((c) => c.id === sel)?.name} facts</h2>
            <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-xs">
              {(facts.data ?? []).map((f) => (
                <li key={f.attribute_id} className="flex justify-between gap-2">
                  <span className="text-[var(--muted)]">{f.attribute_id}</span>
                  <span className="text-end">
                    {f.value_num ?? (f.value_bool != null ? String(f.value_bool) : (f.value_list ?? []).join(', ') || f.value_text)}{' '}
                    <span className="opacity-50">({f.source_id}{f.reference_year ? ` ${f.reference_year}` : ''})</span>
                  </span>
                </li>
              ))}
              {facts.data && !facts.data.length && <li className="text-[var(--muted)]">No facts</li>}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}

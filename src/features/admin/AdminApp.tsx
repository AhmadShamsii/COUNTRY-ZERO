import { NavLink, Route, Routes } from 'react-router-dom';
import clsx from 'clsx';
import { DashboardPage } from './DashboardPage';
import { QuestionsPage } from './QuestionsPage';
import { QuestionEditor } from './QuestionEditor';
import { ChallengesPage } from './ChallengesPage';
import { GeneratorPage } from './GeneratorPage';
import { SchedulePage } from './SchedulePage';
import { CountriesPage } from './CountriesPage';
import { PlayersPage } from './PlayersPage';
import { AnalyticsPage } from './AnalyticsPage';
import { FeedbackPage, ReportsPage } from './ReportsPage';

const NAV = [
  ['', 'Dashboard'],
  ['questions', 'Questions'],
  ['generator', 'Generator'],
  ['challenges', 'Challenges'],
  ['schedule', 'Schedule'],
  ['countries', 'Countries'],
  ['players', 'Players'],
  ['analytics', 'Analytics'],
  ['reports', 'Reports'],
  ['feedback', 'Feedback'],
] as const;

/** Admin area. English-only UI by design (see docs/assumptions.md). */
export default function AdminApp() {
  return (
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]" lang="en" dir="ltr" data-testid="admin">
      <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col">
        {NAV.map(([to, label]) => (
          <NavLink
            key={to}
            to={`/admin/${to}`}
            end={to === ''}
            className={({ isActive }) => clsx('whitespace-nowrap rounded-lg px-3 py-2 text-sm', isActive ? 'bg-[var(--primary)] font-bold text-[var(--primary-ink)]' : 'text-[var(--muted)] hover:bg-fg/5 hover:text-[var(--text)]')}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="min-w-0">
        <Routes>
          <Route index element={<DashboardPage />} />
          <Route path="questions" element={<QuestionsPage />} />
          <Route path="questions/new" element={<QuestionEditor />} />
          <Route path="questions/:id" element={<QuestionEditor />} />
          <Route path="generator" element={<GeneratorPage />} />
          <Route path="challenges" element={<ChallengesPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="countries" element={<CountriesPage />} />
          <Route path="players" element={<PlayersPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="feedback" element={<FeedbackPage />} />
        </Routes>
      </div>
    </div>
  );
}

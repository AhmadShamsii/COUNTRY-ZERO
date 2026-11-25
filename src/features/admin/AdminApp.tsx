import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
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
import { DiscoveryPage } from './DiscoveryPage';
import { AddQuestionPage, ResearchReviewPage } from './AddQuestionPage';
import { AlgorithmPage } from './AlgorithmPage';
import { SourcesPage } from './SourcesPage';
import { SettingsPage } from './SettingsPage';
import { BatchesPage, LibraryOverviewPage, NewlyAddedPage } from './LibraryPages';
import { LibraryQuestionPage } from './LibraryQuestionPage';
import { PageSpinner } from '@/components/ui';
import { SectionIntro, type FeatureState } from './common';

// Charts page loads on demand so the rest of admin stays light.
const InsightsPage = lazy(() => import('./InsightsPage'));

interface Section {
  /** Route segment of the section's main page ('' = overview). */
  to: string;
  label: string;
  /** Other route segments that belong to this section (shown as sub-tabs). */
  pages?: [string, string][];
  what: string;
  how: string;
  can: string;
  state: FeatureState;
  note?: string;
}

/**
 * Admin sections, grouped by responsibility. Every existing page was kept and mapped to one section
 * (Dashboard → Overview, Questions → Question Library, Generator → Challenge Preview, Challenges + Schedule →
 * Challenge Management, Countries → Source Management, Players → Analytics, Reports + Feedback → Player Reports).
 */
export const SECTIONS: Section[] = [
  {
    to: '',
    label: 'Overview',
    what: 'A summary of the game’s content and activity.',
    how: 'Shows at a glance whether there are enough published questions and scheduled days, and whether anything failed.',
    can: 'Check counts, see the upcoming schedule, and jump to the section that needs attention.',
    state: 'live',
  },
  {
    to: 'dashboard',
    label: 'Dashboard',
    what: 'Players, daily activity, games and challenges in one place, with charts.',
    how: 'Shows who plays, how often they come back, and how hard each challenge is.',
    can: 'Pick a time range, read player and game totals, see daily charts, and find the most active players and most played challenges.',
    state: 'live',
    note: 'Counted on the server; admin accounts are left out.',
  },
  {
    to: 'library',
    label: 'Question Library',
    pages: [
      ['library', 'Overview'],
      ['batches', 'Batches'],
      ['library/questions', 'Newly added'],
      ['questions', 'All questions (classic)'],
    ],
    what: 'The question library: 16 categories, built in batches of 100, every question checked against its sources.',
    how: 'The first 600 publish automatically once all of them pass every check. After that, each new batch starts and goes live only when you approve it.',
    can: 'See category, difficulty, mode and final-round coverage; generate, cancel, resume and approve batches; inspect, edit, discard, suspend and restore questions.',
    state: 'live',
    note: 'Questions are researched outside this page and checked by the database itself. AI confidence never counts as evidence.',
  },
  {
    to: 'discovery',
    label: 'Question Discovery',
    what: 'Ideas for new questions, and candidates created from them.',
    how: 'Helps you find interesting topics beyond population and GDP without trusting any unverified list.',
    can: 'Browse and add topics, create candidates by hand, ask AI for suggestions (when configured), and send candidates to verification.',
    state: 'partial',
    note: 'Topics and candidates work. AI suggestions need a server-side API key; until one is set they show as not configured.',
  },
  {
    to: 'algorithm',
    label: 'Question Algorithm',
    what: 'A read-only simulation of the real question-selection engine.',
    how: 'Shows why each question was picked or rejected, so you can trust (and tune) the challenges players get.',
    can: 'Pick a mode, continent, hidden country and preferences, run the engine, and inspect every round.',
    state: 'live',
    note: 'Simulation only: nothing is saved, published or changed.',
  },
  {
    to: 'generator',
    label: 'Challenge Preview',
    what: 'Generates a full challenge with the live engine and validates it before it can be saved.',
    how: 'Catches broken sequences (hidden country eliminated, impossible final round) before any player sees them.',
    can: 'Generate World or Continent challenges, read the validation result, and save a valid one as a draft challenge.',
    state: 'live',
  },
  {
    to: 'challenges',
    label: 'Challenge Management',
    pages: [
      ['challenges', 'Challenges'],
      ['schedule', 'Schedule'],
    ],
    what: 'Saved challenges and the daily World schedule.',
    how: 'Controls what players can play each day.',
    can: 'Inspect challenges and their rounds, change their status, and assign or publish schedule days.',
    state: 'live',
  },
  {
    to: 'sources',
    label: 'Source Management',
    pages: [
      ['sources', 'Sources'],
      ['countries', 'Country data'],
    ],
    what: 'The datasets and evidence sources behind every answer set, and the country facts they produced.',
    how: 'Lets you audit where an answer came from and spot weak or overused sources.',
    can: 'Review datasets and licences, see which evidence sources questions cite, and inspect each country’s facts.',
    state: 'live',
    note: 'Datasets are added by the data build script, not edited here.',
  },
  {
    to: 'reports',
    label: 'Player Reports',
    pages: [
      ['reports', 'Question reports'],
      ['feedback', 'Feedback'],
    ],
    what: 'Reports from players who think an answer is wrong, and general feedback.',
    how: 'Players are often the first to notice a mistake; open reports also lower a question’s ranking.',
    can: 'Review reports, mark them accepted, rejected or needing investigation, and read feedback.',
    state: 'live',
  },
  {
    to: 'analytics',
    label: 'Analytics',
    pages: [
      ['analytics', 'Activity'],
      ['players', 'Players'],
    ],
    what: 'Player activity and game performance.',
    how: 'Shows how many people play, finish and come back.',
    can: 'Change the time range and read per-player statistics.',
    state: 'live',
  },
  {
    to: 'settings',
    label: 'Settings',
    what: 'Question categories, their groups, and the game’s configuration values.',
    how: 'Categories are data, not code: you can extend the taxonomy without changing the engine.',
    can: 'Add, rename, reorder, enable or disable categories and groups, and review game settings.',
    state: 'live',
    note: 'Game settings are shown read-only; changing them needs a migration.',
  },
];

function activeSection(path: string): Section {
  const seg = path.replace(/^\/admin\/?/, '').split('/')[0] ?? '';
  return SECTIONS.find((s) => s.to === seg || s.pages?.some(([p]) => p.split('/')[0] === seg)) ?? SECTIONS[0];
}

const linkCls = ({ isActive }: { isActive: boolean }) =>
  clsx('whitespace-nowrap rounded-lg px-3 py-2 text-sm', isActive ? 'bg-[var(--primary)] font-bold text-[var(--primary-ink)]' : 'text-[var(--muted)] hover:bg-fg/5 hover:text-[var(--text)]');

/** Admin area. English-only UI by design (see docs/assumptions.md). */
export default function AdminApp() {
  const loc = useLocation();
  const sec = activeSection(loc.pathname);
  return (
    <div className="grid gap-6 lg:grid-cols-[210px_1fr]" lang="en" dir="ltr" data-testid="admin">
      <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col">
        {SECTIONS.map((s) => (
          <NavLink key={s.to} to={`/admin/${s.to}`} end={s.to === ''} className={({ isActive }) => linkCls({ isActive: isActive || sec === s })} data-testid={`admin-nav-${s.to || 'overview'}`}>
            {s.label}
          </NavLink>
        ))}
      </nav>
      <div className="min-w-0">
        <h1 className="mb-3 font-display text-2xl" data-testid="admin-section-title">
          {sec.label}
        </h1>
        <SectionIntro what={sec.what} how={sec.how} can={sec.can} state={sec.state} note={sec.note} />
        {sec.pages && (
          <nav aria-label={`${sec.label} pages`} className="mb-4 flex flex-wrap gap-1 rounded-xl bg-[var(--chip)] p-1 ring-1 ring-fg/10">
            {sec.pages.map(([p, label]) => (
              <NavLink
                key={p}
                to={`/admin/${p}`}
                end={sec.pages!.some(([o]) => o !== p && o.startsWith(`${p}/`))}
                className={({ isActive }) => clsx('rounded-lg px-3 py-1.5 text-sm font-semibold', isActive ? 'bg-[var(--panel-solid)] text-[var(--text)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--text)]')}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        )}
        <Routes>
          <Route index element={<DashboardPage />} />
          <Route path="dashboard" element={<Suspense fallback={<PageSpinner />}><InsightsPage /></Suspense>} />
          <Route path="library" element={<LibraryOverviewPage />} />
          <Route path="library/questions" element={<NewlyAddedPage />} />
          <Route path="library/questions/:id" element={<LibraryQuestionPage />} />
          <Route path="batches" element={<BatchesPage />} />
          <Route path="questions" element={<QuestionsPage />} />
          <Route path="questions/new" element={<AddQuestionPage />} />
          <Route path="questions/new/manual" element={<QuestionEditor />} />
          <Route path="questions/review/:id" element={<ResearchReviewPage />} />
          <Route path="questions/:id" element={<QuestionEditor />} />
          <Route path="discovery" element={<DiscoveryPage />} />
          <Route path="algorithm" element={<AlgorithmPage />} />
          <Route path="generator" element={<GeneratorPage />} />
          <Route path="challenges" element={<ChallengesPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="sources" element={<SourcesPage />} />
          <Route path="countries" element={<CountriesPage />} />
          <Route path="players" element={<PlayersPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Routes>
      </div>
    </div>
  );
}

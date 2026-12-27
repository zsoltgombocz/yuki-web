import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/layout';
import { EmptyState, PageHeader, Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { REDIRECTS } from './lib/nav';
import { AccountPage } from './pages/account';
import { ActivityPage } from './pages/activity';
import { AnalysisPage } from './pages/analysis';
import { BackupPage } from './pages/backup';
import { CostsPage } from './pages/costs';
import { DoctorPage } from './pages/doctor';
import { ExportPage } from './pages/export';
import { HeartbeatsPage } from './pages/heartbeats';
import { JobsPage } from './pages/jobs';
import { LoginPage, NoAccountPage } from './pages/login';
import { LogsPage } from './pages/logs';
import { MemoryPage } from './pages/memory';
import { MindCapabilitiesPage } from './pages/mind-capabilities';
import { MindCommitmentsPage } from './pages/mind-commitments';
import { MindCuriositiesPage } from './pages/mind-curiosities';
import { MindDecisionsPage } from './pages/mind-decisions';
import { MindNowPage } from './pages/mind-now';
import { MessageRedirectPage } from './pages/message-redirect';
import { HealthPage } from './pages/health';
import { LivePage } from './pages/live';
import { PeoplePage, PersonPage } from './pages/people';
import { PromisesPage } from './pages/promises';
import { TalkSessionsPage } from './pages/talk-sessions';
import { PersonaPage } from './pages/persona';
import { ContentPage } from './pages/content';
import { ProductionsPage } from './pages/productions';
import { RunDetailPage } from './pages/run-detail';
import { RunsPage } from './pages/runs';
import { SearchPage } from './pages/search';
import { SettingsPage } from './pages/settings';
import { SetupPage } from './pages/setup';
import { UpdatePage } from './pages/update';
import { VoicelabPage } from './pages/voicelab';
import { VoicelabRunPage } from './pages/voicelab-run';

// The Mind page brings a WebGL graph renderer and a layout worker: it loads only when opened.
const MindPage = lazy(() => import('./pages/mind').then((m) => ({ default: m.MindPage })));

function NotFound() {
  return (
    <>
      <PageHeader title="Not found" />
      <EmptyState>
        Nothing here.{' '}
        <Link to="/" className="text-brand-fg underline">
          Go to Live
        </Link>
        .
      </EmptyState>
    </>
  );
}

/** The routes, behind the session check. `/setup` works without a session. */
export function App() {
  const { state, loading } = useAuth();
  const location = useLocation();

  if (location.pathname === '/setup') return <SetupPage />;
  if (loading || state === null) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (state.state === 'no_account') return <NoAccountPage />;
  if (state.state === 'anonymous') return <LoginPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LivePage />} />
        <Route path="health" element={<HealthPage />} />
        {Object.entries(REDIRECTS).map(([from, to]) => (
          <Route key={from} path={from.slice(1)} element={<Navigate to={to} replace />} />
        ))}
        <Route path="activity" element={<ActivityPage />} />
        <Route path="runs" element={<RunsPage />} />
        <Route path="runs/:id" element={<RunDetailPage />} />
        <Route path="messages/:id" element={<MessageRedirectPage />} />
        <Route path="heartbeats" element={<HeartbeatsPage />} />
        <Route path="logs" element={<LogsPage />} />
        <Route path="costs" element={<CostsPage />} />
        <Route path="jobs" element={<JobsPage />} />
        <Route path="export" element={<ExportPage />} />
        <Route path="persona" element={<PersonaPage />} />
        <Route path="promises" element={<PromisesPage />} />
        <Route path="talk-sessions" element={<TalkSessionsPage />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="people/:id" element={<PersonPage />} />
        <Route path="memory" element={<MemoryPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="mind" element={<MindNowPage />} />
        <Route path="mind/commitments" element={<MindCommitmentsPage />} />
        <Route path="mind/curiosities" element={<MindCuriositiesPage />} />
        <Route path="mind/capabilities" element={<MindCapabilitiesPage />} />
        <Route path="mind/decisions" element={<MindDecisionsPage />} />
        <Route
          path="mind/explore"
          element={
            <Suspense fallback={<Spinner />}>
              <MindPage />
            </Suspense>
          }
        />
        <Route path="content" element={<ContentPage />} />
        <Route path="productions" element={<ProductionsPage />} />
        <Route path="analysis" element={<AnalysisPage />} />
        <Route path="backup" element={<BackupPage />} />
        <Route path="update" element={<UpdatePage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="doctor" element={<DoctorPage />} />
        <Route path="voicelab" element={<VoicelabPage />} />
        <Route path="voicelab/runs/:id" element={<VoicelabRunPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

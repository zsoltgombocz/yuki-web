import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/layout';
import { EmptyState, PageHeader, Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { movedAddress, REDIRECTS } from './lib/nav';
import { AccountPage } from './pages/account';
import { ActivityPage } from './pages/activity';
import { AnalysisPage } from './pages/analysis';
import { BackupPage } from './pages/backup';
import { CostsPage } from './pages/costs';
import { HeartbeatsPage } from './pages/heartbeats';
import { LoginPage, NoAccountPage } from './pages/login';
import { LogsPage } from './pages/logs';
import { MemoryPage } from './pages/memory';
import { MessageRedirectPage } from './pages/message-redirect';
import { HealthPage } from './pages/health';
import { HomePage } from './pages/home';
import { MindMapPage } from './pages/mind-map';
import { SystemFrame } from './components/system-frame';
import { PeoplePage, PersonPage } from './pages/people';
import { PromisesPage } from './pages/promises';
import { TalkSessionsPage } from './pages/talk-sessions';
import { PersonaPage } from './pages/persona';
import { ContentPage } from './pages/content';
import { ProductionsPage } from './pages/productions';
import { RunDetailPage } from './pages/run-detail';
import { RunsPage } from './pages/runs';
import { SettingsPage } from './pages/settings';
import { SetupPage } from './pages/setup';
import { UpdatePage } from './pages/update';
import { VoicelabPage } from './pages/voicelab';
import { VoicelabRunPage } from './pages/voicelab-run';

/** An old address: the same query and hash at the new one (`/mind/explore?node=x` → `/mind?node=x`). */
function MovedTo({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={movedAddress(to, location.search, location.hash)} replace />;
}

/** `/system`: on a wide screen Health opens beside the menu; on a phone the menu is the page. */
function SystemHome() {
  return <HealthPage />;
}

function NotFound() {
  return (
    <>
      <PageHeader title="Not found" />
      <EmptyState>
        Nothing here.{' '}
        <Link to="/" className="text-brand-fg underline">
          Go to Home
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
        <Route index element={<HomePage />} />
        {Object.entries(REDIRECTS).map(([from, to]) => (
          <Route key={from} path={from.slice(1)} element={<MovedTo to={to} />} />
        ))}
        <Route path="mind" element={<MindMapPage />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="people/:id" element={<PersonPage />} />
        <Route path="promises" element={<PromisesPage />} />
        <Route path="heartbeats" element={<HeartbeatsPage />} />
        <Route path="content" element={<ContentPage />} />
        <Route path="productions" element={<ProductionsPage />} />
        <Route element={<SystemFrame />}>
          <Route path="system" element={<SystemHome />} />
          <Route path="health" element={<HealthPage />} />
          <Route path="backup" element={<BackupPage />} />
          <Route path="update" element={<UpdatePage />} />
          <Route path="costs" element={<CostsPage />} />
          <Route path="persona" element={<PersonaPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="talk-sessions" element={<TalkSessionsPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="runs" element={<RunsPage />} />
          <Route path="runs/:id" element={<RunDetailPage />} />
          <Route path="messages/:id" element={<MessageRedirectPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="memory" element={<MemoryPage />} />
          <Route path="voicelab" element={<VoicelabPage />} />
          <Route path="voicelab/runs/:id" element={<VoicelabRunPage />} />
          <Route path="analysis" element={<AnalysisPage />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

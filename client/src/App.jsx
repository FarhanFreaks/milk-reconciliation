import { useState } from 'react';
import { Link, Navigate, Outlet, Route, RouterProvider, Routes, createBrowserRouter, useParams, useOutletContext, useLocation } from 'react-router-dom';
import { useResource } from './lib/useResource.js';
import { withQuery } from './lib/api.js';
import { AuthProvider, SessionGuardBanner, useAuth } from './features/auth/AuthContext.jsx';
import LoginPage, { PasswordChange } from './features/auth/LoginPage.jsx';
import WorkspacePage, { OwnerHome, useBooths } from './features/workspace/WorkspacePage.jsx';
import { FocusedHeader, OwnerHeader, LinemanHeader } from './components/layout/AppHeader.jsx';
import Dashboard from './features/dashboard/Dashboard.jsx';
import { LinemanHome, LinemanHistory } from './features/lineman/LinemanPage.jsx';
import { TerritoriesPage, LinemenPage } from './features/management/PeoplePages.jsx';
import { CustomersPage, CustomerDetailPage } from './features/management/CustomerPages.jsx';
import { CataloguePage, SettingsPage } from './features/management/CataloguePage.jsx';
import { RoundPage } from './features/operations/RoundPage.jsx';
import { CorrectionPage } from './features/operations/CorrectionPage.jsx';
import { ReconciliationPage, MonthlyReportPage } from './features/operations/ReportsPages.jsx';
import { Loading, LoadError, EmptyState } from './components/ui/States.jsx';

function RoleGate({ role }) {
  const { user } = useAuth();
  if (!user) return <Navigate to={`/${role}/login`} replace />;
  if (user.mustChangePassword) return <Navigate to={`/${user.role}/login`} replace />;
  if (user.role !== role) return <Navigate to={user.role === 'owner' ? '/owner' : '/lineman'} replace />;
  return <Outlet />;
}
function BoothGate() {
  const { boothId } = useParams();
  // Keying the whole scope prevents old filters or data appearing in another booth.
  return <BoothScope key={boothId} boothId={boothId} />;
}
function BoothScope({ boothId }) {
  const { pathname } = useLocation();
  const focused = /\/round\/|\/reconciliation\/[^/]+\/correct/.test(pathname);
  const [revision, setRevision] = useState(0);
  const { data, loading, error } = useBooths(revision);
  if (loading) return <Loading label="Verifying booth…" />;
  if (error) return <LoadError error={error} retry={() => setRevision(value => value + 1)} />;
  const booth = data.items.find(item => String(item.id) === boothId);
  if (!booth) return <><FocusedHeader /><main className="page narrow"><EmptyState title="Booth not available"><Link to="/owner/workspace">Choose an authorized booth</Link></EmptyState></main></>;
  return <>{focused ? null : <OwnerHeader booth={booth} booths={data.items} />}<Outlet context={booth} /></>;
}
function ManagementRoute({ Page, pageKey }) {
  const booth = useOutletContext();
  if (!booth.active) return <main className="page narrow"><EmptyState title="Inactive booth">
    <p>Current master-data management is unavailable. Historical reports remain accessible.</p>
    <Link to={`/owner/booths/${booth.id}/dashboard`}>Return to dashboard</Link>
  </EmptyState></main>;
  return <Page key={pageKey} />;
}
function CustomerDetailRoute() {
  const { id } = useParams();
  return <ManagementRoute Page={CustomerDetailPage} pageKey={id} />;
}
function DashboardRoute() { return <Dashboard booth={useOutletContext()} />; }
function AccountPage({ owner }) {
  return <>{owner && <FocusedHeader />}<main className="page narrow stack"><h1>Account settings</h1><PasswordChange />{owner && <Link to="/owner">Return to workspace</Link>}</main></>;
}
function LinemanLayout() {
  const { pathname } = useLocation();
  const { businessDate } = useAuth();
  const [revision, setRevision] = useState(0);
  const territoryResource = useResource(withQuery('/lineman/territories', { date: businessDate }), revision);
  const reloadTerritories = () => setRevision(value => value + 1);
  return <>{!pathname.startsWith('/lineman/round/') && <LinemanHeader territories={territoryResource.data} />}<Outlet context={{ territoryResource, reloadTerritories }} /></>;
}
function ApplicationRoutes() {
  const { state, user, error, refresh } = useAuth();
  if (state === 'loading') return <main className="page narrow"><Loading label="Checking your session…" /></main>;
  if (state === 'error') return <main className="page narrow"><LoadError error={error} retry={() => refresh().catch(() => {})} /></main>;
  const home = user ? (user.role === 'owner' ? '/owner' : '/lineman') : '/owner/login';
  return <><SessionGuardBanner /><Routes>
    <Route path="/" element={<Navigate replace to={home} />} />
    <Route path="/owner/login" element={<LoginPage key="owner" role="owner" />} />
    <Route path="/lineman/login" element={<LoginPage key="lineman" role="lineman" />} />
    <Route element={<RoleGate role="owner" />}>
      <Route path="/owner" element={<OwnerHome />} />
      <Route path="/owner/workspace" element={<WorkspacePage />} />
      <Route path="/owner/workspace/account" element={<AccountPage owner />} />
      <Route path="/owner/workspace/catalogue" element={<><FocusedHeader /><CataloguePage /></>} />
      <Route path="/owner/booths/:boothId" element={<BoothGate />}>
        <Route index element={<Navigate replace to="dashboard" />} />
        <Route path="dashboard" element={<DashboardRoute />} />
        <Route path="reconciliation" element={<ReconciliationPage />} />
        <Route path="reconciliation/:roundId/correct" element={<CorrectionPage />} />
        <Route path="report" element={<MonthlyReportPage />} />
        <Route path="territories" element={<ManagementRoute Page={TerritoriesPage} />} />
        <Route path="linemen" element={<ManagementRoute Page={LinemenPage} />} />
        <Route path="customers" element={<ManagementRoute Page={CustomersPage} />} />
        <Route path="customers/:id/quantity" element={<CustomerDetailRoute />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="round/:territoryId/:date/:step" element={<RoundPage owner />} />
      </Route>
    </Route>
    <Route element={<RoleGate role="lineman" />}>
      <Route path="/lineman" element={<LinemanLayout />}>
        <Route index element={<LinemanHome />} />
        <Route path="history" element={<LinemanHistory />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="round/:territoryId/:date/:step" element={<RoundPage />} />
      </Route>
    </Route>
    <Route path="*" element={<main className="page narrow"><EmptyState title="Page not found"><Link to={home}>Return to DairyTrack</Link></EmptyState></main>} />
  </Routes></>;
}
const router = createBrowserRouter([{ path: '*', element: <AuthProvider><ApplicationRoutes /></AuthProvider> }]);
export default function App() { return <RouterProvider router={router} />; }

import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import { Loading } from './components/ui.jsx';
import { useRevealObserver } from './hooks/motion.js';
import { Login, Signup, Invite, NoOrganisation } from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NewInvestigation from './pages/NewInvestigation.jsx';
import Investigations from './pages/Investigations.jsx';
import InvestigationView from './pages/investigation/InvestigationView.jsx';
import Compare from './pages/Compare.jsx';
import ReviewQueue from './pages/ReviewQueue.jsx';
import Watchlist from './pages/Watchlist.jsx';
import Reports from './pages/Reports.jsx';
import LibraryPage from './pages/Library.jsx';
import Medicine from './pages/Medicine.jsx';
import DataPage from './pages/Data.jsx';
import NotificationsPage from './pages/Notifications.jsx';
import Account from './pages/Account.jsx';
import Sources from './pages/Sources.jsx';
import Members from './pages/admin/Members.jsx';
import Roles from './pages/admin/Roles.jsx';
import ActivityLog from './pages/admin/ActivityLog.jsx';
import OrgSettings from './pages/admin/OrgSettings.jsx';
import Usage from './pages/admin/Usage.jsx';
import Platform from './pages/admin/Platform.jsx';
import Landing from './pages/Landing.jsx';

function Gate({ children }) {
  const { loading, user, org } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="content"><Loading /></div>;
  if (!user && loc.pathname === '/') return <Landing />; // signed-out visitors to the front door see the landing page
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!org && !user.isPlatformAdmin) return <NoOrganisation />;
  return children;
}

export default function App() {
  useRevealObserver();
  return (
    <Routes>
      <Route path="/welcome" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/invite/:token" element={<Invite />} />
      <Route element={<Gate><Layout /></Gate>}>
        <Route index element={<Dashboard />} />
        <Route path="investigations" element={<Investigations />} />
        <Route path="investigations/new" element={<NewInvestigation />} />
        <Route path="investigations/compare" element={<Compare />} />
        <Route path="investigations/:id" element={<InvestigationView />} />
        <Route path="review" element={<ReviewQueue />} />
        <Route path="watchlist" element={<Watchlist />} />
        <Route path="reports" element={<Reports />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="medicines" element={<Medicine />} />
        <Route path="medicines/:name" element={<Medicine />} />
        <Route path="data" element={<DataPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="account" element={<Account />} />
        <Route path="sources" element={<Sources />} />
        <Route path="admin/members" element={<Members />} />
        <Route path="admin/roles" element={<Roles />} />
        <Route path="admin/activity" element={<ActivityLog />} />
        <Route path="activity" element={<ActivityLog />} />
        <Route path="usage" element={<Usage />} />
        <Route path="admin/settings" element={<OrgSettings />} />
        <Route path="admin/usage" element={<Usage />} />
        <Route path="platform" element={<Platform />} />
        <Route path="*" element={<div className="content"><h1>Page not found</h1><p className="muted" style={{ marginTop: 8 }}>The page you are looking for does not exist.</p></div>} />
      </Route>
    </Routes>
  );
}

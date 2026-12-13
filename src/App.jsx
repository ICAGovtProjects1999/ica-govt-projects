import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/context'
import Layout from './components/Layout'
import RequireModule from './components/RequireModule'
import { MODULES } from './lib/roles'
import ComingSoon from './pages/ComingSoon'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import MasterData from './pages/MasterData'
import Notifications from './pages/Notifications'
import Users from './pages/Users'
import TenderDetail from './pages/tenders/TenderDetail'
import TenderForm from './pages/tenders/TenderForm'
import TenderList from './pages/tenders/TenderList'
import ProjectDetail from './pages/projects/ProjectDetail'
import ProjectForm from './pages/projects/ProjectForm'
import ProjectList from './pages/projects/ProjectList'

function NoAccess() {
  const { signOut, profile } = useAuth()
  return (
    <div className="login">
      <h1>No access yet</h1>
      <p className="muted">
        {profile?.email ?? 'This account'} is signed in but has no active role. Ask Head Office to assign a role and scope.
      </p>
      <button type="button" onClick={signOut}>Sign out</button>
    </div>
  )
}

function Gate() {
  const { signedIn, hasAccess, loading } = useAuth()
  if (loading) return <p className="muted pad">Loading...</p>
  if (!signedIn) return <Login />
  if (!hasAccess) return <NoAccess />

  const planned = MODULES.filter((m) => !['dashboard', 'masterdata', 'users', 'tenders', 'projects'].includes(m.key))
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="master-data" element={<RequireModule module="masterdata"><MasterData /></RequireModule>} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="users" element={<RequireModule module="users"><Users /></RequireModule>} />
        <Route path="tenders" element={<RequireModule module="tenders"><TenderList /></RequireModule>} />
        <Route path="tenders/new" element={<RequireModule module="tenders"><TenderForm /></RequireModule>} />
        <Route path="tenders/:id" element={<RequireModule module="tenders"><TenderDetail /></RequireModule>} />
        <Route path="tenders/:id/edit" element={<RequireModule module="tenders"><TenderForm /></RequireModule>} />
        <Route path="projects" element={<RequireModule module="projects"><ProjectList /></RequireModule>} />
        <Route path="projects/new" element={<RequireModule module="projects"><ProjectForm /></RequireModule>} />
        <Route path="projects/:id" element={<RequireModule module="projects"><ProjectDetail /></RequireModule>} />
        <Route path="projects/:id/edit" element={<RequireModule module="projects"><ProjectForm /></RequireModule>} />
        {planned.map((m) => (
          <Route key={m.key} path={m.path.slice(1)} element={<RequireModule module={m.key}><ComingSoon module={m.key} /></RequireModule>} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </BrowserRouter>
  )
}

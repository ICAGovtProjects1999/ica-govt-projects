import { useEffect, useState } from 'react'
import { db } from './lib/supabase'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/context'
import Layout from './components/Layout'
import RequireModule from './components/RequireModule'
import { MODULES } from './lib/roles'
import ComingSoon from './pages/ComingSoon'
import SetPassword from './pages/SetPassword'
import AttendancePage from './pages/ops/AttendancePage'
import BatchOpsList from './pages/ops/BatchOpsList'
import ProgressPage from './pages/ops/ProgressPage'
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
import PartnerList from './pages/partners/PartnerList'
import CentreDetail from './pages/centres/CentreDetail'
import CentreForm from './pages/centres/CentreForm'
import CentreList from './pages/centres/CentreList'
import BatchDetail from './pages/batches/BatchDetail'
import BatchForm from './pages/batches/BatchForm'
import BatchList from './pages/batches/BatchList'
import BillingDetail from './pages/billing/BillingDetail'
import BillingList from './pages/billing/BillingList'
import CandidateDetail from './pages/candidates/CandidateDetail'
import CandidateList from './pages/candidates/CandidateList'
import CandidateUpload from './pages/candidates/CandidateUpload'
import PaymentsPage from './pages/payments/PaymentsPage'
import TrainerList from './pages/trainers/TrainerList'
import TrainerProfile from './pages/trainers/TrainerProfile'

function NoAccess() {
  const { signOut, profile } = useAuth()
  return (
    <div className="login">
      <h1>No access yet</h1>
      <p className="muted">
        {profile?.email ?? 'This account'} is signed in but has no active role. Ask Head - Govt Projects to assign a role and scope.
      </p>
      <button type="button" onClick={signOut}>Sign out</button>
    </div>
  )
}

// A signed-in trainer whose profile is not verified yet has no role, so he sees only his own profile page.
function TrainerOnly() {
  const { signOut, profile, openPasswordChange } = useAuth()
  const [state, setState] = useState('loading')
  useEffect(() => {
    if (!db || !profile) return undefined
    let cancelled = false
    db.from('trainers').select('id').eq('user_id', profile.id).maybeSingle().then(({ data }) => { if (!cancelled) setState(data ? 'yes' : 'no') })
    return () => { cancelled = true }
  }, [profile])
  if (state === 'loading') return <p className="muted pad">Loading...</p>
  if (state === 'no') return <NoAccess />
  return (
    <div>
      <div className="topbar"><strong>ICA Government Projects - Trainer</strong><span>{profile?.full_name} <button type="button" className="secondary" onClick={openPasswordChange}>Change password</button> <button type="button" className="secondary" onClick={signOut}>Sign out</button></span></div>
      <div className="content"><TrainerProfile self /></div>
    </div>
  )
}

function Gate() {
  const { signedIn, hasAccess, loading, passwordMode } = useAuth()
  if (loading) return <p className="muted pad">Loading...</p>
  if (!signedIn) return <Login />
  if (passwordMode) return <SetPassword />
  if (!hasAccess) return <TrainerOnly />

  const planned = MODULES.filter((m) => !['dashboard', 'masterdata', 'users', 'tenders', 'projects', 'partners', 'centres', 'batches', 'billing', 'trainers', 'myprofile', 'payments', 'trainees', 'attendance', 'assessments', 'certificates'].includes(m.key))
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
        <Route path="partners" element={<RequireModule module="partners"><PartnerList /></RequireModule>} />
        <Route path="centres" element={<RequireModule module="centres"><CentreList /></RequireModule>} />
        <Route path="centres/new" element={<RequireModule module="centres"><CentreForm /></RequireModule>} />
        <Route path="centres/:id" element={<RequireModule module="centres"><CentreDetail /></RequireModule>} />
        <Route path="centres/:id/edit" element={<RequireModule module="centres"><CentreForm /></RequireModule>} />
        <Route path="batches" element={<RequireModule module="batches"><BatchList /></RequireModule>} />
        <Route path="batches/new" element={<RequireModule module="batches"><BatchForm /></RequireModule>} />
        <Route path="batches/:id" element={<RequireModule module="batches"><BatchDetail /></RequireModule>} />
        <Route path="trainers" element={<RequireModule module="trainers"><TrainerList /></RequireModule>} />
        <Route path="trainers/:id" element={<RequireModule module="trainers"><TrainerProfile /></RequireModule>} />
        <Route path="my-profile" element={<RequireModule module="myprofile"><TrainerProfile self /></RequireModule>} />
        <Route path="billing" element={<RequireModule module="billing"><BillingList /></RequireModule>} />
        <Route path="billing/:id" element={<RequireModule module="billing"><BillingDetail /></RequireModule>} />
        <Route path="candidates" element={<RequireModule module="trainees"><CandidateList /></RequireModule>} />
        <Route path="candidates/new" element={<RequireModule module="trainees"><CandidateDetail /></RequireModule>} />
        <Route path="candidates/upload" element={<RequireModule module="trainees"><CandidateUpload /></RequireModule>} />
        <Route path="candidates/:id" element={<RequireModule module="trainees"><CandidateDetail /></RequireModule>} />
        <Route path="attendance" element={<RequireModule module="attendance"><BatchOpsList mode="attendance" /></RequireModule>} />
        <Route path="attendance/:id" element={<RequireModule module="attendance"><AttendancePage /></RequireModule>} />
        <Route path="assessments" element={<RequireModule module="assessments"><BatchOpsList mode="assessment" /></RequireModule>} />
        <Route path="assessments/:id" element={<RequireModule module="assessments"><ProgressPage mode="assessment" /></RequireModule>} />
        <Route path="certificates" element={<RequireModule module="certificates"><BatchOpsList mode="certification" /></RequireModule>} />
        <Route path="certificates/:id" element={<RequireModule module="certificates"><ProgressPage mode="certification" /></RequireModule>} />
        <Route path="payments" element={<RequireModule module="payments"><PaymentsPage /></RequireModule>} />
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

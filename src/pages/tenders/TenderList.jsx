import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'
import { TENDER_STATUS, compareTenders, deadlineFlag, effectiveLastDate, isLive, tenderPermissions } from '../../lib/tenders'
import { buildActions } from '../../lib/tenderActions'
import ActionPanel from './ActionPanel'
import DateInput from '../../components/DateInput'

export default function TenderList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const perms = tenderPermissions(roles)
  const [rows, setRows] = useState([])
  const [requests, setRequests] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  const [view, setView] = useState('live')
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('tenders').select('id, tender_ref, title, department, status, last_date, extended_date, project_value, emd_amount, states(name)'),
      db.from('tender_payment_requests').select('id, tender_id, kind, status, tenders(tender_ref, title)'),
    ]).then(([t, r]) => {
      if (cancelled) return
      setRows(t.data ?? [])
      setRequests(r.data ?? [])
      const err = t.error || r.error
      setError(err ? err.message : null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const counts = useMemo(() => ({ live: rows.filter((t) => isLive(t)).length, closed: rows.filter((t) => !isLive(t)).length }), [rows])
  const actions = useMemo(() => buildActions(roles, rows, requests), [roles, rows, requests])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows
      .filter((t) => {
        if (view === 'live' && !isLive(t)) return false
        if (view === 'closed' && isLive(t)) return false
        if (status !== 'all' && t.status !== status) return false
        const d = effectiveLastDate(t)
        if (from && (!d || d < from)) return false
        if (to && (!d || d > to)) return false
        if (!q) return true
        return [t.tender_ref, t.title, t.department, t.states?.name].some((v) => v && v.toLowerCase().includes(q))
      })
      .sort((a, b) => compareTenders(a, b))
  }, [rows, view, status, search, from, to])

  if (!db) return <p className="notice">Connect Supabase to view tenders.</p>

  return (
    <div>
      <div className="row-between">
        <h1>Tenders</h1>
        {perms.create && <button type="button" onClick={() => navigate('/tenders/new')}>New tender</button>}
      </div>
      <ActionPanel items={actions} />
      <div className="tabs">
        {[['live', `Live (${counts.live})`], ['closed', `Closed (${counts.closed})`], ['all', `All (${rows.length})`]].map(([k, label]) => (
          <button type="button" key={k} className={view === k ? 'tab active' : 'tab'} onClick={() => setView(k)}>{label}</button>
        ))}
      </div>
      <p className="muted">Live means the last date (or extended date) has not passed. Live tenders are listed first, closing soonest at the top; closed tenders follow, most recently closed first.</p>
      <div className="toolbar">
        <input placeholder="Search tender ID, name, department, state" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          {Object.entries(TENDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <label className="inline">Last date from <DateInput value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="inline">to <DateInput value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {(from || to) && <button type="button" className="secondary" onClick={() => { setFrom(''); setTo('') }}>Clear dates</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading...</p>
      ) : shown.length === 0 ? (
        <p className="muted">No tenders to show.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Tender ID</th><th>Name</th><th>Department</th><th>State</th><th>Last date</th><th>Value</th><th>EMD</th><th>Status</th></tr>
          </thead>
          <tbody>
            {shown.map((t) => {
              const flag = deadlineFlag(t)
              return (
                <tr key={t.id} className={`clickable ${t.status === 'lost' ? 'lost' : ''}`} onClick={() => navigate(`/tenders/${t.id}`)}>
                  <td><Link to={`/tenders/${t.id}`} onClick={(e) => e.stopPropagation()}>{t.tender_ref}</Link></td>
                  <td>{t.title}</td>
                  <td>{t.department}</td>
                  <td>{t.states?.name ?? 'Pan-India'}</td>
                  <td>
                    {formatDate(effectiveLastDate(t))}
                    {flag && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}
                    {!isLive(t) && !flag && <> <span className="badge">Closed</span></>}
                  </td>
                  <td>{formatMoney(t.project_value)}</td>
                  <td>{formatMoney(t.emd_amount)}</td>
                  <td><span className={`badge ${t.status}`}>{TENDER_STATUS[t.status].label}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}

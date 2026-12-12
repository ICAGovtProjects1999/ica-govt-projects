import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { TENDER_STATUS, deadlineFlag, effectiveLastDate, tenderPermissions } from '../../lib/tenders'

export default function TenderList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const perms = tenderPermissions(roles)
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!supabase) return undefined
    let cancelled = false
    supabase
      .from('tenders')
      .select('id, tender_ref, title, department, status, last_date, extended_date, project_value, emd_amount, states(name)')
      .order('last_date', { ascending: true, nullsFirst: false })
      .then(({ data, error: err }) => {
        if (cancelled) return
        setRows(data ?? [])
        setError(err ? err.message : null)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((t) => {
      if (status !== 'all' && t.status !== status) return false
      if (!q) return true
      return [t.tender_ref, t.title, t.department, t.states?.name].some((v) => v && v.toLowerCase().includes(q))
    })
  }, [rows, status, search])

  if (!supabase) return <p className="notice">Connect Supabase to view tenders.</p>

  return (
    <div>
      <div className="row-between">
        <h1>Tenders</h1>
        {perms.create && <button type="button" onClick={() => navigate('/tenders/new')}>New tender</button>}
      </div>
      <div className="toolbar">
        <input placeholder="Search tender ID, name, department, state" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          {Object.entries(TENDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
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
                <tr key={t.id} className="clickable" onClick={() => navigate(`/tenders/${t.id}`)}>
                  <td><Link to={`/tenders/${t.id}`} onClick={(e) => e.stopPropagation()}>{t.tender_ref}</Link></td>
                  <td>{t.title}</td>
                  <td>{t.department}</td>
                  <td>{t.states?.name ?? 'Pan-India'}</td>
                  <td>
                    {formatDate(effectiveLastDate(t))}
                    {flag && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}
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

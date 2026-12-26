import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatDate } from '../lib/format'
import { db } from '../lib/supabase'

const KIND_LABEL = {
  decision_needed: 'Decision needed',
  accounts_action: 'Accounts action',
  payment_action: 'Payment action',
  approval_needed: 'Approval needed',
  billing_due: 'Billing due',
  action: 'Action',
  flag: 'FLAG',
  info: 'Update',
}
const URGENT = ['flag', 'billing_due', 'approval_needed', 'decision_needed', 'accounts_action', 'payment_action', 'action']

export default function Notifications() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(Boolean(db))

  const load = useCallback(async () => {
    const { data, error: err } = await db.from('notifications').select('*').order('created_at', { ascending: false })
    setRows(data ?? [])
    setError(err ? err.message : null)
    setLoading(false)
    window.dispatchEvent(new Event('notifications-changed'))
  }, [])

  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view notifications.</p>

  async function open(n) {
    if (!n.read_at) await db.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
    if (n.link) navigate(n.link)
    else if (n.invoice_id) navigate(`/billing/${n.invoice_id}`)
    else if (n.project_id) navigate(`/projects/${n.project_id}`)
    else if (n.tender_id) navigate(`/tenders/${n.tender_id}`)
    else load()
  }

  async function markAllRead() {
    const { error: err } = await db.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
    if (err) setError(err.message)
    else load()
  }

  const unread = rows.filter((n) => !n.read_at).length
  const flags = rows.filter((n) => n.kind === 'flag' && !n.read_at).length
  const shown = rows.filter((n) => (filter === 'flags' ? n.kind === 'flag' : filter === 'unread' ? !n.read_at : filter === 'action' ? !n.read_at && n.kind !== 'info' : true))

  return (
    <div>
      <div className="row-between">
        <h1>Notifications</h1>
        {unread > 0 && <button type="button" className="secondary" onClick={markAllRead}>Mark all as read</button>}
      </div>
      <div className="row-between" style={{ justifyContent: 'flex-start', gap: 8, margin: '8px 0' }}>
        {[['all', 'All'], ['unread', `Unread (${unread})`], ['action', 'Needs my action'], ['flags', `Flags (${flags})`]].map(([k, l]) => (
          <button key={k} type="button" className={filter === k ? '' : 'secondary'} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <p className="muted">A notification means work has come to you or moved on. A red FLAG means a step has been waiting for 2 days or more (it goes to the AVP and the Head after 4 days). Click a row to open the page. You are told here whenever work comes to you or moves on to someone else. Email alerts are added when the system is connected to the mail service.</p>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : shown.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Message</th></tr></thead>
          <tbody>
            {shown.map((n) => (
              <tr key={n.id} className={`clickable ${n.read_at ? '' : 'unread'}`} onClick={() => open(n)}>
                <td>{formatDate(n.created_at)}</td>
                <td><span className={n.kind === 'flag' ? 'badge red' : URGENT.includes(n.kind) ? 'badge amber' : 'badge'}>{KIND_LABEL[n.kind] ?? n.kind}</span></td>
                <td>{n.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

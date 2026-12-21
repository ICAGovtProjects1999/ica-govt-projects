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
  info: 'Update',
}
const URGENT = ['billing_due', 'approval_needed', 'decision_needed', 'accounts_action', 'payment_action', 'action']

export default function Notifications() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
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
    if (n.invoice_id) navigate(`/billing/${n.invoice_id}`)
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

  return (
    <div>
      <div className="row-between">
        <h1>Notifications</h1>
        {unread > 0 && <button type="button" className="secondary" onClick={markAllRead}>Mark all as read</button>}
      </div>
      <p className="muted">You are told here whenever work comes to you or moves on to someone else. Email alerts are added when the system is connected to the mail service.</p>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Message</th></tr></thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.id} className={`clickable ${n.read_at ? '' : 'unread'}`} onClick={() => open(n)}>
                <td>{formatDate(n.created_at)}</td>
                <td><span className={URGENT.includes(n.kind) ? 'badge amber' : 'badge'}>{KIND_LABEL[n.kind] ?? n.kind}</span></td>
                <td>{n.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

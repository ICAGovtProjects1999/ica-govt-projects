import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { INVOICE_STATUS, billingPermissions, invoiceFlag, isDue } from '../../lib/billing'
import { formatDate, formatMoney } from '../../lib/format'
import InvoiceView from './InvoiceView'
import { db } from '../../lib/supabase'
import DateInput from '../../components/DateInput'

const today = () => new Date().toISOString().slice(0, 10)

export default function BillingDetail() {
  const { id } = useParams()
  const { roles } = useAuth()
  const perms = billingPermissions(roles)
  const [inv, setInv] = useState(null)
  const [project, setProject] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState({ entry_ref: '', entry_date: today(), gst_applicable: 'yes', gst_rate: '18', submitted_on: today(), received_on: today(), received_amount: '' })

  const load = useCallback(async () => {
    const i = await db.from('batch_invoices').select('*, batches(code, candidates, residential_candidates, training_centres(name, location), project_job_roles(trades(name)))').eq('id', id).maybeSingle()
    setInv(i.data)
    if (i.data) {
      const p = await db.from('projects').select('id, code, name, billing_dept_name, billing_account_no, billing_pan, billing_tan, billing_gst').eq('id', i.data.project_id).maybeSingle()
      setProject(p.data)
      setF((x) => ({ ...x, received_amount: i.data.total_amount ?? i.data.amount ?? '' }))
    }
    setError(i.error?.message ?? null)
    setLoading(false)
  }, [id])
  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view billing.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!inv) return <div><p className="muted">Not found, or you do not have access.</p><Link to="/billing">Back to billing</Link></div>

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function step(patch) {
    setError(null); setBusy(true)
    const { error: err } = await db.from('batch_invoices').update(patch).eq('id', id)
    setBusy(false)
    if (err) setError(err.message)
    else load()
  }
  function enterInAccounts(e) {
    e.preventDefault()
    const gst = f.gst_applicable === 'yes'
    step({ status: 'invoiced', entry_ref: f.entry_ref.trim(), entry_date: f.entry_date, gst_applicable: gst, gst_rate: gst ? Number(f.gst_rate || 18) : 0 })
  }

  const flag = invoiceFlag(inv)
  const st = INVOICE_STATUS[inv.status]
  const missingDetails = project && !(project.billing_dept_name && project.billing_account_no && project.billing_pan && project.billing_tan && project.billing_gst)
  const facts = [
    ['Batch', <Link key="b" to={`/batches/${inv.batch_id}`}>{inv.batches?.code}</Link>],
    ['Project', project ? <Link key="p" to={`/projects/${project.id}`}>{project.code} - {project.name}</Link> : '-'],
    ['Centre', `${inv.batches?.training_centres?.name} (${inv.batches?.training_centres?.location ?? '-'})`],
    ['Job role', inv.batches?.project_job_roles?.trades?.name],
    ['Bill', `${inv.tranche_name}`],
    ['Training part', `${formatMoney(inv.training_amount)} (${inv.training_percent}% of the training fee)`],
    ...(Number(inv.residential_percent) > 0 ? [['Residential part', inv.residential_amount === null ? 'Not known - the residential rate for this centre location is missing in the project' : `${formatMoney(inv.residential_amount)} (${inv.residential_percent}% of the residential charges)`]] : []),
    ['Amount before GST', inv.amount === null ? 'Not known' : formatMoney(inv.amount)],
    ['Milestone', inv.milestone ? `${inv.milestone}${inv.offset_days > 0 ? ` + ${inv.offset_days} days` : ''}` : '-'],
    ['Milestone date', inv.event_date ? formatDate(inv.event_date) : 'Not recorded yet by the training centre'],
    ['Due date', inv.due_date ? formatDate(inv.due_date) : '-'],
  ]

  return (
    <div>
      <p><Link to="/billing">Billing</Link> / {inv.batches?.code} / {inv.tranche_name}</p>
      <div className="row-between">
        <h1>{inv.tranche_name}</h1>
        <div><span className={`badge ${inv.status}`}>{st.label}</span>{flag?.text && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}</div>
      </div>
      <p className="muted">{st.note}</p>
      {error && <p className="error">{error}</p>}
      <div className="card"><dl className="facts">{facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>

      {inv.status === 'pending' && perms.approve && (
        <div className="card">
          <h2>Approve and send to Accounts</h2>
          {!isDue(inv) ? <p className="muted">{inv.due_date ? `This billing falls due on ${formatDate(inv.due_date)}. You can approve it from that date.` : 'The training centre has not yet recorded the milestone date.'}</p> : (
            <>
              <p className="muted">These department details come from the project and are sent to Accounts with the request.</p>
              <dl className="facts">
                <dt>Department</dt><dd>{project?.billing_dept_name || '-'}</dd><dt>Account number</dt><dd>{project?.billing_account_no || '-'}</dd>
                <dt>PAN</dt><dd>{project?.billing_pan || '-'}</dd><dt>TAN</dt><dd>{project?.billing_tan || '-'}</dd><dt>GST</dt><dd>{project?.billing_gst || '-'}</dd>
              </dl>
              {missingDetails && <p className="error">Some details are missing. Fill them in the project's billing details first ({project && <Link to={`/projects/${project.id}/edit`}>edit project</Link>}).</p>}
              <div className="actions"><button type="button" disabled={busy || missingDetails || inv.amount === null} onClick={() => step({ status: 'sent_to_accounts' })}>Approve and send to Accounts</button></div>
            </>
          )}
        </div>
      )}

      {inv.status !== 'pending' && (
        <div className="card">
          <h2>Sent to Accounts</h2>
          <dl className="facts">
            <dt>Approved on</dt><dd>{formatDate(inv.approved_at)}</dd><dt>Department</dt><dd>{inv.bill_dept_name}</dd><dt>Account number</dt><dd>{inv.bill_account_no}</dd>
            <dt>PAN</dt><dd>{inv.bill_pan}</dd><dt>TAN</dt><dd>{inv.bill_tan}</dd><dt>GST</dt><dd>{inv.bill_gst}</dd>
          </dl>
        </div>
      )}

      {inv.status === 'sent_to_accounts' && perms.invoice && (
        <form onSubmit={enterInAccounts} className="card">
          <h2>Accounting entry</h2>
          <p className="muted">Make the entry in the accounting software and record it here. You do not make the invoice: the system generates it from the project, entity and batch details, with the invoice number, GST and bank details filled in.</p>
          <div className="grid2">
            <label><span className="req">Accounting entry reference</span><input required value={f.entry_ref} onChange={set('entry_ref')} /></label>
            <label><span className="req">Entry date</span><DateInput required value={f.entry_date} onChange={set('entry_date')} /></label>
            <label><span className="req">GST</span>
              <select value={f.gst_applicable} onChange={set('gst_applicable')}><option value="yes">GST applicable (added on top)</option><option value="no">Non-GST</option></select>
            </label>
            {f.gst_applicable === 'yes' && <label>GST rate (%)<input type="number" min="0" max="40" step="any" value={f.gst_rate} onChange={set('gst_rate')} /></label>}
          </div>
          <div className="actions"><button type="submit" disabled={busy}>Save entry and generate the invoice</button></div>
        </form>
      )}

      {['invoiced', 'submitted', 'received'].includes(inv.status) && (
        <>
          <div className="actions"><button type="button" className="secondary" onClick={() => window.print()}>Print or save as PDF</button></div>
          <InvoiceView inv={inv} />
          <div className="card">
            <dl className="facts">
              {inv.submitted_on && <><dt>Submitted to department on</dt><dd>{formatDate(inv.submitted_on)}</dd></>}
              {inv.received_on && <><dt>Received</dt><dd>{formatMoney(inv.received_amount)} on {formatDate(inv.received_on)}</dd></>}
            </dl>
            {inv.status === 'invoiced' && perms.submit && (
              <div className="toolbar">
                <label className="inline">Submitted to the department on <DateInput value={f.submitted_on} onChange={set('submitted_on')} /></label>
                <button type="button" disabled={busy} onClick={() => step({ status: 'submitted', submitted_on: f.submitted_on })}>Mark submitted to the department</button>
              </div>
            )}
            {inv.status === 'submitted' && perms.receive && (
              <div className="toolbar">
                <label className="inline">Received on <DateInput value={f.received_on} onChange={set('received_on')} /></label>
                <label className="inline">Amount (Rs) <input type="number" min="0" step="any" value={f.received_amount} onChange={set('received_amount')} /></label>
                <button type="button" disabled={busy} onClick={() => step({ status: 'received', received_on: f.received_on, received_amount: Number(f.received_amount) })}>Record the receipt</button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'
import { DOC_TYPES, REQUEST_KIND, REQUEST_STATUS, TENDER_STATUS, deadlineFlag, tenderPermissions } from '../../lib/tenders'

const BUCKET = 'tender-docs'

async function uploadFile(tenderId, file) {
  const safe = file.name.replace(/[^\w.\- ]+/g, '_')
  const path = `${tenderId}/${Date.now()}-${safe}`
  const { error } = await db.storage.from(BUCKET).upload(path, file, { upsert: false })
  if (error) throw error
  return path
}

async function openFile(path) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 60)
  if (error) throw error
  window.open(data.signedUrl, '_blank', 'noopener')
}

function Facts({ t }) {
  const rows = [
    ['Department', t.department],
    ['State', t.states?.name ?? 'Pan-India / multiple states'],
    ['Scheme', t.schemes?.name ?? '-'],
    ['Start date', formatDate(t.published_date)],
    ['Last date', formatDate(t.last_date)],
    ['Extended date', formatDate(t.extended_date)],
    ['Submission time', t.submission_time ?? '-'],
    ['Project value', formatMoney(t.project_value)],
    ['EMD', formatMoney(t.emd_amount)],
    ['Tender fee', formatMoney(t.tender_fee)],
    ['PBG', formatMoney(t.pbg_amount)],
    ['Mode of payment', t.payment_mode ?? '-'],
    ['Submission mode', t.submission_mode ?? '-'],
    ['Payment terms', t.payment_terms ?? '-'],
    ['Corrigendum', t.corrigendum ?? '-'],
    ['Notes', t.notes ?? '-'],
  ]
  return (
    <dl className="facts">
      {rows.map(([k, v]) => (<div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>))}
      {t.source_url && <><dt>Tender link</dt><dd><a href={t.source_url} target="_blank" rel="noreferrer">{t.source_url}</a></dd></>}
    </dl>
  )
}

function RequestForm({ tender, existing, onDone }) {
  const available = Object.keys(REQUEST_KIND).filter((k) => !existing.some((r) => r.kind === k))
  const [kind, setKind] = useState(available[0] ?? '')
  const defaults = { tender_fee: tender.tender_fee, emd: tender.emd_amount, pbg: tender.pbg_amount }
  const [amount, setAmount] = useState(defaults[available[0]] ?? '')
  const [neededBy, setNeededBy] = useState('')
  const [instrument, setInstrument] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)

  if (available.length === 0) return null

  async function submit(e) {
    e.preventDefault()
    setError(null)
    const { error: err } = await db.from('tender_payment_requests').insert({
      tender_id: tender.id,
      kind,
      amount: Number(amount),
      needed_by: neededBy || null,
      instrument: instrument || null,
      request_note: note || null,
    })
    if (err) setError(err.message)
    else onDone()
  }

  return (
    <form onSubmit={submit} className="card">
      <h3>Request from Accounts</h3>
      {error && <p className="error">{error}</p>}
      <div className="grid2">
        <label>
          For
          <select value={kind} onChange={(e) => { setKind(e.target.value); setAmount(defaults[e.target.value] ?? '') }}>
            {available.map((k) => <option key={k} value={k}>{REQUEST_KIND[k]}</option>)}
          </select>
        </label>
        <label>Amount (Rs)<input type="number" min="1" step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Needed by<input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} /></label>
        <label>Instrument<input placeholder="Online, DD, bank guarantee" value={instrument} onChange={(e) => setInstrument(e.target.value)} /></label>
      </div>
      <label>Note for Accounts<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="submit">Send request</button>
    </form>
  )
}

function PaymentRow({ request, canEnter, canPay, onChange }) {
  const [entryRef, setEntryRef] = useState('')
  const [accountNote, setAccountNote] = useState('')
  const [paidOn, setPaidOn] = useState('')
  const [ref, setRef] = useState('')
  const [file, setFile] = useState(null)
  const [payNote, setPayNote] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function step(patch) {
    setError(null)
    const { error: err } = await db.from('tender_payment_requests').update(patch).eq('id', request.id)
    if (err) throw err
    onChange()
  }

  async function markEntered(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await step({ status: 'entered', entry_ref: entryRef, account_note: accountNote || null })
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  async function notRequired() {
    try {
      await step({ status: 'not_required' })
    } catch (err) {
      setError(err.message)
    }
  }

  async function markPaid(e) {
    e.preventDefault()
    setError(null)
    if (!file) { setError('Attach the proof document'); return }
    setBusy(true)
    try {
      const path = await uploadFile(request.tender_id, file)
      await step({ status: 'paid', paid_on: paidOn, reference_no: ref, proof_path: path, payment_note: payNote || null })
      await db.from('tender_documents').insert({ tender_id: request.tender_id, doc_type: 'other', file_name: `${REQUEST_KIND[request.kind]} payment proof - ${file.name}`, storage_path: path })
      onChange()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  return (
    <tr>
      <td>{REQUEST_KIND[request.kind]}</td>
      <td>{formatMoney(request.amount)}</td>
      <td>{formatDate(request.needed_by)}</td>
      <td>{request.instrument ?? '-'}</td>
      <td><span className={`badge ${request.status}`}>{REQUEST_STATUS[request.status]}</span></td>
      <td>
        {error && <p className="error">{error}</p>}
        {request.request_note && request.status === 'requested' && <p className="muted">{request.request_note}</p>}
        {request.status === 'requested' && canEnter && (
          <form onSubmit={markEntered}>
            <label>Accounts entry reference<input required value={entryRef} onChange={(e) => setEntryRef(e.target.value)} /></label>
            <label>Note for Payment team<input value={accountNote} onChange={(e) => setAccountNote(e.target.value)} /></label>
            <div className="actions">
              <button type="submit" disabled={busy}>Mark entered</button>
              <button type="button" className="secondary" onClick={notRequired}>Not required</button>
            </div>
          </form>
        )}
        {request.status === 'requested' && !canEnter && <span className="muted">Waiting for Accounts entry</span>}
        {['entered', 'paid'].includes(request.status) && (
          <p>Accounts entry {request.entry_ref} on {formatDate(request.entered_on)}{request.account_note ? ` - ${request.account_note}` : ''}</p>
        )}
        {request.status === 'entered' && canPay && (
          <form onSubmit={markPaid}>
            <label>Date paid<input type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
            <label>UTR / DD / BG number<input required value={ref} onChange={(e) => setRef(e.target.value)} /></label>
            <label>Proof of payment<input type="file" required onChange={(e) => setFile(e.target.files[0] ?? null)} /></label>
            <label>Note<input value={payNote} onChange={(e) => setPayNote(e.target.value)} /></label>
            <div className="actions"><button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Mark paid'}</button></div>
          </form>
        )}
        {request.status === 'entered' && !canPay && <span className="muted">Waiting for the Payment team</span>}
        {request.status === 'paid' && (
          <p>
            Paid on {formatDate(request.paid_on)}, ref {request.reference_no}{' '}
            <button type="button" className="link" onClick={() => openFile(request.proof_path)}>proof</button>
          </p>
        )}
      </td>
    </tr>
  )
}

function Documents({ tender, docs, canUpload, onChange }) {
  const [file, setFile] = useState(null)
  const [type, setType] = useState('tender_notice')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function upload(e) {
    e.preventDefault()
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const path = await uploadFile(tender.id, file)
      const { error: err } = await db.from('tender_documents').insert({ tender_id: tender.id, doc_type: type, file_name: file.name, storage_path: path })
      if (err) throw err
      setFile(null)
      e.target.reset()
      onChange()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  return (
    <div className="card">
      <h2>Documents</h2>
      {error && <p className="error">{error}</p>}
      {docs.length === 0 ? <p className="muted">No documents yet.</p> : (
        <table>
          <thead><tr><th>Type</th><th>File</th><th>Added</th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td>{DOC_TYPES[d.doc_type]}</td>
                <td><button type="button" className="link" onClick={() => openFile(d.storage_path).catch((err) => setError(err.message))}>{d.file_name}</button></td>
                <td>{formatDate(d.uploaded_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canUpload && (
        <form onSubmit={upload} className="toolbar">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input type="file" required onChange={(e) => setFile(e.target.files[0] ?? null)} />
          <button type="submit" disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</button>
        </form>
      )}
    </div>
  )
}

export default function TenderDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { roles } = useAuth()
  const perms = tenderPermissions(roles)
  const [tender, setTender] = useState(null)
  const [requests, setRequests] = useState([])
  const [docs, setDocs] = useState([])
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  const load = useCallback(async () => {
    const [t, r, d] = await Promise.all([
      db.from('tenders').select('*, states(name), schemes(name)').eq('id', id).maybeSingle(),
      db.from('tender_payment_requests').select('*').eq('tender_id', id).order('created_at'),
      db.from('tender_documents').select('*').eq('tender_id', id).order('uploaded_at', { ascending: false }),
    ])
    setTender(t.data)
    setRequests(r.data ?? [])
    setDocs(d.data ?? [])
    const err = t.error || r.error || d.error
    setError(err ? err.message : null)
    setLoading(false)
  }, [id])

  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view tenders.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!tender) return <div><p className="muted">Tender not found, or you do not have access to it.</p><Link to="/tenders">Back to tenders</Link></div>

  async function move(status, extra = {}) {
    setError(null)
    const { error: err } = await db.from('tenders').update({ status, ...extra }).eq('id', id)
    if (err) setError(err.message)
    else { setNote(''); load() }
  }

  const st = TENDER_STATUS[tender.status]
  const flag = deadlineFlag(tender)
  const openRequests = requests.filter((r) => ['requested', 'entered'].includes(r.status)).length
  const live = ['identified', 'go', 'submitted'].includes(tender.status)

  return (
    <div>
      <p><Link to="/tenders">Tenders</Link> / {tender.tender_ref}</p>
      <div className="row-between">
        <h1>{tender.title}</h1>
        <div>
          <span className={`badge ${tender.status}`}>{st.label}</span>
          {flag && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}
        </div>
      </div>
      <p className="muted">{st.note}</p>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <Facts t={tender} />
        {perms.edit && live && (
          <div className="actions"><button type="button" className="secondary" onClick={() => navigate(`/tenders/${id}/edit`)}>Edit details</button></div>
        )}
      </div>

      {(tender.decided_at || tender.decision_note) && (
        <div className="card">
          <h2>Decision</h2>
          <dl className="facts">
            <dt>Decided on</dt><dd>{formatDate(tender.decided_at)}</dd>
            <dt>Note</dt><dd>{tender.decision_note ?? '-'}</dd>
            {tender.submitted_at && <><dt>Bid submitted on</dt><dd>{formatDate(tender.submitted_at)}</dd></>}
            {tender.outcome_note && <><dt>Outcome note</dt><dd>{tender.outcome_note}</dd></>}
          </dl>
        </div>
      )}

      {perms.decide && tender.status === 'identified' && (
        <div className="card">
          <h2>Go / no-bid decision</h2>
          <label>Reason<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="actions">
            <button type="button" onClick={() => move('go', { decision_note: note || null })}>Go - prepare the bid</button>
            <button type="button" className="danger" onClick={() => move('no_go', { decision_note: note || null })}>No bid</button>
          </div>
        </div>
      )}

      {['go', 'submitted', 'won', 'lost'].includes(tender.status) && (
        <div className="card">
          <h2>Tender fee, EMD and PBG</h2>
          {requests.length === 0 ? <p className="muted">No requests yet.</p> : (
            <table>
              <thead><tr><th>For</th><th>Amount</th><th>Needed by</th><th>Instrument</th><th>Status</th><th>Progress</th></tr></thead>
              <tbody>
                {requests.map((r) => <PaymentRow key={r.id} request={r} canEnter={perms.recordEntry} canPay={perms.recordPayment} onChange={load} />)}
              </tbody>
            </table>
          )}
          {perms.requestFunds && tender.status === 'go' && <RequestForm tender={tender} existing={requests} onDone={load} />}
        </div>
      )}

      <Documents tender={tender} docs={docs} canUpload={perms.upload && live} onChange={load} />

      <div className="actions">
        {perms.submit && tender.status === 'go' && (
          <button type="button" disabled={openRequests > 0} title={openRequests > 0 ? 'Accounts and the Payment team must complete the open requests first' : ''} onClick={() => move('submitted')}>
            Mark bid submitted
          </button>
        )}
        {perms.outcome && tender.status === 'submitted' && (
          <>
            <button type="button" onClick={() => move('won')}>Mark won</button>
            <button type="button" className="secondary" onClick={() => move('lost')}>Mark lost</button>
          </>
        )}
        {perms.outcome && live && (
          <button type="button" className="secondary" onClick={() => move('cancelled')}>Cancel tender</button>
        )}
      </div>
      {openRequests > 0 && tender.status === 'go' && perms.submit && (
        <p className="muted">The bid can be marked submitted after Accounts and the Payment team complete {openRequests} open request{openRequests === 1 ? '' : 's'}.</p>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { TEMPLATE_HEADERS, TEMPLATE_MARKER, friendlyCandidateError, parseCandidateRows } from '../../lib/candidates'
import { downloadTemplate, readTable } from '../../lib/excel'
import { STATES } from '../../lib/india'
import { db } from '../../lib/supabase'

// Excel upload of candidates. Every mandatory field must be filled in every row, otherwise nothing is uploaded.
export default function CandidateUpload() {
  const navigate = useNavigate()
  const [centres, setCentres] = useState([])
  const [tc, setTc] = useState('')
  const [result, setResult] = useState(null)
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (db) db.from('training_centres').select('id, code, name').eq('is_active', true).order('name').then(({ data }) => setCentres(data ?? []))
  }, [])

  async function onFile(e) {
    const file = e.target.files[0]
    setResult(null); setError(null)
    if (!file) return
    setFileName(file.name); setBusy(true)
    try {
      const table = await readTable(file)
      const first = parseCandidateRows(table)
      let errors = first.errors
      if (first.rows.length) {
        const { data } = await db.from('candidates').select('aadhaar_no').in('aadhaar_no', first.rows.map((r) => r.aadhaar_no))
        const again = parseCandidateRows(table, new Set((data ?? []).map((x) => x.aadhaar_no)))
        errors = again.errors
        setResult({ rows: again.rows, errors })
      } else setResult({ rows: [], errors })
    } catch (err) { setError(`The file could not be read: ${err.message}`) }
    setBusy(false)
  }
  async function upload() {
    setBusy(true); setError(null)
    const rows = result.rows.map((r) => ({ ...r, tc_id: tc, source: 'excel' }))
    const { error: err } = await db.from('candidates').insert(rows)
    setBusy(false)
    if (err) setError(`Nothing was uploaded. ${friendlyCandidateError(err.message)}${/duplicate|unique/i.test(err.message) ? ' (an Aadhaar number in the file may be registered at another centre)' : ''}`)
    else navigate('/candidates', { state: { flash: `${rows.length} candidate${rows.length === 1 ? '' : 's'} uploaded and saved successfully` } })
  }

  if (!db) return <p className="notice">Connect Supabase to upload candidates.</p>
  return (
    <div>
      <p><Link to="/candidates">Candidates</Link> / Upload Excel</p>
      <h1>Upload candidates from Excel</h1>
      <div className="card">
        <p className="muted">Use the candidate sheet format. These columns must be filled for every candidate: Candidate Name, Gender, DOB, Cast Category, Highest Qualification, Aadhar No, State, District, Address and Candidate Mobile No. The candidate must be at least 17 years 6 months old on the day of upload. If any row has a problem the whole file is rejected and nothing is uploaded; fix the sheet and upload it again. Documents are added afterwards on each candidate.</p>
        <p><button type="button" className="secondary" onClick={() => downloadTemplate('Candidate_Details.xlsx', TEMPLATE_HEADERS, [TEMPLATE_MARKER], { title: 'States', values: STATES })}>Download the Excel format</button></p>
        <div className="grid2">
          <label>Training centre<span className="req" /><select value={tc} onChange={(e) => setTc(e.target.value)}><option value="">Select</option>{centres.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></label>
          <label>Excel file (.xlsx)<input type="file" accept=".xlsx" disabled={busy} onChange={onFile} /></label>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {busy && <p className="muted">Working...</p>}
      {result && result.errors.length > 0 && (
        <div className="card">
          <h2>{fileName} cannot be uploaded</h2>
          <p className="error-text">{result.errors.length} problem(s) found. Correct them in the sheet and upload again.</p>
          <ul className="plain">{result.errors.slice(0, 200).map((m, i) => <li key={i} className="error-text">- {m}</li>)}</ul>
          {result.errors.length > 200 && <p className="muted">...and {result.errors.length - 200} more.</p>}
        </div>
      )}
      {result && result.errors.length === 0 && (
        <div className="card">
          <h2>{result.rows.length} candidates are ready to upload</h2>
          <table>
            <thead><tr><th>Name</th><th>Gender</th><th>DOB</th><th>Category</th><th>State / district</th><th>Mobile</th></tr></thead>
            <tbody>{result.rows.slice(0, 10).map((r) => <tr key={r.aadhaar_no}><td>{r.full_name}</td><td>{r.gender}</td><td>{r.dob}</td><td>{r.caste_category}</td><td>{r.state} / {r.district}</td><td>{r.mobile}</td></tr>)}</tbody>
          </table>
          {result.rows.length > 10 && <p className="muted">...and {result.rows.length - 10} more.</p>}
          <button type="button" disabled={busy || !tc} onClick={upload}>{tc ? `Upload ${result.rows.length} candidates` : 'Choose the training centre first'}</button>
        </div>
      )}
    </div>
  )
}

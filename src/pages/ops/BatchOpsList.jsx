import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

const TEXT = {
  attendance: { title: 'Attendance and daily photos', note: 'Running batches. The trainer marks the attendance and takes the entry, first half, second half and exit photos and one training video every day.', path: '/attendance' },
  assessment: { title: 'Assessments', note: 'Completed batches (end date passed). The trainer marks the candidates who were assessed and uploads the assessment attendance sheet.', path: '/assessments' },
  certification: { title: 'Certificates', note: 'Completed batches (end date passed). Mark the candidates who are certified and upload the result sheet.', path: '/certificates' },
}

// List of started batches with their summary, for the three daily-work pages.
export default function BatchOpsList({ mode }) {
  const t = TEXT[mode]
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  useEffect(() => {
    if (!db) return
    Promise.all([
      db.from('batch_ops_summary').select('*').order('start_date', { ascending: false }),
      db.from('batches').select('id, training_centres(name), trainers(full_name), project_job_roles(trades(name))'),
    ]).then(([s, b]) => {
      const info = Object.fromEntries((b.data ?? []).map((x) => [x.id, x]))
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      setRows((s.data ?? []).filter((r) => mode === 'attendance' || r.end_date < today).map((r) => ({ ...r, ...info[r.batch_id] })))
      setError(s.error?.message ?? null); setLoading(false)
    })
  }, [mode])
  if (!db) return <p className="notice">Connect Supabase to use this page.</p>
  return (
    <div>
      <h1>{t.title}</h1>
      <p className="muted">{t.note}</p>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">{mode === 'attendance' ? 'No batch is running yet. A batch appears here after the Centre Manager approves it and its start date has come.' : 'No batch is completed yet. A batch appears here after its end date has passed.'}</p> : (
        <table>
          <thead><tr><th>Batch</th><th>Centre</th><th>Job role</th><th>Trainer</th><th>Dates</th><th>Candidates</th>
            {mode === 'attendance' && <><th>Days marked</th><th>Present %</th><th>Photo days complete</th></>}
            {mode === 'assessment' && <><th>Assessed</th><th>Sheets</th></>}
            {mode === 'certification' && <><th>Assessed</th><th>Certified</th><th>Sheets</th></>}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.batch_id}>
                <td><Link to={`${t.path}/${r.batch_id}`}>{r.code}</Link></td><td>{r.training_centres?.name}</td><td>{r.project_job_roles?.trades?.name}</td><td>{r.trainers?.full_name ?? '-'}</td>
                <td>{formatDate(r.start_date)} to {formatDate(r.end_date)}</td><td>{r.enrolled}</td>
                {mode === 'attendance' && <><td>{r.days_marked} of {r.days_elapsed}</td><td>{r.present_pct ?? '-'}</td><td>{r.media_complete_days} of {r.days_elapsed}{r.media_outside_range > 0 && <> <span className="badge amber">{r.media_outside_range} outside 200 m</span></>}</td></>}
                {mode === 'assessment' && <><td>{r.assessed} of {r.enrolled}</td><td>{r.assessment_sheets}</td></>}
                {mode === 'certification' && <><td>{r.assessed} of {r.enrolled}</td><td>{r.certified} of {r.enrolled}</td><td>{r.certification_sheets}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

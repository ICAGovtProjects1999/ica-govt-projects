import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { todayIST } from '../../lib/ops'
import { db } from '../../lib/supabase'

// Batch-wise summary of the daily work of a running batch.
export default function OpsCard({ batch }) {
  const [s, setS] = useState(undefined)
  const [today] = useState(todayIST)
  useEffect(() => {
    if (!db) return
    db.from('batch_ops_summary').select('*').eq('batch_id', batch.id).maybeSingle().then(({ data }) => setS(data ?? null))
  }, [batch.id])
  if (!s) return null
  return (
    <div className="card">
      <h2>Running batch summary</h2>
      <table>
        <tbody>
          <tr><td>Attendance marked</td><td>{s.days_marked} of {s.days_elapsed} days{s.present_pct != null ? `, average present ${s.present_pct}%` : ''}</td><td><Link to={`/attendance/${batch.id}`}>Open attendance and photos</Link></td></tr>
          <tr><td>Days with all 4 photos and the video</td><td>{s.media_complete_days} of {s.days_elapsed}{s.media_outside_range > 0 ? `. ${s.media_outside_range} photo or video taken more than 200 m from the centre` : ''}</td><td /></tr>
          <tr><td>Assessed</td><td>{s.assessed} of {s.enrolled}. Assessment sheets uploaded: {s.assessment_sheets}</td><td>{s.end_date < today ? <Link to={`/assessments/${batch.id}`}>Open assessment</Link> : <span className="muted">Opens after the batch is completed</span>}</td></tr>
          <tr><td>Certified</td><td>{s.certified} of {s.enrolled}. Result sheets uploaded: {s.certification_sheets}</td><td>{s.end_date < today ? <Link to={`/certificates/${batch.id}`}>Open certification</Link> : <span className="muted">Opens after the batch is completed</span>}</td></tr>
        </tbody>
      </table>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import CameraCapture from '../../components/CameraCapture'
import { formatDate } from '../../lib/format'
import { MEDIA_KINDS, OUTSIDE_NOTE, batchDays, openBatchFile, safeName, todayIST } from '../../lib/ops'
import { db } from '../../lib/supabase'

// One batch: daily attendance and live-camera photos/video. Only the batch trainer fills them, on the same day.
export default function AttendancePage() {
  const { id } = useParams()
  const { roles, profile } = useAuth()
  const [batch, setBatch] = useState(null)
  const [people, setPeople] = useState([])
  const [att, setAtt] = useState({}) // candidate_id -> 'P' | 'A' for the chosen day
  const [saved, setSaved] = useState({})
  const [media, setMedia] = useState([])
  const [opened, setOpened] = useState([])
  const [day, setDay] = useState(todayIST())
  const [cam, setCam] = useState(null)
  const [thumbs, setThumbs] = useState({})
  const [open, setOpen] = useState({ date: '', reason: '' })
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const isTrainer = Boolean(batch?.trainers?.user_id && batch.trainers.user_id === profile?.id)
  const isCM = roles.some((r) => ['TC_CM', 'ZONE_COMMANDER'].includes(r))

  useEffect(() => {
    if (!db) return undefined
    let dead = false
    Promise.all([
      db.from('batches').select('id, code, tc_id, start_date, end_date, batch_stage, trainer_id, start_time, end_time, trainers(user_id, full_name), training_centres(name), project_job_roles(trades(name))').eq('id', id).maybeSingle(),
      db.from('batch_candidates').select('candidate_id, candidates(code, full_name, gender)').eq('batch_id', id),
      db.from('batch_day_media').select('*').eq('batch_id', id),
      db.from('attendance_open_days').select('*').eq('batch_id', id),
      db.from('candidate_attendance').select('candidate_id, att_date, status').eq('batch_id', id),
    ]).then(([b, c, m, o, a]) => {
      if (dead) return
      setBatch(b.data); setMedia(m.data ?? []); setOpened(o.data ?? [])
      setPeople((c.data ?? []).sort((x, y) => x.candidates.full_name.localeCompare(y.candidates.full_name)))
      const mine = {}
      for (const r of a.data ?? []) if (r.att_date === day) mine[r.candidate_id] = r.status
      setAtt(mine); setSaved(mine)
      setError(b.error?.message ?? c.error?.message ?? null)
    })
    return () => { dead = true }
  }, [id, day, tick])

  const dayMedia = media.filter((m) => m.att_date === day)
  useEffect(() => {
    let dead = false
    ;(async () => {
      const out = {}
      for (const m of dayMedia.filter((x) => x.kind !== 'video')) {
        const { data } = await db.storage.from('batch-media').createSignedUrl(m.storage_path, 600)
        if (data) out[m.id] = data.signedUrl
      }
      if (!dead) setThumbs(out)
    })()
    return () => { dead = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, day])

  if (!db) return <p className="notice">Connect Supabase to use this page.</p>
  if (!batch) return <p className="muted">Loading...</p>
  const days = batchDays(batch.start_date, batch.end_date)
  const dayOpen = day === todayIST() || opened.some((o) => o.att_date === day)
  const canFill = isTrainer && dayOpen
  const present = Object.values(att).filter((x) => x === 'P').length

  async function saveAttendance() {
    setBusy(true); setError(null); setMsg(null)
    const rows = people.map((p) => ({ batch_id: id, candidate_id: p.candidate_id, att_date: day, status: att[p.candidate_id] ?? 'A' }))
    const { error: err } = await db.from('candidate_attendance').upsert(rows, { onConflict: 'batch_id,candidate_id,att_date' })
    setBusy(false)
    if (err) setError(err.message); else { setMsg(`Attendance saved successfully for ${formatDate(day)}: ${rows.filter((r) => r.status === 'P').length} present, ${rows.filter((r) => r.status === 'A').length} absent`); setTick((x) => x + 1) }
  }
  async function saveMedia(kind, shot) {
    setCam(null); setBusy(true); setError(null); setMsg(null)
    const old = dayMedia.find((m) => m.kind === kind)
    const path = `${batch.tc_id}/${id}/${day}/${kind}-${Date.now()}-${safeName(shot.fileName)}`
    const up = await db.storage.from('batch-media').upload(path, shot.blob, { contentType: shot.blob.type, upsert: false })
    if (up.error) { setBusy(false); setError(up.error.message); return }
    const row = { batch_id: id, att_date: day, kind, storage_path: path, file_name: shot.fileName, captured_at: shot.capturedAt, latitude: shot.latitude, longitude: shot.longitude, accuracy_m: Math.round(shot.accuracy ?? 0) }
    const res = old ? await db.from('batch_day_media').update(row).eq('id', old.id) : await db.from('batch_day_media').insert(row)
    if (res.error) { await db.storage.from('batch-media').remove([path]); setBusy(false); setError(res.error.message); return }
    if (old) await db.storage.from('batch-media').remove([old.storage_path])
    setBusy(false); setMsg(`${MEDIA_KINDS.find((k) => k.kind === kind).label} saved successfully`); setTick((x) => x + 1)
  }
  async function openDay(e) {
    e.preventDefault(); setError(null)
    const { error: err } = await db.from('attendance_open_days').insert({ batch_id: id, att_date: open.date, reason: open.reason })
    if (err) setError(err.message); else { setOpen({ date: '', reason: '' }); setMsg('The day is open. The trainer has been told'); setTick((x) => x + 1) }
  }

  return (
    <div>
      <p><Link to="/attendance">Attendance</Link> / {batch.code}</p>
      <h1>{batch.code} - attendance and daily photos</h1>
      <p className="muted">{batch.training_centres?.name}, {batch.project_job_roles?.trades?.name}. Trainer: {batch.trainers?.full_name ?? 'not assigned'}. {formatDate(batch.start_date)} to {formatDate(batch.end_date)}{batch.start_time ? `, ${batch.start_time.slice(0, 5)} to ${batch.end_time?.slice(0, 5)}` : ''}.</p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="ok-text"><strong>{msg}</strong></p>}
      <div className="card">
        <label className="inline">Day
          <select value={day} onChange={(e) => { setDay(e.target.value); setMsg(null) }}>
            {days.map((d) => <option key={d} value={d}>{formatDate(d)}{d === todayIST() ? ' (today)' : opened.some((o) => o.att_date === d) ? ' (opened by Centre Manager)' : ''}</option>)}
          </select>
        </label>
        {!dayOpen && <p className="muted">This day is closed for changes. Only today can be filled. {isTrainer ? 'Ask the Centre Manager to open it.' : ''}</p>}
        {!isTrainer && <p className="muted">Only the trainer of the batch marks attendance and uploads photos. You can see them here.</p>}
      </div>

      <div className="card">
        <h2>Attendance of {formatDate(day)}</h2>
        {people.length === 0 ? <p className="muted">No candidates in this batch.</p> : (
          <table>
            <thead><tr><th>#</th><th>Candidate</th><th>Gender</th><th>Present</th><th>Absent</th></tr></thead>
            <tbody>
              {people.map((p, i) => (
                <tr key={p.candidate_id}>
                  <td>{i + 1}</td><td>{p.candidates.full_name} <span className="muted">({p.candidates.code})</span></td><td>{p.candidates.gender}</td>
                  <td><input type="radio" style={{ width: 'auto' }} name={`a-${p.candidate_id}`} checked={att[p.candidate_id] === 'P'} disabled={!canFill} onChange={() => setAtt({ ...att, [p.candidate_id]: 'P' })} /></td>
                  <td><input type="radio" style={{ width: 'auto' }} name={`a-${p.candidate_id}`} checked={att[p.candidate_id] === 'A'} disabled={!canFill} onChange={() => setAtt({ ...att, [p.candidate_id]: 'A' })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted">Present {present} of {people.length}.{Object.keys(saved).length > 0 ? ' Attendance of this day is already saved.' : ''}</p>
        {canFill && (
          <div className="actions">
            <button type="button" className="secondary" onClick={() => setAtt(Object.fromEntries(people.map((p) => [p.candidate_id, 'P'])))}>Mark all present</button>
            <button type="button" disabled={busy || people.length === 0} onClick={saveAttendance}>{busy ? 'Saving...' : 'Save attendance'}</button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Photos and video of {formatDate(day)}</h2>
        <p className="muted">Take them with the camera, with the location switched on. Files cannot be chosen from the gallery. Each one is saved with the time and the place it was taken.</p>
        <div className="media-grid">
          {MEDIA_KINDS.map((k) => {
            const m = dayMedia.find((x) => x.kind === k.kind)
            return (
              <div key={k.kind} className="media-slot">
                <strong>{k.label}</strong>
                {m ? (
                  <div>
                    {!k.video && thumbs[m.id] && <img src={thumbs[m.id]} alt={k.label} />}
                    {k.video && <p><button type="button" className="link" onClick={() => openBatchFile(db, m.storage_path).catch((e) => setError(e.message))}>Play video</button></p>}
                    <p className="muted">{new Date(m.captured_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}<br />{m.latitude}, {m.longitude}
                      {m.distance_m != null && <><br />{Number(m.distance_m).toLocaleString('en-IN')} m from the centre {m.outside_range && <span className="badge amber">{OUTSIDE_NOTE}</span>}</>}
                      {m.distance_m == null && <><br />Centre location not entered, distance not checked</>}</p>
                  </div>
                ) : <p className="muted">Not taken yet</p>}
                {canFill && <button type="button" className={m ? 'secondary' : ''} disabled={busy} onClick={() => setCam(k)}>{m ? 'Retake' : k.video ? 'Record video' : 'Take photo'}</button>}
              </div>
            )
          })}
        </div>
      </div>

      {isCM && (
        <form className="card" onSubmit={openDay}>
          <h2>Open an earlier day</h2>
          <p className="muted">If the trainer could not fill a day, open it here with the reason. The trainer can then fill attendance and photos of that day.</p>
          <div className="grid2">
            <label>Day<select required value={open.date} onChange={(e) => setOpen({ ...open, date: e.target.value })}><option value="">Select</option>{days.filter((d) => d < todayIST() && !opened.some((o) => o.att_date === d)).map((d) => <option key={d} value={d}>{formatDate(d)}</option>)}</select></label>
            <label>Reason<input required value={open.reason} onChange={(e) => setOpen({ ...open, reason: e.target.value })} placeholder="e.g. network was down at the centre" /></label>
          </div>
          <button type="submit">Open the day</button>
          {opened.length > 0 && <p className="muted">Opened so far: {opened.map((o) => `${formatDate(o.att_date)} (${o.reason})`).join('; ')}</p>}
        </form>
      )}
      {cam && <CameraCapture title={cam.label} video={cam.video} onCancel={() => setCam(null)} onDone={(shot) => saveMedia(cam.kind, shot)} />}
    </div>
  )
}

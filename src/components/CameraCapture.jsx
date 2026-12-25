import { useEffect, useRef, useState } from 'react'
import { MAX_VIDEO_SECONDS } from '../lib/ops'

// Opens the device camera directly (no gallery). Returns the photo/video with the place and time it was taken.
// onDone({ blob, fileName, capturedAt, latitude, longitude, accuracy })
export default function CameraCapture({ video, title, onDone, onCancel }) {
  const vref = useRef(null)
  const stream = useRef(null)
  const rec = useRef(null)
  const chunks = useRef([])
  const timer = useRef(null)
  const [error, setError] = useState(null)
  const [ready, setReady] = useState(false)
  const [recording, setRecording] = useState(false)
  const [secs, setSecs] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let dead = false
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot open the camera. Use Chrome on the phone with the site opened over https'); return }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: Boolean(video) })
        if (dead) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        if (vref.current) { vref.current.srcObject = s; vref.current.muted = true; await vref.current.play().catch(() => {}) }
        setReady(true)
      } catch { setError('The camera could not be opened. Allow camera (and microphone for the video) for this site and try again') }
    })()
    return () => { dead = true; clearInterval(timer.current); stream.current?.getTracks().forEach((t) => t.stop()) }
  }, [video])

  const where = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('This browser cannot give the location')); return }
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('The location could not be read. Allow location for this site, then take the picture again')), { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 })
  })

  async function photo() {
    setBusy(true); setError(null)
    try {
      const pos = await where()
      const v = vref.current
      const c = document.createElement('canvas')
      c.width = v.videoWidth; c.height = v.videoHeight
      const g = c.getContext('2d')
      g.drawImage(v, 0, 0)
      const now = new Date()
      const line = `${now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}   ${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`
      g.font = `${Math.max(16, Math.round(c.width / 45))}px sans-serif`
      const h = Math.max(26, Math.round(c.width / 30))
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, c.height - h, c.width, h)
      g.fillStyle = '#fff'; g.fillText(line, 10, c.height - h / 3)
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
      onDone({ blob, fileName: `photo-${now.getTime()}.jpg`, capturedAt: now.toISOString(), latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy })
    } catch (e) { setError(e.message); setBusy(false) }
  }

  async function startVideo() {
    setError(null)
    try {
      await where() // make sure location works before filming
      chunks.current = []
      const mime = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => window.MediaRecorder?.isTypeSupported?.(m))
      rec.current = new MediaRecorder(stream.current, mime ? { mimeType: mime, videoBitsPerSecond: 1_500_000 } : undefined)
      rec.current.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data) }
      rec.current.onstop = async () => {
        setBusy(true)
        try {
          const pos = await where()
          const type = rec.current.mimeType || 'video/webm'
          const blob = new Blob(chunks.current, { type })
          const now = new Date()
          onDone({ blob, fileName: `video-${now.getTime()}.${type.includes('mp4') ? 'mp4' : 'webm'}`, capturedAt: now.toISOString(), latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy })
        } catch (e) { setError(e.message); setBusy(false) }
      }
      rec.current.start(1000)
      setRecording(true); setSecs(0)
      timer.current = setInterval(() => setSecs((x) => { if (x + 1 >= MAX_VIDEO_SECONDS) stopVideo(); return x + 1 }), 1000)
    } catch (e) { setError(e.message) }
  }
  function stopVideo() {
    clearInterval(timer.current)
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
    setRecording(false)
  }

  return (
    <div className="camera-overlay">
      <div className="camera-box">
        <h2>{title}</h2>
        {error && <p className="error">{error}</p>}
        <video ref={vref} playsInline muted style={{ width: '100%', background: '#000', borderRadius: 8, maxHeight: '60vh' }} />
        <div className="actions">
          {!video && <button type="button" disabled={!ready || busy} onClick={photo}>{busy ? 'Reading location...' : 'Take photo'}</button>}
          {video && !recording && <button type="button" disabled={!ready || busy} onClick={startVideo}>Start recording</button>}
          {video && recording && <button type="button" onClick={stopVideo}>Stop and save ({secs}s of {MAX_VIDEO_SECONDS}s)</button>}
          <button type="button" className="secondary" disabled={busy || recording} onClick={onCancel}>Cancel</button>
        </div>
        <p className="muted">The picture is taken live from the camera with the time and place. Files cannot be chosen from the gallery.</p>
      </div>
    </div>
  )
}

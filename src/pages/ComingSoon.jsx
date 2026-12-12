import { MODULES } from '../lib/roles'

export default function ComingSoon({ module }) {
  const m = MODULES.find((x) => x.key === module)
  return (
    <div>
      <h1>{m?.label}</h1>
      <p className="muted">This module is planned for Phase {m?.phase} of the roadmap and has no screens yet.</p>
    </div>
  )
}

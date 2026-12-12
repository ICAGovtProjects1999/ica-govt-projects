import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/context'

// Wraps a page so it only opens for roles that can see that module.
export default function RequireModule({ module, children }) {
  const { canView } = useAuth()
  if (!canView(module)) return <Navigate to="/" replace />
  return children
}

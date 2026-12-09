import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { PageLoader } from './ui'
import EmployeePortal from '../pages/EmployeePortal'

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <PageLoader />
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  if (user.role === 'employee') return <EmployeePortal /> // LAN: xodim faqat o'z sahifasini ko'radi
  return children
}

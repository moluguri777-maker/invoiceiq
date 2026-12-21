
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';

import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import Login from './pages/Login.jsx';
import AuditLogs from './pages/AuditLogs.jsx';
import Dashboard from './pages/Dashboard.jsx';
import InvoiceReview from './pages/InvoiceReview.jsx';
import InvoicesList from './pages/InvoicesList.jsx';
import UploadInvoice from './pages/UploadInvoice.jsx';

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080d16] flex items-center justify-center text-slate-400">
        Loading InvoiceIQ...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  return (
    <Routes>
      <Route
        path="/login"
        element={
          loading ? null : user ? <Navigate to="/" replace /> : <Login />
        }
      />

      <Route path="/" element={
        <ProtectedRoute><Dashboard /></ProtectedRoute>
      } />

      <Route path="/upload" element={
        <ProtectedRoute roles={['admin', 'clerk']}>
          <UploadInvoice />
        </ProtectedRoute>
      } />

      <Route path="/invoices" element={
        <ProtectedRoute>
          <InvoicesList mode="all" />
        </ProtectedRoute>
      } />

      <Route path="/pending" element={
        <ProtectedRoute>
          <InvoicesList mode="pending" />
        </ProtectedRoute>
      } />

      <Route path="/flagged" element={
        <ProtectedRoute>
          <InvoicesList mode="flagged" />
        </ProtectedRoute>
      } />

      <Route path="/invoices/:id" element={
        <ProtectedRoute>
          <InvoiceReview />
        </ProtectedRoute>
      } />

      <Route path="/audit-logs" element={
        <ProtectedRoute roles={['admin', 'approver']}>
          <AuditLogs />
        </ProtectedRoute>
      } />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

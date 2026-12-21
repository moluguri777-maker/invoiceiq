import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AuditLogs from './pages/AuditLogs.jsx';
import Dashboard from './pages/Dashboard.jsx';
import InvoiceReview from './pages/InvoiceReview.jsx';
import InvoicesList from './pages/InvoicesList.jsx';
import UploadInvoice from './pages/UploadInvoice.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/upload" element={<UploadInvoice />} />
        <Route path="/invoices" element={<InvoicesList mode="all" />} />
        <Route path="/pending" element={<InvoicesList mode="pending" />} />
        <Route path="/flagged" element={<InvoicesList mode="flagged" />} />
        <Route path="/invoices/:id" element={<InvoiceReview />} />
        <Route path="/audit-logs" element={<AuditLogs />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

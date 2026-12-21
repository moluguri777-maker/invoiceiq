
import {
  AlertTriangle,
  Clock,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/upload', label: 'Upload Invoice', icon: Upload, roles: ['admin', 'clerk'] },
  { to: '/invoices', label: 'All Invoices', icon: FileSpreadsheet },
  { to: '/pending', label: 'Pending Verification', icon: Clock },
  { to: '/flagged', label: 'Flagged Invoices', icon: AlertTriangle },
  { to: '/audit-logs', label: 'Audit Logs', icon: History, roles: ['admin', 'approver'] },
];

export default function Layout({ title, subtitle, actions, children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.includes(user?.role)
  );

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  function Navigation({ mobile = false }) {
    return (
      <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Main navigation">
        {visibleItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => mobile && setDrawerOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-sky-400/12 text-sky-300'
                  : 'text-slate-400 hover:bg-[#131d2f] hover:text-slate-100'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    );
  }

  return (
    <div className="min-h-screen bg-[#080d16] text-slate-100 flex">
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-[#1e2b42] bg-[#0c1320]">
        <div className="flex h-16 items-center gap-2.5 px-6 border-b border-[#1e2b42]">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-400/15 text-sky-300 border border-sky-400/30">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">
            InvoiceIQ
          </span>
        </div>

        <Navigation />

        <div className="border-t border-[#1e2b42] px-5 py-4 text-xs text-slate-500">
          <div className="font-medium text-slate-300">City Council Finance</div>
          <div className="mt-0.5">Accounts Payable Verification</div>
        </div>
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/70"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation"
          />
          <aside className="relative flex h-full w-64 flex-col border-r border-[#1e2b42] bg-[#0c1320]">
            <div className="flex h-16 items-center justify-between px-5 border-b border-[#1e2b42]">
              <span className="font-display text-lg font-bold">InvoiceIQ</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-[#162136]"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <Navigation mobile />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-[#1e2b42] bg-[#080d16]/90 px-4 sm:px-6 lg:px-8 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg p-2 text-slate-400 hover:bg-[#162136] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-semibold">
                {title}
              </h1>
              {subtitle && (
                <p className="hidden truncate text-xs text-slate-400 sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {actions}

            {!actions && user?.role !== 'approver' &&
              location.pathname !== '/upload' && (
                <NavLink
                  to="/upload"
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-400 px-3 sm:px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Upload Invoice</span>
                  <span className="sm:hidden">Upload</span>
                </NavLink>
              )}

            <div className="hidden md:block text-right">
              <p className="text-xs font-medium text-slate-200">
                {user?.username}
              </p>
              <p className="text-[10px] capitalize text-slate-500">
                {user?.role}
              </p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-[#293952] px-3 py-2 text-xs text-slate-300 hover:bg-[#162136] hover:text-white"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 animate-fade-in">
          <div className="mx-auto w-full max-w-[1440px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

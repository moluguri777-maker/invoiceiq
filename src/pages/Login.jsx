
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, UserRound, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export default function Login() {
  const { user, login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080d16] flex items-center justify-center text-slate-400">
        Checking your session...
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      await login(identifier.trim(), password);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.error ||
        'Unable to sign in. Check your username and password.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#080d16] flex items-center justify-center px-4 py-10 text-slate-100">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-400/15 text-sky-300 border border-sky-400/30">
            <ShieldCheck className="h-7 w-7" />
          </div>

          <h1 className="mt-5 font-display text-3xl font-bold tracking-tight">
            InvoiceIQ
          </h1>

          <p className="mt-2 text-sm text-slate-400">
            Secure invoice verification portal
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[#1e2b42] bg-[#0c1320] p-7 shadow-2xl"
        >
          <h2 className="text-xl font-semibold">Welcome back</h2>

          <p className="mt-1 mb-6 text-sm text-slate-400">
            Sign in using your assigned username.
          </p>

          {error && (
            <div className="mb-5 flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <label className="mb-2 block text-sm font-medium text-slate-300">
            Username
          </label>

          <div className="mb-5 flex items-center gap-3 rounded-lg border border-[#293952] bg-[#080d16] px-3">
            <UserRound className="h-4 w-4 text-slate-500" />

            <input
              type="text"
              name="username"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Enter your username"
              className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-slate-600"
            />
          </div>

          <label className="mb-2 block text-sm font-medium text-slate-300">
            Password
          </label>

          <div className="mb-6 flex items-center gap-3 rounded-lg border border-[#293952] bg-[#080d16] px-3">
            <Lock className="h-4 w-4 text-slate-500" />

            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-slate-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !identifier || !password}
            className="w-full rounded-lg bg-sky-400 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign in securely'}
          </button>

          <p className="mt-5 text-center text-xs text-slate-500">
            Access is restricted to authorized personnel.
          </p>
        </form>
      </div>
    </div>
  );
}

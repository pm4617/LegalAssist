import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, LogOut, ShieldCheck, X } from 'lucide-react';

interface AccountAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSignedIn: boolean;
  userEmail: string;
}

export const AccountAuthModal: React.FC<AccountAuthModalProps> = ({
  isOpen,
  onClose,
  isSignedIn,
  userEmail,
}) => {
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setMessage('');
    let active = true;
    fetch('/api/ai/draft/config', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`Config request failed (${res.status})`);
        return res.json();
      })
      .then((config) => {
        if (!active) return;
        setSupabaseUrl(String(config?.supabaseUrl || '').replace(/\/+$/, ''));
        setSupabaseAnonKey(String(config?.supabaseAnonKey || ''));
        setAuthConfigured(Boolean(config?.authConfigured));
      })
      .catch(() => {
        if (!active) return;
        setAuthConfigured(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAuthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!authConfigured || !supabaseUrl || !supabaseAnonKey) {
        throw new Error('Supabase Auth is not configured on the server. Set SUPABASE_URL and SUPABASE_ANON_KEY.');
      }
      const endpoint =
        authMode === 'signup'
          ? `${supabaseUrl}/auth/v1/signup`
          : `${supabaseUrl}/auth/v1/token?grant_type=password`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
        },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.msg || data.message || data.error_description || data.error || 'Authentication failed.',
        );
      }

      if (!data.access_token) {
        setMessage('Account created. Please check your email to confirm your account, then sign in.');
        setPassword('');
        setAuthMode('signin');
        return;
      }

      sessionStorage.setItem('legalassist_access_token', data.access_token);
      if (data.user?.id) {
        sessionStorage.setItem('legalassist_user_id', data.user.id);
      }
      const resolvedEmail = data.user?.email || email.trim();
      if (resolvedEmail) {
        sessionStorage.setItem('legalassist_user_email', resolvedEmail);
      }
      window.dispatchEvent(new Event('legalassist-auth-changed'));
      setPassword('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to authenticate.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = () => {
    sessionStorage.removeItem('legalassist_access_token');
    sessionStorage.removeItem('legalassist_user_id');
    sessionStorage.removeItem('legalassist_user_email');
    window.dispatchEvent(new Event('legalassist-auth-changed'));
    setMessage('Signed out.');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-auth-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0">
              {isSignedIn ? <Cloud className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2
                id="account-auth-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {isSignedIn ? 'Cloud Draft Sync' : 'Sign in for Cloud Sync'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Supabase DB · owner-scoped private drafts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 dark:hover:text-white dark:hover:bg-slate-700 transition cursor-pointer"
            aria-label="Close sign-in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isSignedIn ? (
            <>
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Supabase sync active</span>
                </div>
                {userEmail && <p className="truncate font-mono text-[11px]">{userEmail}</p>}
                <p className="text-emerald-700/90 dark:text-emerald-300/90 leading-relaxed">
                  Your document drafts are saved privately in Supabase DB and available across Incognito windows, browsers, and devices when you sign in.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer min-h-[42px]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <form onSubmit={handleAuthenticate} className="space-y-3.5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-3 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2 leading-relaxed">
                <CloudOff className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  Sign in to save &amp; sync drafts in <strong>Supabase DB</strong> across Incognito windows, browsers, and devices. Drafts created while signed out stay only in this browser.
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setError('');
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer min-h-[38px] ${
                    authMode === 'signin'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setError('');
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer min-h-[38px] ${
                    authMode === 'signup'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Create account
                </button>
              </div>

              <div className="space-y-2.5">
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[42px]"
                />
                <input
                  type="password"
                  autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min. 6 characters)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[42px]"
                />
              </div>

              {authConfigured === false && (
                <p className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                  Supabase Auth is not configured on this server. Set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> to enable cloud sync.
                </p>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                >
                  {error}
                </p>
              )}

              {message && (
                <p className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                  {message}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || !email.trim() || password.length < 6 || authConfigured !== true}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold shadow transition disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                {busy
                  ? 'Please wait...'
                  : authMode === 'signin'
                    ? 'Sign in securely'
                    : 'Create account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Lock, 
  Mail, 
  User as UserIcon, 
  LogIn, 
  UserPlus, 
  Building2, 
  ShieldCheck, 
  AlertTriangle,
  Clock,
  LogOut,
  RefreshCw
} from 'lucide-react';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { currentUser, userProfile, loading, isApproved, loginWithEmail, registerWithEmail, loginWithGoogle, logout } = useAuth();
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 1. Loading state while checking real Firebase Auth session
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
          <div className="w-12 h-12 rounded-2xl bg-sky-600/20 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <RefreshCw className="w-6 h-6 animate-spin text-sky-400" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white tracking-tight">Authenticating Session...</h3>
            <p className="text-xs text-slate-400 mt-1">Verifying team credentials with secure Supabase Cloud</p>
          </div>
        </div>
      </div>
    );
  }

  // 2. User is logged in but their account is NOT approved (e.g. status === 'pending' or 'disabled')
  if (currentUser && !isApproved) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden p-8 text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600 shadow-sm">
            <Clock className="w-8 h-8 animate-pulse" />
          </div>

          <div>
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 mb-2">
              Approval Pending
            </span>
            <h2 className="text-xl font-black text-slate-900">Account Awaiting Approval</h2>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Hello <strong className="text-slate-900">{currentUser.displayName || currentUser.email}</strong>, your account has been created and is currently awaiting administrator approval to protect showroom pricing, dealer costs, and client data.
            </p>
          </div>

          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-left text-xs text-slate-600 space-y-1.5">
            <div className="flex justify-between">
              <span className="font-semibold text-slate-500">Registered Email:</span>
              <span className="font-bold text-slate-800">{currentUser.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-slate-500">Account Status:</span>
              <span className="font-bold text-amber-600 capitalize">{userProfile?.status || 'Pending'}</span>
            </div>
          </div>

          <button
            onClick={() => logout()}
            className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-3 px-4 rounded-xl text-xs transition-all flex items-center justify-center space-x-2 cursor-pointer shadow-md"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out & Try Another Account</span>
          </button>
        </div>
      </div>
    );
  }

  // 3. User is successfully authenticated and approved -> Render application
  if (currentUser && isApproved) {
    return <>{children}</>;
  }

  // 4. User is NOT authenticated -> Render Real Firebase Authentication Screen ONLY
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      if (isRegister) {
        if (!displayName.trim()) {
          setError('Please enter your full name or sales executive title.');
          setIsSubmitting(false);
          return;
        }
        await registerWithEmail(email, password, displayName);
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err: any) {
      console.error('Auth error:', err);
      let msg = err.message || 'Authentication failed. Please check your credentials.';
      const rawLower = msg.toLowerCase();
      if (rawLower.includes('invalid login credentials')) {
        msg = 'Invalid email or password. If you do not have an account yet, click "Create Team Account" below.';
      } else if (rawLower.includes('already registered')) {
        msg = 'An account with this email already exists. Please sign in instead.';
      } else if (rawLower.includes('password should be at least')) {
        msg = 'Password should be at least 6 characters.';
      } else if (rawLower.includes('failed to fetch') || rawLower.includes('network')) {
        msg = 'Unable to connect to Supabase — please check your internet connection and try again.';
      }
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err: any) {
      console.error('Google Auth error:', err);
      let msg = err.message || 'Failed to authenticate with Google';
      if (err.code === 'auth/network-request-failed') {
        msg = 'Unable to connect — please check your connection and try again.';
      }
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Top Header Banner */}
        <div className="bg-slate-900 px-6 py-6 text-white relative">
          <div className="flex items-center space-x-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-700 p-1 flex items-center justify-center shrink-0">
              <img
                src="/logos/logo_2_row1_col5.png?v=2"
                alt="KP Studio Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-lg font-black tracking-tight text-white">KP Studio Quotations</h2>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-sky-500/20 text-sky-300 rounded border border-sky-400/30">
                  Team Cloud
                </span>
              </div>
              <p className="text-xs text-slate-300">Bathware, Tiles &amp; Surfaces Portal</p>
            </div>
          </div>

          <p className="text-xs text-slate-300 mt-2 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Strict Supabase Authentication required to access pricing & quotes.</span>
          </p>
        </div>

        {/* Auth Form Body */}
        <div className="p-6">
          <div className="flex items-center justify-between mb-5 border-b border-slate-100 pb-3">
            <h3 className="font-bold text-slate-800 text-sm">
              {isRegister ? 'Register Team Member' : 'Authorized Team Sign In'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setIsRegister(!isRegister);
                setError(null);
              }}
              className="text-xs font-semibold text-sky-600 hover:text-sky-700 transition-colors cursor-pointer"
            >
              {isRegister ? 'Have an account? Sign in' : 'Create Team Account'}
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium leading-relaxed flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {isRegister && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name / Sales Executive</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <UserIcon className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Rahul Sharma"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent font-medium"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Work Email Address</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sales@kpstudio.in"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent font-medium"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Password</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent font-medium"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold py-2.5 px-4 rounded-xl text-xs shadow-md shadow-sky-600/20 transition-all flex items-center justify-center space-x-2 cursor-pointer"
            >
              {isSubmitting ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : isRegister ? (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Register Team Account</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Sign In with Password</span>
                </>
              )}
            </button>
          </form>

          <div className="relative my-4 text-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <span className="relative px-3 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Or
            </span>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isSubmitting}
            className="w-full bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold py-2.5 px-4 rounded-xl text-xs transition-all flex items-center justify-center space-x-2 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>Sign In with Work Google Account</span>
          </button>

          {(() => {
            try {
              return typeof window !== 'undefined' && window.self !== window.top;
            } catch {
              return true;
            }
          })() && (
            <div className="mt-3 text-center">
              <a
                href="https://kpstudio.ai.studio/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 hover:text-sky-700 underline"
              >
                <span>Open kpstudio.ai.studio in new tab for direct Google Sign-In</span>
              </a>
            </div>
          )}

          <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
            <span>Secure Supabase Cloud Auth</span>
            <span className="text-emerald-600 font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Protected Portal
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

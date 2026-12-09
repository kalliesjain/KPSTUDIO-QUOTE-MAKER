import React, { createContext, useContext, useEffect, useState } from 'react';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { TeamUserProfile } from '../types';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
}

interface AuthContextType {
  currentUser: AppUser | null;
  userProfile: TeamUserProfile | null;
  loading: boolean;
  isApproved: boolean;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  registerWithEmail: (email: string, pass: string, displayName?: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  currentUser: null,
  userProfile: null,
  loading: true,
  isApproved: false,
  loginWithEmail: async () => {},
  registerWithEmail: async () => {},
  loginWithGoogle: async () => {},
  logout: async () => {}
});

const ROOT_ADMIN_EMAIL = 'kalliesjn007@gmail.com';

function toAppUser(user: SupabaseUser | null): AppUser | null {
  if (!user) return null;
  const meta = user.user_metadata || {};
  const email = user.email || '';
  const displayName =
    (typeof meta.displayName === 'string' && meta.displayName.trim()) ||
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0] ||
    'Team Member';

  return {
    uid: user.id,
    email,
    displayName
  };
}

export function mapRowToTeamUserProfile(row: any): TeamUserProfile {
  return {
    uid: row.uid,
    email: row.email || '',
    displayName: row.display_name || row.displayName || row.email?.split('@')[0] || 'Team Member',
    role: row.role || 'sales_executive',
    status: row.status || 'pending',
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    approvedAt: row.approved_at || row.approvedAt || undefined,
    approvedBy: row.approved_by || row.approvedBy || undefined
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [userProfile, setUserProfile] = useState<TeamUserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let mounted = true;
    let profileChannel: ReturnType<typeof supabase.channel> | null = null;

    const cleanupChannel = () => {
      if (profileChannel) {
        supabase.removeChannel(profileChannel).catch(() => {});
        profileChannel = null;
      }
    };

    const syncUserProfile = async (appUser: AppUser) => {
      const cleanEmail = appUser.email.toLowerCase().trim();
      const isAdminBootstrap = cleanEmail === ROOT_ADMIN_EMAIL;

      try {
        let row: any = null;

        const { data: byUid } = await supabase
          .from('team_users')
          .select('*')
          .eq('uid', appUser.uid)
          .maybeSingle();

        row = byUid;

        if (!row && cleanEmail) {
          const { data: byEmail } = await supabase
            .from('team_users')
            .select('*')
            .ilike('email', cleanEmail)
            .maybeSingle();
          row = byEmail;
        }

        if (!row) {
          const nowIso = new Date().toISOString();
          const newRecord = {
            uid: appUser.uid,
            email: cleanEmail || appUser.email,
            display_name: appUser.displayName || (isAdminBootstrap ? 'Administrator' : 'Team Member'),
            role: isAdminBootstrap ? 'admin' : 'sales_executive',
            status: isAdminBootstrap ? 'active' : 'pending',
            created_at: nowIso,
            approved_at: isAdminBootstrap ? nowIso : null,
            approved_by: isAdminBootstrap ? 'System Bootstrap' : null
          };

          const { data: inserted, error: insertErr } = await supabase
            .from('team_users')
            .upsert(newRecord, { onConflict: 'email' })
            .select()
            .maybeSingle();

          if (insertErr) {
            console.warn('Supabase user profile insert notice:', insertErr);
          }
          if (mounted) {
            setUserProfile(mapRowToTeamUserProfile(inserted || newRecord));
          }
        } else {
          const updates: Record<string, any> = {};
          if (row.uid !== appUser.uid) {
            updates.uid = appUser.uid;
          }
          if (isAdminBootstrap && (row.role !== 'admin' || row.status !== 'active')) {
            updates.role = 'admin';
            updates.status = 'active';
            updates.approved_at = row.approved_at || new Date().toISOString();
            updates.approved_by = row.approved_by || 'System Bootstrap';
          }

          let activeRow = row;
          if (Object.keys(updates).length > 0 && cleanEmail) {
            const { data: updatedRow, error: updErr } = await supabase
              .from('team_users')
              .update(updates)
              .ilike('email', cleanEmail)
              .select()
              .maybeSingle();
            if (!updErr && updatedRow) {
              activeRow = updatedRow;
            }
          }

          if (mounted) {
            setUserProfile(mapRowToTeamUserProfile(activeRow));
          }
        }

        // Subscribe to real-time approval/role updates for this user
        cleanupChannel();
        profileChannel = supabase
          .channel(`team_user_${appUser.uid}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'team_users'
            },
            (payload) => {
              const next: any = payload.new;
              if (!next) return;
              const matches =
                next.uid === appUser.uid ||
                (cleanEmail && (next.email || '').toLowerCase().trim() === cleanEmail);
              if (matches && mounted) {
                setUserProfile(mapRowToTeamUserProfile(next));
              }
            }
          )
          .subscribe();
      } catch (err) {
        console.warn('Supabase user profile sync warning:', err);
      }
    };

    const handleSessionUser = async (supaUser: SupabaseUser | null) => {
      const mapped = toAppUser(supaUser);
      if (!mounted) return;
      setCurrentUser(mapped);

      if (mapped) {
        await syncUserProfile(mapped);
      } else {
        cleanupChannel();
        setUserProfile(null);
      }

      if (mounted) setLoading(false);
    };

    const forwardPopupSessionToOpener = (session: { access_token?: string; refresh_token?: string } | null) => {
      if (typeof window === 'undefined' || !session?.access_token || !session?.refresh_token) return;
      if (!window.opener || window.opener === window) return;
      const isOAuthCallback =
        window.location.hash.includes('access_token=') ||
        new URLSearchParams(window.location.search).has('code');
      if (!isOAuthCallback) return;

      try {
        window.opener.postMessage(
          {
            type: 'KPSTUDIO_OAUTH_SESSION',
            access_token: session.access_token,
            refresh_token: session.refresh_token
          },
          window.location.origin
        );
        setTimeout(() => window.close(), 150);
      } catch {
        // Ignore if opener is cross-origin or closed
      }
    };

    const handleOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== 'KPSTUDIO_OAUTH_SESSION') return;
      const { access_token, refresh_token } = event.data;
      if (access_token && refresh_token) {
        await supabase.auth.setSession({ access_token, refresh_token });
      }
    };
    window.addEventListener('message', handleOAuthMessage);

    // Initial session check
    supabase.auth
      .getSession()
      .then(({ data }) => {
        forwardPopupSessionToOpener(data.session);
        return handleSessionUser(data.session?.user || null);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    // Live auth state listener
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      forwardPopupSessionToOpener(session);
      handleSessionUser(session?.user || null);
    });

    return () => {
      mounted = false;
      cleanupChannel();
      window.removeEventListener('message', handleOAuthMessage);
      authListener.subscription.unsubscribe();
    };
  }, []);

  const loginWithEmail = async (email: string, pass: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password: pass
    });
    if (error) throw error;
  };

  const registerWithEmail = async (email: string, pass: string, displayName?: string) => {
    const cleanName = displayName?.trim() || email.split('@')[0] || 'Team Member';
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password: pass,
      options: {
        data: {
          displayName: cleanName,
          full_name: cleanName
        }
      }
    });
    if (error) throw error;

    if (data.user && !data.session) {
      throw new Error(
        'Account created! Please check your email inbox and click the confirmation link, then sign in.'
      );
    }
  };

  const loginWithGoogle = async () => {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    let isEmbeddedFrame = false;
    if (typeof window !== 'undefined') {
      try {
        isEmbeddedFrame = window.self !== window.top;
      } catch {
        isEmbeddedFrame = true;
      }
    }

    if (isEmbeddedFrame) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true
        }
      });
      if (error) throw error;
      if (!data?.url) {
        throw new Error('Could not start Google Sign-In. Please open kpstudio.ai.studio in a new tab.');
      }

      const popup = window.open(
        data.url,
        'kpstudio_google_oauth',
        'width=520,height=680,menubar=no,toolbar=no,status=no'
      );
      if (!popup || popup.closed) {
        throw new Error(
          'Sign-in popup was blocked inside the embedded preview. Click "Open kpstudio.ai.studio in new tab" below.'
        );
      }
      return;
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo
      }
    });
    if (error) throw error;
  };

  const logout = async () => {
    setUserProfile(null);
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  const isApproved =
    !!currentUser &&
    (currentUser.email.toLowerCase().trim() === ROOT_ADMIN_EMAIL ||
      (userProfile !== null && userProfile.status === 'active'));

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        loading,
        isApproved,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

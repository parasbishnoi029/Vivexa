import { create } from 'zustand';
import { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { syncUserAndWorkspace } from '@/lib/syncUser';

interface AuthState {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  setSession: (session: Session | null) => void;
  setLocalSession: (user: User, session: Session) => void;
  initialize: () => void;
  signOut: () => Promise<void>;
  loginAsDemo: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  isLoading: true,
  setUser: (user) => {
    set({ user });
    if (user) syncUserAndWorkspace(user);
  },
  setSession: (session) => set({ session }),
  setLocalSession: (user, session) => {
    set({ user, session, isLoading: false });
  },
  initialize: () => {
    const devDemoAllowed = import.meta.env.DEV && import.meta.env.VITE_ALLOW_DEV_DEMO_AUTH === 'true';
    if (devDemoAllowed && localStorage.getItem('vivexa_demo_mode') === 'true') {
      const demoUser = {
        id: 'demo-user-id-12345',
        email: 'enterprise.demo@vivexa.ai',
        user_metadata: { first_name: 'Enterprise', last_name: 'Admin', company: 'Vivexa Enterprise', role: 'Admin' },
        app_metadata: { provider: 'local' },
        aud: 'authenticated',
        created_at: new Date().toISOString()
      } as any;
      const demoSession = {
        access_token: 'demo-token-12345',
        refresh_token: 'demo-refresh-12345',
        expires_in: 3600,
        token_type: 'bearer',
        user: demoUser
      } as any;
      set({ session: demoSession, user: demoUser, isLoading: false });
      return;
    } else if (localStorage.getItem('vivexa_demo_mode') === 'true') {
      localStorage.removeItem('vivexa_demo_mode');
    }

    if (!isSupabaseConfigured) {
      set({ isLoading: false });
      return;
    }

    // Fallback safety timeout so app never gets stuck loading if Supabase auth hangs or is unreachable
    const authTimeout = setTimeout(() => {
      if (useAuthStore.getState().isLoading) {
        set({ isLoading: false });
      }
    }, 1500);

    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        clearTimeout(authTimeout);
        // Do not overwrite an active in-memory local session
        if (get().session?.access_token?.startsWith('vx_sess_')) {
          set({ isLoading: false });
          return;
        }
        set({ session, user: session?.user || null, isLoading: false });
        if (session?.user) {
          syncUserAndWorkspace(session.user);
        }
      })
      .catch((err) => {
        clearTimeout(authTimeout);
        console.warn("Supabase auth session check note:", err);
        if (!get().session?.access_token?.startsWith('vx_sess_')) {
          set({ session: null, user: null, isLoading: false });
        } else {
          set({ isLoading: false });
        }
      });

    supabase.auth.onAuthStateChange((event, session) => {
      if (!session && get().session?.access_token?.startsWith('vx_sess_')) {
        return;
      }
      set({ session, user: session?.user || null, isLoading: false });
      if (event === 'PASSWORD_RECOVERY') {
        if (window.location.pathname !== '/reset-password') {
          window.location.href = '/reset-password';
        }
      }
      if (session?.user) {
        syncUserAndWorkspace(session.user);
      }
    });
  },
  signOut: async () => {
    const activeToken = get().session?.access_token;
    localStorage.removeItem('vivexa_demo_mode');

    if (activeToken?.startsWith('vx_sess_')) {
      try {
        await fetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
        });
      } catch {
        // ignore network errors on logout
      }
    } else if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore if external Supabase host is unreachable
      }
    }
    set({ user: null, session: null });
  },
  loginAsDemo: () => {
    if (!import.meta.env.DEV || import.meta.env.VITE_ALLOW_DEV_DEMO_AUTH !== 'true') {
      throw new Error('Demo login is disabled. Please sign in with a verified workspace account.');
    }
    const demoUser = {
      id: 'demo-user-id-12345',
      email: 'enterprise.demo@vivexa.ai',
      user_metadata: { first_name: 'Enterprise', last_name: 'Admin', company: 'Vivexa Enterprise', role: 'Admin' },
      app_metadata: { provider: 'local' },
      aud: 'authenticated',
      created_at: new Date().toISOString()
    } as any;
    const demoSession = {
      access_token: 'demo-token-12345',
      refresh_token: 'demo-refresh-12345',
      expires_in: 3600,
      token_type: 'bearer',
      user: demoUser
    } as any;
    localStorage.setItem('vivexa_demo_mode', 'true');
    set({ user: demoUser, session: demoSession, isLoading: false });
  },
}));


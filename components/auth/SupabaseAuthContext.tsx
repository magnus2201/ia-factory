import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';

export interface SupabaseAuthError extends Error {
  code?: string;
}

export function mapSupabaseAuthError(err: { message?: string; code?: string; status?: number } | null | undefined): SupabaseAuthError {
  const code = err?.code || '';
  const msg = err?.message || '';
  let friendly = 'No se pudo completar la operación. Intentá nuevamente.';
  let normalizedCode = code;

  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) {
    friendly = 'Correo o contraseña incorrectos. Verificá tus credenciales.';
    normalizedCode = 'invalid_credentials';
  } else if (code === 'user_already_exists' || /already registered|already exists/i.test(msg)) {
    friendly = 'Este correo electrónico ya tiene una cuenta registrada.';
    normalizedCode = 'email_already_in_use';
  } else if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) {
    friendly = 'Tu cuenta aún no está verificada. Revisá tu casilla de correo.';
    normalizedCode = 'email_not_confirmed';
  } else if (code === 'weak_password' || /password should be at least/i.test(msg)) {
    friendly = 'La contraseña es muy corta o débil. Usá al menos 6 caracteres.';
    normalizedCode = 'weak_password';
  } else if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || err?.status === 429) {
    friendly = 'Demasiados intentos en poco tiempo. Esperá un minuto y probá de nuevo.';
    normalizedCode = 'rate_limit';
  } else if (/provider is not enabled/i.test(msg)) {
    friendly = 'El inicio de sesión con Google no está habilitado en Supabase Auth.';
    normalizedCode = 'provider_not_enabled';
  } else if (/redirect_to|redirect url/i.test(msg)) {
    friendly = 'La URL de redirección no está autorizada en Supabase (Authentication > URL Configuration).';
    normalizedCode = 'unauthorized_redirect';
  }

  const out: SupabaseAuthError = new Error(friendly);
  out.code = normalizedCode;
  return out;
}

export interface SupabaseAuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  loginWithGoogle: (redirectPath?: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName?: string) => Promise<{ needsEmailConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextType | undefined>(undefined);

export const SupabaseAuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    // En @supabase/supabase-js v2, onAuthStateChange emite INITIAL_SESSION automáticamente al suscribirse
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted) return;
      setSession(nextSession ?? null);
      setUser((prev) => {
        const nextUser = nextSession?.user ?? null;
        if (prev?.id && nextUser?.id && prev.id === nextUser.id) return prev;
        return nextUser;
      });
      setLoading(false);
      if (nextSession?.user) {
        setIsAuthModalOpen(false);
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const ensureConfigured = () => {
    if (!isSupabaseConfigured) {
      const err: SupabaseAuthError = new Error(
        'Supabase no está configurado. Definí VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.'
      );
      err.code = 'not_configured';
      throw err;
    }
  };

  const loginWithGoogle = async (redirectPath = '') => {
    ensureConfigured();
    const redirectTo = `${window.location.origin}${redirectPath}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' }
      }
    });
    if (error) throw mapSupabaseAuthError(error);
  };

  const loginWithEmail = async (email: string, password: string) => {
    ensureConfigured();
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password
    });
    if (error) throw mapSupabaseAuthError(error);
    setIsAuthModalOpen(false);
  };

  const registerWithEmail = async (email: string, password: string, displayName?: string) => {
    ensureConfigured();
    const cleanEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          display_name: displayName?.trim() || cleanEmail.split('@')[0],
          full_name: displayName?.trim() || cleanEmail.split('@')[0]
        },
        emailRedirectTo: window.location.origin
      }
    });

    if (error) throw mapSupabaseAuthError(error);

    // En Supabase, cuando el correo ya existe y la confirmación está activa,
    // signUp devuelve un usuario con identities: [] en lugar de error explícito.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      const dupErr: SupabaseAuthError = new Error('Este correo electrónico ya tiene una cuenta registrada.');
      dupErr.code = 'email_already_in_use';
      throw dupErr;
    }

    const needsEmailConfirmation = Boolean(data.user && !data.session);
    if (!needsEmailConfirmation) {
      setIsAuthModalOpen(false);
    }
    return { needsEmailConfirmation };
  };

  const resetPassword = async (email: string) => {
    ensureConfigured();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: window.location.origin
    });
    if (error) throw mapSupabaseAuthError(error);
  };

  const logout = async () => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut({ scope: 'local' });
  };

  return (
    <SupabaseAuthContext.Provider
      value={{
        user,
        session,
        loading,
        isConfigured: isSupabaseConfigured,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        resetPassword,
        logout,
        isAuthModalOpen,
        openAuthModal: () => setIsAuthModalOpen(true),
        closeAuthModal: () => setIsAuthModalOpen(false)
      }}
    >
      {children}
    </SupabaseAuthContext.Provider>
  );
};

export function useSupabaseAuth() {
  const ctx = useContext(SupabaseAuthContext);
  if (!ctx) throw new Error('useSupabaseAuth debe utilizarse dentro de SupabaseAuthProvider');
  return ctx;
}

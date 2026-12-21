import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Modal } from '../ui/Modal';
import { Mail, Lock, User as UserIcon, LogIn, UserPlus, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGoogleSignIn?: () => Promise<void>;
  onEmailSignIn: (email: string, pass: string) => Promise<void>;
  onEmailSignUp: (email: string, pass: string, name: string) => Promise<{ needsEmailConfirmation?: boolean } | void>;
  appName?: string;
  showGoogleButton?: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  appName = 'tu cuenta',
  showGoogleButton = true
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<{ message: string; action?: 'switch_to_login' } | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleGoogleAuth = async () => {
    if (!onGoogleSignIn) return;
    setError(null);
    setInfoMessage(null);
    setIsSubmitting(true);
    try {
      await onGoogleSignIn();
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') return;
      setError({
        message: err?.message || 'Error al conectar con Google. Verificá la configuración OAuth.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        await onEmailSignIn(email, password);
        onClose();
      } else {
        if (!displayName.trim()) {
          setError({ message: 'Ingresá tu nombre completo para continuar.' });
          setIsSubmitting(false);
          return;
        }
        const res = await onEmailSignUp(email, password, displayName.trim());
        if (res && res.needsEmailConfirmation) {
          setInfoMessage('¡Cuenta creada! Revisá tu correo electrónico para confirmar tu cuenta antes de ingresar.');
          setMode('login');
        } else {
          onClose();
        }
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'email_already_in_use' || code === 'auth/email-already-in-use' || code === 'user_already_exists') {
        setError({
          message: 'Este correo electrónico ya tiene una cuenta registrada.',
          action: 'switch_to_login'
        });
      } else {
        setError({
          message: err?.message || 'Ocurrió un error. Verificá los datos ingresados.'
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'login' ? `Iniciar Sesión en ${appName}` : `Crear Cuenta en ${appName}`}
    >
      <motion.div layout className="space-y-4">
        {/* Selector de modo */}
        <div
          className="flex p-1 rounded-xl border"
          style={{
            backgroundColor: 'var(--secondary-light, #f1f5f9)',
            borderColor: 'var(--border-light, #e2e8f0)'
          }}
        >
          <button
            type="button"
            onClick={() => { setMode('login'); setError(null); setInfoMessage(null); }}
            className="flex-1 py-1.5 text-xs font-bold rounded-lg transition-all duration-150 active:scale-[0.98]"
            style={{
              backgroundColor: mode === 'login' ? 'var(--surface-card, #ffffff)' : 'transparent',
              color: mode === 'login' ? 'var(--text-main, #0f172a)' : 'var(--text-muted, #64748b)'
            }}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(null); setInfoMessage(null); }}
            className="flex-1 py-1.5 text-xs font-bold rounded-lg transition-all duration-150 active:scale-[0.98]"
            style={{
              backgroundColor: mode === 'register' ? 'var(--surface-card, #ffffff)' : 'transparent',
              color: mode === 'register' ? 'var(--text-main, #0f172a)' : 'var(--text-muted, #64748b)'
            }}
          >
            Registrarse
          </button>
        </div>

        {/* Botón Google OAuth */}
        {showGoogleButton && onGoogleSignIn && (
          <>
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={isSubmitting}
              onClick={handleGoogleAuth}
              className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl text-xs font-bold border shadow-2xs transition-all duration-150 active:scale-[0.98] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-card, #ffffff)',
                borderColor: 'var(--border-base, #e2e8f0)',
                color: 'var(--text-main, #0f172a)'
              }}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
              </svg>
              Continuar con Google
            </motion.button>

            <div className="relative flex items-center justify-center my-2">
              <div className="w-full border-t" style={{ borderColor: 'var(--border-light, #e2e8f0)' }} />
              <span
                className="absolute px-2 text-[10px] font-bold uppercase tracking-wider"
                style={{
                  backgroundColor: 'var(--surface-card, #ffffff)',
                  color: 'var(--text-muted, #64748b)'
                }}
              >
                o con email
              </span>
            </div>
          </>
        )}

        {/* Mensajes de estado */}
        <AnimatePresence mode="wait">
          {infoMessage && (
            <motion.div
              key="info"
              layout
              initial={{ opacity: 0, height: 0, y: -4 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div
                className="p-3 rounded-xl border flex items-center gap-2 text-xs"
                style={{
                  backgroundColor: 'rgba(16, 185, 129, 0.08)',
                  borderColor: 'var(--status-success, #10b981)',
                  color: 'var(--status-success, #10b981)'
                }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="font-medium">{infoMessage}</span>
              </div>
            </motion.div>
          )}

          {error && (
            <motion.div
              key="error"
              layout
              initial={{ opacity: 0, height: 0, y: -4 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div
                className="p-3 rounded-xl border flex flex-col gap-1.5 text-xs"
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  borderColor: 'var(--status-error, #ef4444)',
                  color: 'var(--status-error, #ef4444)'
                }}
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="font-medium">{error.message}</span>
                </div>
                <AnimatePresence>
                  {error.action === 'switch_to_login' && (
                    <motion.button
                      initial={{ opacity: 0, y: 2 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -2 }}
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onClick={() => { setMode('login'); setError(null); }}
                      className="self-start inline-flex items-center gap-1 font-bold underline transition-all duration-150 active:scale-[0.98] hover:opacity-80 mt-1"
                    >
                      ¿Deseas iniciar sesión con este correo ahora?
                      <ArrowRight className="w-3.5 h-3.5" />
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Formulario */}
        <motion.form layout onSubmit={handleEmailSubmit} className="space-y-3">
          <AnimatePresence>
            {mode === 'register' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-main, #0f172a)' }}>
                  Nombre Completo
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-muted, #64748b)' }} />
                  <input
                    type="text"
                    required
                    placeholder="Tu nombre completo"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs border rounded-xl transition-colors duration-150 focus:outline-none focus:ring-2"
                    style={{
                      backgroundColor: 'var(--surface-card, #ffffff)',
                      borderColor: 'var(--border-base, #e2e8f0)',
                      color: 'var(--text-main, #0f172a)'
                    }}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-main, #0f172a)' }}>
              Correo Electrónico
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-muted, #64748b)' }} />
              <input
                type="email"
                required
                placeholder="tu@correo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border rounded-xl transition-colors duration-150 focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--surface-card, #ffffff)',
                  borderColor: 'var(--border-base, #e2e8f0)',
                  color: 'var(--text-main, #0f172a)'
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-main, #0f172a)' }}>
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-muted, #64748b)' }} />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Mínimo 6 caracteres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border rounded-xl transition-colors duration-150 focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--surface-card, #ffffff)',
                  borderColor: 'var(--border-base, #e2e8f0)',
                  color: 'var(--text-main, #0f172a)'
                }}
              />
            </div>
          </div>

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-xl shadow-xs transition-all duration-150 active:scale-[0.98] disabled:opacity-50 mt-2"
            style={{
              backgroundColor: 'var(--primary-base, #2563eb)',
              color: 'var(--primary-contrast, #ffffff)'
            }}
          >
            <AnimatePresence mode="wait">
              <motion.span
                key={mode}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                className="inline-flex items-center gap-2"
              >
                {mode === 'login' ? (
                  <>
                    <LogIn className="w-4 h-4" />
                    Ingresar a mi Cuenta
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    Crear Mi Cuenta
                  </>
                )}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        </motion.form>
      </motion.div>
    </Modal>
  );
};

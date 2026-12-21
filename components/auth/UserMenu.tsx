import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  LogOut,
  ChevronDown,
  UserCircle,
  AlertTriangle,
  CheckCircle,
  Send,
  Loader2,
  Shield
} from 'lucide-react';

export interface UserMenuAccount {
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  emailVerified?: boolean;
  isAdmin?: boolean;
}

export interface UserMenuProps {
  user: UserMenuAccount | null;
  onOpenAuth: () => void;
  onLogout: () => void | Promise<void>;
  onResendVerification?: () => Promise<boolean>;
  onOpenAdmin?: () => void;
  adminLabel?: string;
}

/**
 * Menú desplegable de perfil con avatar, estado de verificación y panel admin.
 * Origen: Magni crack (abstraído con Design Tokens por Rol y AnimatePresence).
 */
export const UserMenu: React.FC<UserMenuProps> = ({
  user,
  onOpenAuth,
  onLogout,
  onResendVerification,
  onOpenAdmin,
  adminLabel = 'Panel Backoffice'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown]);

  const handleResend = async () => {
    if (!onResendVerification || cooldown > 0 || isSending) return;
    setIsSending(true);
    setResendNotice(null);
    try {
      const ok = await onResendVerification();
      setResendNotice(ok ? '¡Correo de verificación reenviado!' : 'No se pudo reenviar el correo.');
      if (ok) setCooldown(60);
    } catch {
      setResendNotice('No se pudo reenviar el correo.');
    } finally {
      setIsSending(false);
      setTimeout(() => setResendNotice(null), 5000);
    }
  };

  if (!user) {
    return (
      <motion.button
        whileTap={{ scale: 0.97 }}
        type="button"
        onClick={onOpenAuth}
        className="flex items-center gap-2 border text-xs font-bold px-3.5 py-2 rounded-xl shadow-xs transition-all duration-150 active:scale-[0.98]"
        style={{
          backgroundColor: 'var(--primary-base, #2563eb)',
          color: 'var(--primary-contrast, #ffffff)',
          borderColor: 'var(--primary-dark, #1e40af)'
        }}
      >
        <UserCircle className="w-4 h-4" />
        <span>Ingresar</span>
      </motion.button>
    );
  }

  const displayName = user.displayName || user.email?.split('@')[0] || 'Usuario';
  const initials = displayName
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const avatarUrl = !imgError ? user.photoURL || null : null;
  const isVerified = user.emailVerified ?? true;

  return (
    <div className="relative" ref={dropdownRef}>
      <motion.button
        whileTap={{ scale: 0.98 }}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-2 border px-2.5 py-1.5 rounded-xl shadow-xs transition-all duration-150 active:scale-[0.98]"
        style={{
          backgroundColor: 'var(--surface-card, #ffffff)',
          borderColor: 'var(--border-base, #e2e8f0)',
          color: 'var(--text-main, #0f172a)'
        }}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={displayName}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-6 h-6 rounded-full object-cover"
          />
        ) : (
          <div
            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black"
            style={{
              backgroundColor: 'var(--primary-base, #2563eb)',
              color: 'var(--primary-contrast, #ffffff)'
            }}
          >
            {initials || <User className="w-3 h-3" />}
          </div>
        )}
        <span className="text-xs font-semibold max-w-[120px] truncate">{displayName}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted, #64748b)' }}
        />
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full mt-2 w-72 rounded-2xl border shadow-xl overflow-hidden z-50"
            style={{
              backgroundColor: 'var(--surface-card, #ffffff)',
              borderColor: 'var(--border-base, #e2e8f0)',
              color: 'var(--text-main, #0f172a)'
            }}
          >
            <div className="p-3.5 border-b" style={{ borderColor: 'var(--border-light, #f1f5f9)' }}>
              <div className="flex items-center gap-3">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="w-9 h-9 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-black shrink-0"
                    style={{
                      backgroundColor: 'var(--primary-base, #2563eb)',
                      color: 'var(--primary-contrast, #ffffff)'
                    }}
                  >
                    {initials || <User className="w-4 h-4" />}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{displayName}</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted, #64748b)' }}>
                    {user.email}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                {!isVerified ? (
                  <>
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg"
                      style={{
                        backgroundColor: 'rgba(245, 158, 11, 0.14)',
                        color: 'var(--status-warning, #f59e0b)'
                      }}
                    >
                      <AlertTriangle className="w-3 h-3" /> Sin verificar
                    </span>
                    {onResendVerification && (
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={cooldown > 0 || isSending}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-lg transition-opacity duration-150 hover:opacity-80 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--primary-light, #dbeafe)',
                          color: 'var(--primary-dark, #1e40af)'
                        }}
                      >
                        {isSending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                        <span>{cooldown > 0 ? `${cooldown}s` : 'Reenviar'}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg"
                    style={{
                      backgroundColor: 'rgba(16, 185, 129, 0.12)',
                      color: 'var(--status-success, #10b981)'
                    }}
                  >
                    <CheckCircle className="w-3 h-3" /> Cuenta verificada
                  </span>
                )}
              </div>

              <AnimatePresence>
                {resendNotice && (
                  <motion.div
                    initial={{ opacity: 0, y: -3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -3 }}
                    className="mt-2 text-[11px] text-center rounded-lg px-2 py-1"
                    style={{
                      backgroundColor: 'var(--primary-light, #dbeafe)',
                      color: 'var(--primary-dark, #1e40af)'
                    }}
                  >
                    {resendNotice}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="p-2 space-y-1">
              {user.isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAdmin();
                    setIsOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl transition-colors duration-150 hover:opacity-85 active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--primary-light, #dbeafe)',
                    color: 'var(--primary-dark, #1e40af)'
                  }}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{adminLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  setIsOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl transition-colors duration-150 hover:opacity-85 active:scale-[0.98]"
                style={{ color: 'var(--status-error, #ef4444)' }}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

import React from 'react';
import { MotionPresenceList } from './MotionPresenceList';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  variant?: 'info' | 'success' | 'warning' | 'error';
}

export interface MotionToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const ACCENT_BY_VARIANT: Record<NonNullable<ToastItem['variant']>, string> = {
  info: 'var(--primary-base, #2563eb)',
  success: 'var(--status-success, #16a34a)',
  warning: 'var(--status-warning, #d97706)',
  error: 'var(--status-error, #ef4444)'
};

/**
 * Stack de notificaciones con desplazamiento continuo de hermanos y 0 superposicion al salir.
 */
export const MotionToastStack: React.FC<MotionToastStackProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      data-motion-primitive="MotionToastStack"
      aria-live="polite"
      style={{
        position: 'fixed',
        right: '20px',
        bottom: '20px',
        zIndex: 60,
        width: 'min(340px, calc(100vw - 40px))',
        pointerEvents: 'none'
      }}
    >
      <MotionPresenceList
        items={toasts}
        direction="vertical"
        gapPx={10}
        renderItem={(toast) => (
          <div
            style={{
              pointerEvents: 'auto',
              backgroundColor: 'var(--surface-card, #ffffff)',
              color: 'var(--text-main, #0f172a)',
              border: '1px solid var(--border-base, #e2e8f0)',
              borderLeft: `4px solid ${ACCENT_BY_VARIANT[toast.variant || 'info']}`,
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '10px'
            }}
          >
            <div>
              <p style={{ margin: 0, fontWeight: 650, fontSize: '0.88rem' }}>{toast.title}</p>
              {toast.message ? (
                <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--text-muted, #64748b)' }}>
                  {toast.message}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Cerrar notificacion"
              onClick={() => onDismiss(toast.id)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted, #64748b)',
                cursor: 'pointer',
                fontSize: '1rem',
                lineHeight: 1
              }}
            >
              ×
            </button>
          </div>
        )}
      />
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';

export type PersistentButtonVariant = 'primary' | 'secondary' | 'surface' | 'destructive';

export interface MotionPersistentButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  persistId: string;
  label: string;
  /** Texto mas largo esperado (o lista de posibles estados) para reservar ancho fijo durante el Typewriter sin desplazar hermanos. */
  reserveWidthLabel?: string;
  icon?: React.ReactNode;
  variant?: PersistentButtonVariant;
  typewriterMs?: number;
  children?: React.ReactNode;
}

const VARIANT_STYLES: Record<PersistentButtonVariant, React.CSSProperties> = {
  primary: {
    backgroundColor: 'var(--primary-base, #2563eb)',
    color: 'var(--primary-contrast, #ffffff)',
    border: '1px solid var(--primary-dark, #1e40af)'
  },
  secondary: {
    backgroundColor: 'var(--secondary-light, #f3f4f6)',
    color: 'var(--secondary-dark, #374151)',
    border: '1px solid var(--border-base, #e2e8f0)'
  },
  surface: {
    backgroundColor: 'var(--surface-card, #ffffff)',
    color: 'var(--text-main, #0f172a)',
    border: '1px solid var(--border-base, #e2e8f0)'
  },
  destructive: {
    backgroundColor: 'var(--status-error, #ef4444)',
    color: '#ffffff',
    border: '1px solid transparent'
  }
};

/**
 * Hook generico de animacion Typewriter para botones o textos persistentes cuyo
 * contenido muta sin desmontar el elemento fisico.
 */
export function useTypewriterLabel(targetLabel: string, durationMs = 220): string {
  const [displayed, setDisplayed] = useState(targetLabel);
  const prevRef = useRef(targetLabel);

  useEffect(() => {
    const prev = prevRef.current;
    if (prev === targetLabel) return;
    prevRef.current = targetLabel;

    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplayed(targetLabel);
      return;
    }

    const totalSteps = Math.max(4, Math.min(18, targetLabel.length));
    const stepMs = Math.max(12, Math.floor(durationMs / totalSteps));
    let step = 0;

    const timer = window.setInterval(() => {
      step++;
      const chars = Math.ceil((step / totalSteps) * targetLabel.length);
      setDisplayed(targetLabel.slice(0, chars));
      if (step >= totalSteps) {
        window.clearInterval(timer);
        setDisplayed(targetLabel);
      }
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [targetLabel, durationMs]);

  return displayed;
}

/**
 * Boton persistente generico:
 * - Usa `layoutId={persistId}` + `layout` para desplazarse y cambiar de tamano sin teletransportarse.
 * - Reserva el ancho de `reserveWidthLabel` (o `label`) con CSS Grid (`grid-area: 1/1`) para que
 *   el efecto Typewriter nunca genere desplazamientos laterales ni jitter en botones hermanos.
 * - Hereda colores por rol (`--primary-*`, `--secondary-*`, `--surface-card`).
 */
export const MotionPersistentButton: React.FC<MotionPersistentButtonProps> = ({
  persistId,
  label,
  reserveWidthLabel,
  icon,
  variant = 'primary',
  typewriterMs = 220,
  children,
  className = '',
  style,
  disabled,
  ...rest
}) => {
  const typedLabel = useTypewriterLabel(label, typewriterMs);
  const sizerText =
    reserveWidthLabel && reserveWidthLabel.length >= label.length ? reserveWidthLabel : label;

  return (
    <motion.button
      layout
      layoutId={persistId}
      data-persist-id={persistId}
      data-motion-primitive="MotionPersistentButton"
      whileHover={disabled ? undefined : { scale: 1.015 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{
        layout: { type: 'spring', stiffness: 420, damping: 32 },
        backgroundColor: { duration: 0.2 },
        borderColor: { duration: 0.2 }
      }}
      disabled={disabled}
      style={{
        ...VARIANT_STYLES[variant],
        borderRadius: '12px',
        padding: '0.55rem 1rem',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        ...style
      }}
      className={`transition-colors duration-150 ${className}`}
      {...rest}
    >
      {icon}
      <span style={{ display: 'inline-grid', alignItems: 'center', justifyItems: 'center' }}>
        <span aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden', whiteSpace: 'nowrap' }}>
          {sizerText}
        </span>
        <span style={{ gridArea: '1 / 1', whiteSpace: 'nowrap' }}>{typedLabel}</span>
      </span>
      {children}
    </motion.button>
  );
};

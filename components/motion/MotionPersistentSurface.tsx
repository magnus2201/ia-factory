import React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';

export interface MotionPersistentSurfaceProps extends HTMLMotionProps<'div'> {
  persistId?: string;
  tone?: 'card' | 'primary-tint' | 'secondary-tint';
  /** Solo true cuando la superficie tiene borde/fondo marcado y debe recortar animaciones que salgan de su caja. */
  clipOverflow?: boolean;
  children: React.ReactNode;
}

const TONE_STYLES: Record<NonNullable<MotionPersistentSurfaceProps['tone']>, React.CSSProperties> = {
  card: {
    backgroundColor: 'var(--surface-card, #ffffff)',
    border: '1px solid var(--border-base, #e2e8f0)',
    color: 'var(--text-main, #0f172a)'
  },
  'primary-tint': {
    backgroundColor: 'var(--primary-light, #dbeafe)',
    border: '1px solid var(--primary-base, #2563eb)',
    color: 'var(--text-main, #0f172a)'
  },
  'secondary-tint': {
    backgroundColor: 'var(--secondary-light, #f3f4f6)',
    border: '1px solid var(--secondary-base, #6b7280)',
    color: 'var(--text-main, #0f172a)'
  }
};

/**
 * Superficie/Contenedor Persistente generico:
 * Interpola continuamente altura, ancho y posicion (`layout` / `layoutId`) cuando sus hijos
 * entran o salen, manteniendo estilos coherentes por tokens de rol (`--primary-*`, `--secondary-*`).
 */
export const MotionPersistentSurface: React.FC<MotionPersistentSurfaceProps> = ({
  persistId,
  tone = 'card',
  clipOverflow = true,
  children,
  style,
  className = '',
  ...rest
}) => {
  return (
    <motion.div
      layout
      layoutId={persistId}
      data-persist-id={persistId}
      data-motion-primitive="MotionPersistentSurface"
      transition={{
        layout: { type: 'spring', stiffness: 380, damping: 30 },
        backgroundColor: { duration: 0.22 },
        borderColor: { duration: 0.22 },
        borderRadius: { duration: 0.22 }
      }}
      style={{
        ...TONE_STYLES[tone],
        borderRadius: '14px',
        overflow: clipOverflow ? 'hidden' : 'visible',
        ...style
      }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
};

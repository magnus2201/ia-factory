import React from 'react';
import { motion, AnimatePresence, HTMLMotionProps } from 'framer-motion';

export interface CardProps extends HTMLMotionProps<'div'> {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  action,
  children,
  className = '',
  ...props
}) => {
  return (
    <motion.div
      layout
      className={`rounded-2xl border p-4.5 shadow-xs transition-shadow duration-200 hover:shadow-sm ${className}`}
      style={{
        backgroundColor: 'var(--surface-card, #ffffff)',
        borderColor: 'var(--border-base, #e2e8f0)',
        color: 'var(--text-main, #0f172a)'
      }}
      {...props}
    >
      <AnimatePresence>
        {(title || action) && (
          <motion.div
            key="card-header"
            layout
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="mb-3.5 flex items-center justify-between"
          >
            <div>
              {title && <h4 className="text-xs font-bold">{title}</h4>}
              {subtitle && (
                <p className="text-[11px]" style={{ color: 'var(--text-muted, #64748b)' }}>
                  {subtitle}
                </p>
              )}
            </div>
            {action && <div>{action}</div>}
          </motion.div>
        )}
      </AnimatePresence>
      {children}
    </motion.div>
  );
};

import React from 'react';
import { motion } from 'framer-motion';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
}

export const Switch: React.FC<SwitchProps> = ({ checked, onChange, disabled = false, label }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="inline-flex items-center gap-2 disabled:opacity-50 transition-opacity duration-150"
    >
      <span
        className="relative inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors duration-200"
        style={{
          backgroundColor: checked ? 'var(--primary-base, #2563eb)' : 'var(--secondary-base, #94a3b8)'
        }}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          className="h-4 w-4 rounded-full shadow-xs"
          style={{
            backgroundColor: 'var(--surface-card, #ffffff)',
            marginLeft: checked ? 'auto' : '0'
          }}
        />
      </span>
      {label && (
        <span className="text-xs font-medium" style={{ color: 'var(--text-main, #0f172a)' }}>
          {label}
        </span>
      )}
    </button>
  );
};

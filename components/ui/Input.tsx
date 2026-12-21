import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  icon,
  className = '',
  id,
  ...props
}) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className="w-full space-y-1">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-bold"
          style={{ color: 'var(--text-main, #0f172a)' }}
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {icon && (
          <span
            className="absolute left-3 text-sm pointer-events-none"
            style={{ color: 'var(--text-muted, #64748b)' }}
          >
            {icon}
          </span>
        )}
        <input
          id={inputId}
          className={`w-full text-xs rounded-xl border px-3 py-2 transition-all duration-150 focus:outline-none focus:ring-2 ${
            icon ? 'pl-9' : ''
          } ${className}`}
          style={{
            backgroundColor: 'var(--surface-card, #ffffff)',
            color: 'var(--text-main, #0f172a)',
            borderColor: error ? 'var(--status-error, #ef4444)' : 'var(--border-base, #e2e8f0)',
            boxShadow: 'none'
          }}
          {...props}
        />
      </div>
      {error && (
        <p className="text-[11px] font-medium" style={{ color: 'var(--status-error, #ef4444)' }}>
          {error}
        </p>
      )}
    </div>
  );
};

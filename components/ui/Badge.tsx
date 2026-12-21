import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'success' | 'warning' | 'error';
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'primary', className = '', style, ...props }) => {
  const styles: Record<string, React.CSSProperties> = {
    primary: { backgroundColor: 'var(--primary-light, #dbeafe)', color: 'var(--primary-dark, #1e40af)' },
    secondary: { backgroundColor: 'var(--secondary-light, #f3f4f6)', color: 'var(--secondary-dark, #374151)' },
    outline: { backgroundColor: 'transparent', color: 'var(--text-main, #0f172a)', border: '1px solid var(--border-base, #e2e8f0)' },
    success: { backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'var(--status-success, #10b981)' },
    warning: { backgroundColor: 'rgba(245, 158, 11, 0.14)', color: 'var(--status-warning, #f59e0b)' },
    error: { backgroundColor: 'rgba(239, 68, 68, 0.14)', color: 'var(--status-error, #ef4444)' }
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors duration-150 ${className}`}
      style={{ ...styles[variant], ...style }}
      {...props}
    />
  );
};

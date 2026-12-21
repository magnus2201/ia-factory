import React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';

export interface ButtonProps extends HTMLMotionProps<'button'> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled,
  className = '',
  ...props
}) => {
  const sizeClasses = {
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
    md: 'px-4 py-2 text-xs font-bold rounded-xl gap-2',
    lg: 'px-5 py-2.5 text-sm font-bold rounded-xl gap-2.5'
  }[size];

  const variantStyles: Record<string, React.CSSProperties> = {
    primary: {
      backgroundColor: 'var(--primary-base, #2563eb)',
      color: 'var(--primary-contrast, #ffffff)',
      border: 'none'
    },
    secondary: {
      backgroundColor: 'var(--secondary-light, #f3f4f6)',
      color: 'var(--secondary-dark, #374151)',
      border: '1px solid var(--border-base, #e2e8f0)'
    },
    outline: {
      backgroundColor: 'transparent',
      color: 'var(--text-main, #0f172a)',
      border: '1px solid var(--border-base, #e2e8f0)'
    },
    ghost: {
      backgroundColor: 'transparent',
      color: 'var(--text-muted, #64748b)',
      border: 'none'
    },
    destructive: {
      backgroundColor: 'var(--status-error, #ef4444)',
      color: '#ffffff',
      border: 'none'
    }
  };

  const { style, ...restProps } = props;

  return (
    <motion.button
      layout="position"
      whileTap={{ scale: disabled || isLoading ? 1 : 0.98 }}
      disabled={disabled || isLoading}
      style={{ ...variantStyles[variant], ...style }}
      className={`inline-flex items-center justify-center font-medium shadow-2xs transition-all duration-150 active:scale-[0.98] disabled:opacity-50 ${sizeClasses} ${className}`}
      {...restProps}
    >
      {isLoading ? (
        <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </motion.button>
  );
};

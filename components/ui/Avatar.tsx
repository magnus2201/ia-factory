import React, { useState } from 'react';

export interface AvatarProps {
  src?: string | null;
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({ src, name = 'Usuario', size = 'md', className = '' }) => {
  const [failed, setFailed] = useState(false);
  const sizeClass = { sm: 'w-6 h-6 text-[10px]', md: 'w-8 h-8 text-xs', lg: 'w-11 h-11 text-sm' }[size];
  const initials = (name || 'U')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || 'Avatar'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 ${sizeClass} ${className}`}
      />
    );
  }

  return (
    <div
      className={`rounded-full font-black flex items-center justify-center shrink-0 ${sizeClass} ${className}`}
      style={{
        backgroundColor: 'var(--primary-base, #2563eb)',
        color: 'var(--primary-contrast, #ffffff)'
      }}
    >
      {initials}
    </div>
  );
};

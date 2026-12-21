import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

export interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  side?: 'right' | 'left';
  children: React.ReactNode;
}

/**
 * Drawer lateral (Sheet) animado con Framer Motion y tokens de rol.
 * Equivalente universal de AtlasGymBackofficeFrontend/src/components/ui/sheet.tsx.
 */
export const Sheet: React.FC<SheetProps> = ({
  isOpen,
  onClose,
  title,
  side = 'right',
  children
}) => {
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const xOffset = side === 'right' ? '100%' : '-100%';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
          />
          <motion.aside
            initial={{ x: xOffset }}
            animate={{ x: 0 }}
            exit={{ x: xOffset }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className={`relative z-10 h-full w-full max-w-sm border-l shadow-2xl flex flex-col ${
              side === 'right' ? 'ml-auto' : 'mr-auto'
            }`}
            style={{
              backgroundColor: 'var(--surface-card, #ffffff)',
              borderColor: 'var(--border-base, #e2e8f0)',
              color: 'var(--text-main, #0f172a)'
            }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border-light, #f1f5f9)' }}>
              <h3 className="text-sm font-bold">{title || 'Panel'}</h3>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg transition-colors duration-150 active:scale-[0.95]"
                style={{ color: 'var(--text-muted, #64748b)' }}
                aria-label="Cerrar panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};

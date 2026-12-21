import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Save, Loader2, Check, AlertCircle } from 'lucide-react';

export interface SaveStatusButtonProps {
  isDirty: boolean;
  dirtyCount?: number;
  isSaving: boolean;
  lastSavedAt?: Date | null;
  onSave: () => Promise<boolean>;
  autoSaveMs?: number;
  enableShortcut?: boolean;
  errorMessage?: string | null;
}

/**
 * Botón de guardado inteligente con estados continuos, Ctrl+S y autosave opcional.
 * Origen: AtlasGymBackofficeFrontend (abstraído con tokens de rol y Framer Motion).
 */
export const SaveStatusButton: React.FC<SaveStatusButtonProps> = ({
  isDirty,
  dirtyCount = 0,
  isSaving,
  lastSavedAt,
  onSave,
  autoSaveMs = 60000,
  enableShortcut = true,
  errorMessage = null
}) => {
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (isDirty) setSaveError(null);
  }, [isDirty]);

  const executeSave = async () => {
    if (isSaving) return;
    setSaveError(null);
    const ok = await onSave();
    if (ok) {
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2500);
    } else {
      setSaveError(errorMessage || 'Error al guardar cambios');
      setTimeout(() => setSaveError(null), 5000);
    }
  };

  useEffect(() => {
    if (!autoSaveMs || autoSaveMs <= 0) return;
    const interval = setInterval(() => {
      if (isDirty && !isSaving) {
        executeSave();
      }
    }, autoSaveMs);
    return () => clearInterval(interval);
  }, [isDirty, isSaving, autoSaveMs]);

  useEffect(() => {
    if (!enableShortcut) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        executeSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enableShortcut, isSaving, isDirty]);

  const statusKey = isSaving ? 'saving' : saveError ? 'error' : justSaved ? 'saved' : isDirty ? 'dirty' : 'idle';
  const label = isSaving
    ? 'Guardando...'
    : saveError
    ? saveError
    : justSaved
    ? 'Guardado'
    : isDirty
    ? `Guardar (${dirtyCount || 1})`
    : lastSavedAt
    ? `Guardado ${lastSavedAt.toLocaleTimeString()}`
    : 'Al día';

  const bgColor =
    statusKey === 'error'
      ? 'rgba(239, 68, 68, 0.12)'
      : statusKey === 'saved'
      ? 'rgba(16, 185, 129, 0.12)'
      : statusKey === 'dirty'
      ? 'var(--primary-base, #2563eb)'
      : 'var(--secondary-light, #f3f4f6)';

  const textColor =
    statusKey === 'error'
      ? 'var(--status-error, #ef4444)'
      : statusKey === 'saved'
      ? 'var(--status-success, #10b981)'
      : statusKey === 'dirty'
      ? 'var(--primary-contrast, #ffffff)'
      : 'var(--secondary-dark, #374151)';

  return (
    <motion.button
      layout
      whileTap={{ scale: isSaving ? 1 : 0.97 }}
      type="button"
      onClick={executeSave}
      disabled={isSaving}
      title={label}
      className="relative inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all duration-200 active:scale-[0.98] disabled:opacity-60"
      style={{
        backgroundColor: bgColor,
        color: textColor,
        borderColor: statusKey === 'dirty' ? 'var(--primary-dark, #1e40af)' : 'var(--border-base, #e2e8f0)'
      }}
    >
      <AnimatePresence mode="wait">
        <motion.span
          key={statusKey}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
          transition={{ duration: 0.15 }}
          className="inline-flex items-center gap-1.5"
        >
          {statusKey === 'saving' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {statusKey === 'error' && <AlertCircle className="w-3.5 h-3.5" />}
          {statusKey === 'saved' && <Check className="w-3.5 h-3.5" />}
          {(statusKey === 'dirty' || statusKey === 'idle') && <Save className="w-3.5 h-3.5" />}
          <span>{label}</span>
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
};

import React, { useRef, useState } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';

export interface NumberInputProps {
  value: string;
  onChange: (val: string) => void;
  min?: number;
  max?: number;
  step?: number;
  hasError?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * Input numérico con soporte de rueda del mouse, clamping y stepper.
 * Origen: Magni crack (abstraído con Design Tokens por Rol).
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onChange,
  min,
  max,
  step = 1,
  hasError = false,
  placeholder = '—',
  className = ''
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const parseCurrent = () => {
    if (!value || value.trim() === '') return undefined;
    const num = parseFloat(value.replace(',', '.'));
    return Number.isNaN(num) ? undefined : num;
  };

  const handleStep = (direction: 1 | -1) => {
    const current = parseCurrent();
    let next: number;
    if (current === undefined) {
      next = min !== undefined ? min : 0;
    } else {
      const stepDecimals = (step.toString().split('.')[1] || '').length;
      next = Number((current + direction * step).toFixed(stepDecimals));
    }
    if (min !== undefined && next < min) next = min;
    if (max !== undefined && next > max) next = max;
    onChange(next.toString());
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!isFocused) return;
    e.preventDefault();
    e.stopPropagation();
    handleStep(e.deltaY < 0 ? 1 : -1);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === '' || /^-?\d*[.,]?\d*$/.test(raw)) {
      onChange(raw);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    if (value === '') return;
    const parsed = parseFloat(value.replace(',', '.'));
    if (!Number.isNaN(parsed)) {
      let clamped = parsed;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      onChange(clamped.toString());
    }
  };

  return (
    <div
      onWheel={handleWheel}
      className={`relative inline-flex items-center rounded-xl border transition-all duration-200 overflow-hidden ${className}`}
      style={{
        width: '116px',
        height: '36px',
        backgroundColor: 'var(--surface-card, #ffffff)',
        borderColor: hasError
          ? 'var(--status-error, #ef4444)'
          : isFocused
          ? 'var(--primary-base, #2563eb)'
          : 'var(--border-base, #e2e8f0)'
      }}
    >
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        value={value}
        onChange={handleInputChange}
        onFocus={() => setIsFocused(true)}
        onBlur={handleBlur}
        placeholder={placeholder}
        className="w-full h-full bg-transparent font-mono font-bold text-xs text-center pr-6 pl-2 outline-none"
        style={{ color: 'var(--text-main, #0f172a)' }}
      />
      <div className="absolute right-1 top-0 bottom-0 w-5 flex flex-col items-center justify-center py-1">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => handleStep(1)}
          className="w-full flex-1 flex items-center justify-center rounded transition-colors duration-150 active:scale-[0.94]"
          style={{ color: 'var(--text-muted, #64748b)' }}
          aria-label="Incrementar"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => handleStep(-1)}
          className="w-full flex-1 flex items-center justify-center rounded transition-colors duration-150 active:scale-[0.94]"
          style={{ color: 'var(--text-muted, #64748b)' }}
          aria-label="Decrementar"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

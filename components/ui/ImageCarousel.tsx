import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface ImageCarouselProps {
  images: string[];
  altPrefix?: string;
  emptyLabel?: string;
  className?: string;
}

/**
 * Carrusel de imágenes con transición continua (AnimatePresence) e indicadores.
 * Origen: AtlasStaticWeb (universalizado para Vite/Next.js con tokens de rol).
 */
export const ImageCarousel: React.FC<ImageCarouselProps> = ({
  images,
  altPrefix = 'Imagen',
  emptyLabel = 'Sin imágenes disponibles',
  className = ''
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);

  if (!images || images.length === 0) {
    return (
      <div
        className={`h-64 rounded-2xl border flex items-center justify-center text-xs ${className}`}
        style={{
          backgroundColor: 'var(--secondary-light, #f3f4f6)',
          borderColor: 'var(--border-base, #e2e8f0)',
          color: 'var(--text-muted, #64748b)'
        }}
      >
        {emptyLabel}
      </div>
    );
  }

  const canPrev = currentIndex > 0;
  const canNext = currentIndex < images.length - 1;

  return (
    <div className={`relative w-full aspect-square rounded-2xl overflow-hidden select-none border ${className}`}
      style={{
        backgroundColor: 'var(--surface-card, #ffffff)',
        borderColor: 'var(--border-base, #e2e8f0)'
      }}
    >
      <AnimatePresence mode="wait">
        <motion.img
          key={images[currentIndex]}
          src={images[currentIndex]}
          alt={`${altPrefix} ${currentIndex + 1}`}
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className="w-full h-full object-contain"
        />
      </AnimatePresence>

      <AnimatePresence>
        {canPrev && (
          <motion.button
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
            className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full p-2 border shadow-md transition-all duration-150"
            style={{
              backgroundColor: 'var(--surface-card, #ffffff)',
              borderColor: 'var(--border-base, #e2e8f0)',
              color: 'var(--primary-base, #2563eb)'
            }}
            aria-label="Anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {canNext && (
          <motion.button
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => setCurrentIndex((i) => Math.min(images.length - 1, i + 1))}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-2 border shadow-md transition-all duration-150"
            style={{
              backgroundColor: 'var(--surface-card, #ffffff)',
              borderColor: 'var(--border-base, #e2e8f0)',
              color: 'var(--primary-base, #2563eb)'
            }}
            aria-label="Siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </motion.button>
        )}
      </AnimatePresence>

      {images.length > 1 && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full backdrop-blur-xs"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.35)' }}
        >
          {images.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className="h-1.5 rounded-full transition-all duration-200"
              style={{
                width: idx === currentIndex ? '16px' : '6px',
                backgroundColor: idx === currentIndex ? 'var(--primary-base, #2563eb)' : '#ffffff'
              }}
              aria-label={`Ir a imagen ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
};

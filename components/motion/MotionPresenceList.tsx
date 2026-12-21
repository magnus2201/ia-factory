import React from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';

export interface MotionPresenceItem {
  id: string | number;
}

export interface MotionPresenceListProps<T extends MotionPresenceItem> {
  items: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  direction?: 'vertical' | 'horizontal';
  gapPx?: number;
  /** Solo activar overflow: hidden si el contenedor padre tiene borde/bg marcado y debe recortar hijos que salen de su caja. */
  clipContainer?: boolean;
  className?: string;
  as?: 'div' | 'ul';
}

/**
 * Contenedor para las 3 familias de animacion:
 * 1. Entrantes: fade + micro-escala suave.
 * 2. Salientes: `mode="popLayout"` saca al nodo del flujo en `zIndex: 0` con `pointerEvents: none`
 *    (sin recortar sus margenes ni sombras con `overflow: hidden`), quedando siempre por debajo de los hermanos (`zIndex: 1`).
 * 3. Persistentes: hermanos y contenedor interpolan su nueva posicion con `layout`.
 */
export function MotionPresenceList<T extends MotionPresenceItem>({
  items,
  renderItem,
  direction = 'vertical',
  gapPx = 10,
  clipContainer = false,
  className = '',
  as = 'div'
}: MotionPresenceListProps<T>) {
  const isVertical = direction === 'vertical';
  const Container = as === 'ul' ? motion.ul : motion.div;
  const Item = as === 'ul' ? motion.li : motion.div;

  return (
    <LayoutGroup>
      <Container
        layout
        data-motion-primitive="MotionPresenceList"
        className={className}
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: isVertical ? 'column' : 'row',
          alignItems: isVertical ? 'stretch' : 'center',
          gap: `${gapPx}px`,
          overflow: clipContainer ? 'hidden' : 'visible'
        }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {items.map((item, idx) => (
            <Item
              key={item.id}
              layout
              data-motion-role="list-item"
              initial={{ opacity: 0, scale: 0.96, y: isVertical ? 8 : 0, x: isVertical ? 0 : 8 }}
              animate={{ opacity: 1, scale: 1, y: 0, x: 0, zIndex: 1 }}
              exit={{
                opacity: 0,
                scale: 0.94,
                zIndex: 0,
                pointerEvents: 'none'
              }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              style={{ position: 'relative', zIndex: 1 }}
            >
              {renderItem(item, idx)}
            </Item>
          ))}
        </AnimatePresence>
      </Container>
    </LayoutGroup>
  );
}

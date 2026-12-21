# Preferencias de Stack: React + Web & UI (Cargado solo en proyectos Web)

## 1. Las 3 Familias de Animación + Jerarquía Z-Index + Ancho Typewriter
1. **Entrantes:** Elementos nuevos que aparecen en pantalla (`opacity`, micro-escala `0.96 -> 1`, desplazamiento corto).
2. **Salientes (`z-index` inferior, sin recortes innecesarios):**
   - Al salir un elemento de una lista o stack (`<AnimatePresence mode="popLayout">`), debe quedar con **`z-index` inferior al de sus hermanos** (`zIndex: 0` saliente vs `zIndex: 1` activos/entrantes) y `pointerEvents: 'none'`, para que los hermanos pasen por delante sin quedar tapados ni recortarse prematuramente los márgenes/sombras del ítem saliente.
   - Usar `overflow: hidden` **solo** en un contenedor padre con borde/fondo marcado cuando una animación interna pueda salirse de sus límites.
3. **Persistentes:** Todo elemento que continúa entre estados:
   - **Contenedores y hermanos:** Todo contenedor padre o lista/stack de hermanos (ej. toasts, tarjetas, botones adyacentes) debe interpolar continuamente su altura/posición (`layout` / `LayoutGroup`) para evitar saltos en 0ms al entrar/salir vecinos.
   - **Cambio de texto sobre el mismo elemento (Typewriter con ancho previsto):** Al cambiar el texto de un botón/etiqueta persistente (ej. `Siguiente` → `Confirmar`), usar efecto **typewriter** sobre el mismo nodo **reservando siempre el ancho de su texto más largo** (`reserveWidthLabel` / CSS Grid sizer) para que el tipeo nunca desplace a los botones hermanos.

## 2. Criterios para Aplicar Persistencia de Objetos (`persistId` / `layoutId`)
Entre dos estados o pantallas (ej. modal paso A → paso B), aplicar persistencia cuando los elementos comparten **identidad semántica** (misma acción/rol, misma etiqueta+acción que sobrevive de un grupo de botones a otro, o progresión directa de un mismo slot):
- **Ubicación sensata vs. menor distancia:** Respetar siempre una ubicación UX lógica y natural en cada pantalla (nunca forzar una mala posición para acortar recorrido); entre ubicaciones válidas, preferir la de menor desplazamiento para evitar saltos bruscos.
- **Coherencia visual entre estados:** Conservar familia de `background`, `border` y `border-radius` compatibles entre ambos estados usando los Design Tokens del proyecto (`--primary-*`, `--secondary-*`, `--surface-card`).

## 3. Primitivas Obligatorias, Tokens y Gate Runtime
- **Prohibidos diálogos nativos:** Usar `<Modal>` en lugar de `alert()`/`confirm()`/`prompt()`.
- **Primitivas React obligatorias (`src/components/motion/` desde `~/.gemini/components/motion/`):** Usar `MotionPresenceList`, `MotionPersistentButton`, `MotionPersistentSurface` y `MotionToastStack` (heredan `--primary-*`/`--secondary-*` automáticamente; exigido por `verify-gate.cjs`).
- **Verificación física obligatoria en navegador:** Todo cambio UI en React debe superar `node "~/.gemini/config/scripts/ui-physics-probe.cjs"` (`[UI-TELEPORT]=0`, `[UI-EXIT-OVERLAP]=0`, `[UI-GLITCH-RESTART]=0`, `[UI-ANIMATION-STALL]=0`, `consoleErrors=0`).

## 4. Modo Demo Aislado (cuando `demoMode.enabled: true`)
- Si el proyecto necesita botón/toggle dentro de la app, habilitar con `--enable-demo --allow-demo-in-main`: usar `<DemoToggleLink />` (`src/components/DemoToggleLink.tsx`) y montar la ruta aislada `src/routes/demo.tsx` (lazy hacia `demo/DemoApp.tsx`), sin usar `isDemoMode`/`toggleDemo` ni importar `*.demo.*` en `src/`.

## 5. Simplicidad, Consolidación y Minimalismo Visual/Textual
- **Consolidación primero:** Mantener un único componente parametrizable por responsabilidad; antes de crear un componente nuevo, refactorizar o extender uno existente para cubrir más casos.
- **Minimalismo visual y textual:** Evitar líneas divisorias (`<hr>`, `divide-y`/`divide-x`), bordes, sombras, fondos multicolores y **texto redundante en toda la interfaz**; agregarlos solo cuando sean funcionalmente imprescindibles (respaldado por `[UI-MINIMALISM-VIOLATION]` en `verify-gate.cjs`).
- **Controles de manipulación directa:** Separar claramente gesto de arrastre vs clic (`dragThreshold`) para evitar activaciones accidentales.

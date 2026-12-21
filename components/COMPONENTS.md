# Catálogo Global de Componentes y Módulos (IA Factory Antigravity 2.0)

Este repositorio contiene la biblioteca global de componentes UI, servicios backend/autenticación (Supabase), utilidades de almacenamiento y plantillas SQL/RLS probadas en producción.
Todos los componentes cumplen con las **Leyes de Física de UI y Cero Teletransportación** y utilizan exclusivamente **Design Tokens Semánticos por Rol** para heredar la estética del proyecto receptor automáticamente.

---

## 1. Tokens de Diseño Obligatorios (`tokens/tokens.css`)
Todo proyecto receptor debe declarar estos 6 tokens mínimos por rol:
- `--primary-light`, `--primary-base`, `--primary-dark` (+ `--primary-contrast`)
- `--secondary-light`, `--secondary-base`, `--secondary-dark` (+ `--secondary-contrast`)
- Superficies/bordes: `--surface-bg`, `--surface-card`, `--text-main`, `--text-muted`, `--border-base`, `--border-light`

---

## 2. Kit de Backend, Base de Datos y Servicios (`services/` y `db/`)

- **supabaseClient** (`services/supabaseClient.ts`):
  - **Propósito:** Cliente PKCE de Supabase blindado que lee credenciales exclusivamente desde variables de entorno (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). Expone `isSupabaseConfigured` para operar sin pantallas blancas si falta `.env`.
- **base_schema.sql** (`db/base_schema.sql`):
  - **Propósito:** Esquema PostgreSQL listo para pegar en Supabase SQL Editor: tabla `profiles`, trigger automático `handle_new_user()`, tabla genérica `user_app_data` (JSONB) y políticas **RLS** aisladas por usuario + soporte admin.
- **indexedDbStorage** (`services/indexedDbStorage.ts`):
  - **Propósito:** Adaptador local-first en IndexedDB con fallback automático a `localStorage`, cero dependencias externas (extraído de `AtlasGymBackofficeFrontend`).
- **fetchWithAuth** (`services/fetchWithAuth.ts`):
  - **Propósito:** Wrapper HTTP autenticado con validación previa de expiración JWT, inyección automática de Bearer token y callback de cierre de sesión ante `401` (extraído de `Atlas_app`).

---

## 3. Kit de Autenticación (`auth/`)

- **SupabaseAuthContext** (`auth/SupabaseAuthContext.tsx`):
  - **Propósito:** Proveedor React completo para Supabase Auth (`signInWithPassword`, `signUp` con detección determinista de cuentas duplicadas vía `identities.length === 0`, Google OAuth `signInWithOAuth`, recuperación de contraseña y traducción de errores al español).
- **AuthModal** (`auth/AuthModal.tsx`):
  - **Propósito:** Modal de inicio de sesión y registro con Google + Email/Contraseña, botón automático de cambio a login cuando el correo ya existe y soporte de confirmación de email pendiente.
- **UserMenu** (`auth/UserMenu.tsx`):
  - **Propósito:** Menú desplegable de usuario con avatar/iniciales, badge de correo verificado/sin verificar con cooldown de reenvío, acceso opcional a panel admin y cierre de sesión (extraído de `Magni crack`).

---

## 4. Primitivas y Controles UI (`ui/`)

- **Modal** (`ui/Modal.tsx`): Modal animado con resortes Framer Motion, backdrop blur y cierre por tecla Escape.
- **Button** (`ui/Button.tsx`): Botón interactivo con micro-escala táctil, spinner de carga y variantes por rol.
- **Input** (`ui/Input.tsx`): Campo de texto con ícono integrado, label y estado de error continuo.
- **NumberInput** (`ui/NumberInput.tsx`): Input numérico con rueda del mouse, clamping min/max y botones stepper (extraído de `Magni crack`).
- **Card** (`ui/Card.tsx`): Tarjeta contenedora con `layout` continuo para evitar saltos de maquetación.
- **SlideTabs** (`ui/SlideTabs.tsx`): Pestañas con cursor deslizante spring (`layoutId`).
- **SaveStatusButton** (`ui/SaveStatusButton.tsx`): Botón con estados continuos (*Guardar ➔ Guardando ➔ Guardado / Error*), atajo `Ctrl+S` y autoguardado configurable (extraído de `AtlasGymBackofficeFrontend`).
- **ImageCarousel** (`ui/ImageCarousel.tsx`): Carrusel de imágenes con transición continua `AnimatePresence`, flechas e indicadores (extraído de `AtlasStaticWeb`).
- **Table** (`ui/Table.tsx`): Tabla responsiva con filas hover continuas (extraído de `AtlasGymBackofficeFrontend`).
- **Sheet** (`ui/Sheet.tsx`): Panel lateral deslizable (drawer) con resortes Framer Motion (basado en `AtlasGymBackofficeFrontend`).
- **DropdownMenu** (`ui/DropdownMenu.tsx`): Menú contextual animado con cierre por clic externo/Escape (basado en `AtlasGymBackofficeFrontend`).
- **Select** (`ui/Select.tsx`): Selector desplegable estilizado con tokens de rol y animaciones continuas.
- **Switch** (`ui/Switch.tsx`): Interruptor booleano con física spring.
- **Tooltip** (`ui/Tooltip.tsx`): Tooltip flotante con transición suave.
- **Badge** (`ui/Badge.tsx`): Etiqueta de estado con 6 variantes semánticas.
- **Avatar** (`ui/Avatar.tsx`): Avatar circular con fallback automático a iniciales.

---

## 5. Primitivas de Física UI y Animación (`motion/`, React + Framer Motion)

- **MotionPresenceList** (`motion/MotionPresenceList.tsx`): Orquesta las 3 familias (Entrantes, Salientes con colapso en flujo de 0 superposición, y Hermanos/Contenedor Persistentes con `layout` + `LayoutGroup`).
- **MotionPersistentButton** (`motion/MotionPersistentButton.tsx`): Botón persistente genérico (`layoutId={persistId}`) con efecto **typewriter** al cambiar de texto sobre el mismo nodo y herencia automática de `--primary-*` / `--secondary-*`.
- **MotionPersistentSurface** (`motion/MotionPersistentSurface.tsx`): Contenedor/tarjeta persistente que interpola altura/tamaño ante hijos entrantes/salientes con estilos coherentes por rol.
- **MotionToastStack** (`motion/MotionToastStack.tsx`): Stack de notificaciones construido sobre `MotionPresenceList` (cero salto en 0ms al apilar toasts, cero superposición al cerrar).

---

## 6. Kit de Pagos: Mercado Pago (`payments/mercadopago/`)

- **MercadoPagoAccountCard** (`payments/mercadopago/MercadoPagoAccountCard.tsx`):
  - **Propósito:** Componente React desacoplado para conectar (OAuth), verificar (`GET /users/me`) y desvincular cuentas de Mercado Pago desde cualquier backoffice/panel web.
- **mpCrypto** (`payments/mercadopago/mpCrypto.js`):
  - **Propósito:** Utilidades backend Node.js para cifrar tokens OAuth con AES-256-GCM, firmar/verificar `state` OAuth y validar la firma HMAC-SHA256 `x-signature` de webhooks de Mercado Pago (`timingSafeEqual`).
- **Guía paso a paso** (`payments/mercadopago/README.md`): Variables de entorno, endpoints mínimos y checklist de Mercado Pago Developers.

---

## 7. Checklist Rápido para Conectar Supabase en un Proyecto Nuevo
1. Copiar `services/supabaseClient.ts`, `auth/SupabaseAuthContext.tsx`, `auth/AuthModal.tsx` y `db/base_schema.sql`.
2. Crear un proyecto Supabase exclusivo para la app (nunca reutilizar otro proyecto) y cargar `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en `.env` (y Vercel).
3. Ejecutar `base_schema.sql` en el **SQL Editor** de Supabase.
4. *(Opcional Google OAuth)*: Configurar **Site URL** y **Redirect URLs** en *Authentication > URL Configuration* y habilitar el proveedor Google.

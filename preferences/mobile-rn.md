# Preferencias de Stack: Mobile React Native / Expo (Cargado solo en proyectos Mobile)

## 1. Cero Cuadros Nativos del Sistema Operativo
- **Prohibidos `Alert.alert`, `Alert.prompt`, `ToastAndroid.show*` y `ActionSheetIOS.show*`** en pantallas, hooks y servicios (bloqueado determinísticamente por `[NATIVE-DIALOG-BLOCKED]` en `verify-gate.cjs`).
- **Usar siempre `<AppModal>` (`src/components/ui/AppModal.tsx`)** para confirmaciones/alertas y un componente `<Toast>` propio para avisos breves. Prohibido usar `<Modal>` crudo de `react-native` directo en pantallas/features (bloqueado por `[RN-MODAL-NATIVE-BLOCKED]`).

## 2. Animaciones Fluidas a 60fps (`react-native-reanimated`)
- **Entrantes:** `FadeIn` / `ZoomIn` o spring corto en el UI Thread (`react-native-reanimated`).
- **Salientes:** `zIndex` inferior al de los hermanos (`zIndex: 0` saliente vs `zIndex: 1` activos) y `pointerEvents="none"` para evitar superposición o bloqueos táctiles.
- **Persistentes:** Todo contenedor o lista dinámica debe interpolar continuamente cambios de altura/posición con `layout={LinearTransition.springify()}` (cero teletransportación en 0ms).
- **Gestos:** Usar `react-native-gesture-handler` con `dragThreshold` claro en bottom sheets y controles arrastrables.

## 3. Simplicidad, Consolidación y Minimalismo Visual/Textual
- **Consolidación primero:** Mantener un único componente parametrizable por responsabilidad; refactorizar o extender antes de duplicar.
- **Minimalismo:** Evitar líneas divisorias, bordes, sombras, fondos multicolores y **texto redundante en toda la interfaz**; agregarlos solo cuando sean funcionalmente imprescindibles.

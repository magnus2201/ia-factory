# Audit Report & IA Factory Effects — Animations Demos

**Audit Verdict:** `PASS`  
**Auditor:** Independent Code & Rules Auditor (`@auditor`, read-only on demo HTML files)  
**Scope Audited:**
- `E:\IA factory\ia-factory\examples\animations\web-animations-demo.html` (by `@web-builder`, `#5`)
- `E:\IA factory\ia-factory\examples\animations\mobile-animations-demo.html` (by `@mobile-builder`, `#6`)

---

## 1. Checks Performed (`[STATIC]`)

| Check | `web-animations-demo.html` | `mobile-animations-demo.html` | Result |
|---|---|---|---|
| **Zero native dialogs** (`window.alert`, `window.confirm`, `window.prompt`) | None found; uses custom accessible Modal (`#delete-modal`) and Toast Stack (`#toast-stack`). | None found; uses non-blocking Toast Pill (`#toast-pill`) and Bottom Sheet (`#bottom-sheet`). | PASS |
| **Zero 0ms teleportation** on conditional mounts, state changes, & buttons | All interactions use Motion springs, GSAP tweens, AutoAnimate FLIP, or 150–240ms CSS transitions (`grid-template-rows`, `opacity`, `transform`). | All interactions use Motion v11 springs (with WAAPI fallback), Pointer Events drag + spring snapback, and `grid-template-rows` / `opacity` transitions. | PASS |
| **IA Factory Design Tokens** (`web-ui.md`) | Defines all 9 required tokens (`--primary-light/base/dark`, `--secondary-light/base/dark`, `--surface-bg`, `--surface-card`, `--text-main`). | Defines all 9 required tokens (`--primary-light/base/dark`, `--secondary-light/base/dark`, `--surface-bg`, `--surface-card`, `--text-main`). | PASS |
| **Reduced Motion & Accessibility** | `@media (prefers-reduced-motion: reduce)` in CSS + `matchMedia` checks in JS; `role="dialog"`, `role="switch"`, `role="tablist"`, `aria-live`. | `@media (prefers-reduced-motion: reduce)` in CSS; `viewport-fit=cover`, `env(safe-area-inset-*)`, 44px+ touch targets, `role="slider"`, `role="dialog"`, `role="tablist"`. | PASS |
| **Valid CDN URLs & Graceful Fallbacks** | `gsap@3.12.5` (UMD), `motion@11.11.17` (ESM), `@formkit/auto-animate@0.8.2` (ESM) via `cdn.jsdelivr.net` with WAAPI/RAF/CSS fallbacks. | `motion@11.11.13` (ESM) via `cdn.jsdelivr.net` with WAAPI spring fallback. | PASS |
| **Clean Syntax & No Secrets** | Valid self-contained HTML5/CSS/ESM; zero hardcoded secrets or tokens. | Valid self-contained HTML5/CSS/ESM; zero hardcoded secrets or tokens. | PASS |

---

## 2. IA Factory Rules & Effects That Governed the Output

1. **Lean `GEMINI.md` (`v5.2.0 — Lean Deterministic Core`):**
   - **Economical Context Loading:** Only the active stack profile (`~/.gemini/preferences/web-ui.md`) was loaded, avoiding unrelated stack rules.
   - **Strict Scope & Self-Contained Delivery:** Both demos are self-contained HTML5 files requiring zero build step and zero external local dependencies.
   - **Honest Verification Evidence:** Checks are explicitly tagged (`[STATIC]`) and verified directly against the generated source files.
2. **`~/.gemini/preferences/web-ui.md` Stack Profile:**
   - **Zero 0ms Teleportation (UI Physics & Continuity):** Conditional mounts, state mutations, list reorders, and button presses all animate smoothly via springs, FLIP, `grid-template-rows`, or CSS transitions.
   - **No Native Browser Dialogs:** `window.alert()`, `window.confirm()`, and `window.prompt()` are strictly prohibited and replaced by animated custom Modals, Bottom Sheets, and Toasts.
   - **Role-Based Design Tokens:** Both files declare the full set of `--primary-*`, `--secondary-*`, `--surface-*`, and `--text-main` CSS variables in `:root`.
3. **Independent Audit Separation:**
   - The builders (`@web-builder`, `@mobile-builder`) and the auditor (`@auditor`) operated as separate agents. `@auditor` remained strictly read-only on both HTML files and authored only this verification report.

---

## 3. Strict Ordered List of Animations & Libraries: Web vs. Mobile

### A. Web Demo (`web-animations-demo.html`)
**Libraries Used:**
- **Motion (`motion@11.11.17` ESM):** Spring physics (`stiffness: 420, damping: 24`) for interactive micro-scales, switch thumb travel, and sliding tab indicator.
- **GSAP 3 (`gsap@3.12.5` UMD):** Modal entrance/exit choreography (`back.out(1.4)` / `power2.in`), numeric counter interpolation (`tabular-nums`), and toast enter/collapse exit.
- **AutoAnimate (`@formkit/auto-animate@0.8.2` ESM):** Zero-config FLIP layout transitions on the filterable task list.
- **CSS Transitions & Grid:** 150–240ms color/shadow states, Save button layer crossfades, and `grid-template-rows: 0fr -> 1fr` accordions.

**Ordered Animations:**
1. **Primary CTA Button:** Motion spring hover lift (`translateY(-2px) scale(1.02)`), press compression (`scale(0.96)`), and CSS color/shadow transitions.
2. **Morphing Save Button:** 3-state (`Idle` → `Saving…` spinner → `Saved!`) opacity + `translateY`/`scale` crossfade without layout jump.
3. **Delete Button → Custom Animated Modal:** Backdrop blur/opacity fade + GSAP panel scale/translateY entrance and exit (Escape, backdrop click, Cancel, Confirm).
4. **Animated Toggle Switch + Counter Interpolation:** Motion spring thumb travel (`translateX(0 <-> 22px)`) paired with GSAP numeric counter interpolation (`$1,200` + `+250` / `Random` / `2×`).
5. **Filter Tabs + Expandable/Add/Remove List:** Motion spring sliding pill indicator (`All` / `Active` / `Completed`), AutoAnimate FLIP list reordering/addition/removal, and CSS `grid-template-rows` accordion expand/collapse.
6. **Toast Notification Stack:** GSAP slide-up/scale entrance and horizontal slide + height-collapse exit.

### B. Mobile Demo (`mobile-animations-demo.html`)
**Libraries Used:**
- **Motion (`motion@11.11.13` ESM) + WAAPI Spring Fallback:** Hardware-accelerated spring physics (`runSpring`) for touch presses, swipe snapbacks, bottom sheet, FAB speed-dial, and segmented pill.
- **Browser Pointer Events (`pointerdown/move/up/cancel` + `setPointerCapture`):** Unified touch/pen/mouse gesture tracking with `touch-action` guards (`manipulation`, `none`, `pan-y`).
- **CSS Springs & Safe-Area Layout:** `cubic-bezier` spring curves, `grid-template-rows` collapse transitions, `viewport-fit=cover`, and `env(safe-area-inset-*)`.

**Ordered Animations:**
1. **Touch-Press Spring Buttons (Primary, Secondary, Destructive):** Spring press compression (`scale(0.95)`) with overshoot release (`1.015 -> 1`), expanding WAAPI touch ripple, and animated tap counter badge.
2. **Swipe-to-Confirm & Swipe-to-Delete:** Pointer-captured horizontal drag with live progress fill, `>= 78%` confirmation threshold or spring snapback to `0px`, plus swipe-left-to-delete row with `grid-template-rows: 1fr -> 0fr` collapse.
3. **Bottom Sheet Drawer:** Spring slide-up (`translateY(105% -> 0%)`) + backdrop blur/fade, and drag-to-dismiss handle with upward rubber-band resistance (`rawDy * 0.2`) and `> 100px` dismiss threshold.
4. **FAB Speed-Dial:** Floating `+` button rotating `45deg` on open, expanding 3 staggered action rows (`delay: staggerIdx * 0.045s`) with backdrop fade.
5. **Mobile Segmented Control + Haptic Visual Feedback:** Sliding spring pill (`scaleX(1.06 -> 1)`) across `Daily` / `Weekly` / `Monthly`, paired with a radial haptic pulse dot animation and `navigator.vibrate()`.
6. **Toggleable Native Mobile Libraries Reference:** `grid-template-rows: 0fr -> 1fr` + opacity reveal comparing Web DOM animations against Native React Native / Expo stacks.

### C. Why Native Mobile Apps Use Reanimated / Gesture Handler / Moti
In native mobile apps (React Native / Expo), standard JS-thread animations can drop frames during navigation, list scrolling, or state updates because every frame must cross the JS-to-Native bridge. Native apps therefore replace Web DOM/browser APIs with:
- **`react-native-reanimated`:** Compiles animation logic into UI-thread **worklets** (`useSharedValue`, `withSpring`), maintaining 60–120 FPS even when the JS thread is busy.
- **`react-native-gesture-handler`:** Hooks directly into the OS-native gesture recognizer arena (`Gesture.Pan()`, `Gesture.Tap()`) instead of browser Pointer Events.
- **`moti`:** Provides a declarative Framer Motion–like API (`<MotiView>`, `AnimatePresence`) backed by Reanimated worklets.
- **`expo-haptics`:** Triggers native iOS Taptic Engine and Android haptic waveforms (whereas Web `navigator.vibrate()` is unsupported on iOS Safari).
- **`lottie-react-native`:** Renders vector After Effects JSON natively via CoreAnimation / Android Canvas.

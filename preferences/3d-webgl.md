# Preferencias de Stack: 3D / WebGL / Three.js (Cargado solo en proyectos 3D)

- **Gestión de memoria GPU:** Toda geometría, material, textura y `WebGLRenderTarget` creados dinámicamente deben liberar recursos con `.dispose()` en el cleanup (`useEffect` / unmount).
- **Rendimiento:** Reutilizar `Vector3`/`Matrix4`/`Quaternion` fuera del loop `requestAnimationFrame` (`useFrame`); evitar `setState` dentro del frame loop.
- **Validación visual:** Verificar visualmente renders/canvas en navegador (`/browser`) o capturas antes de cerrar cambios de escena, cámara o shaders.

# Preferencias de Stack: Python (Cargado solo en proyectos Python)

- **Entorno aislado:** Usar `.venv` o `uv`; nunca instalar paquetes en el Python global del sistema sin necesidad.
- **Calidad determinista:** Preferir `ruff check` + `pytest` sobre validaciones manuales. Usar type hints en firmas públicas.
- **Seguridad:** No usar `eval()`, `exec()`, `pickle.loads()` en entradas no confiables ni `shell=True` en `subprocess`.

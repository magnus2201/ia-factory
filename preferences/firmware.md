# Preferencias de Stack: Firmware / Embebido (Cargado solo en proyectos ESP-IDF/PlatformIO/C++)

- **Estabilidad en tiempo real:** Prohibido `delay()` bloqueante o asignación dinámica (`malloc`/`new`) dentro de ISRs; vigilar consumo de pila y watchdog (`WDT`).
- **Compilación determinista:** Validar siempre con `idf.py build`, `pio run` o `cmake --build` antes de cerrar.
- **Secretos:** Credenciales WiFi/MQTT/BLE nunca hardcodeadas en el repositorio (usar `sdkconfig.defaults.local` ignorado por Git o NVS).

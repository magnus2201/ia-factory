---
name: visual-output-inspector
description: >-
  Enforces visual inspection and quality verification of all generated images and masks.
  Triggers automatically whenever a tool writes a PNG, JPG, or WEBP visual output.
---

# Visual Output Inspector

## Overview
Esta skill obliga al asistente a inspeccionar visualmente la calidad real de cualquier imagen, máscara o render que genere antes de reportar el resultado al usuario.

## Workflow de Inspección Obligatoria

### 1. Detección de Salida Visual
Cada vez que finalice una tarea de generación de imagen (txt2img, img2img, inpaint, face-swap, etc.) y se escriba un archivo `.png`, `.jpg`, `.jpeg` o `.webp` en el sistema:
*   **NO** asumes que el proceso fue exitoso basándote solo en la finalización del script.
*   **DEBES** usar la herramienta `read_file` para cargar el archivo visual generado en tu contexto.

### 2. Análisis Crítico
Carga la imagen generada (y la máscara si aplica) y verifica:
*   **Para Mascaras:** ¿Cubre el área deseada de forma limpia? ¿Contiene ruido, nubes de píxeles aleatorias o formas deformes?
*   **Para Rostros/Identidad:** ¿Las facciones se integran bien? ¿Hay deformidades o artefactos extraños?
*   **Para Objetos:** ¿Los celulares, manos u objetos del entorno se distorsionaron?

### 3. Auto-Corrección, Regeneración y Bucle de Inspección
*   Si la imagen está libre de fallos notables: Presenta el resultado con una descripción real y precisa del resultado visual.
*   Si la imagen tiene fallos (ej: máscara ruidosa, cara deformada, artefactos):
    1.  Identifica la causa técnica (ej. modelo de segmentación confundido por la pose, falsos positivos, denoising inadecuado).
    2.  **Aplica la corrección técnica directamente en el código o configuración**.
    3.  **Ejecuta nuevamente el script de generación** para producir un nuevo archivo visual con la corrección aplicada.
    4.  **Vuelve a realizar el paso de Inspección Obligatoria (Paso 1 y 2)** sobre el nuevo resultado.
    5.  Repite este ciclo (Inspeccionar -> Corregir -> Regenerar -> Inspeccionar) en un bucle interactivo hasta que la calidad visual sea óptima y satisfactoria (o hasta un máximo de 3 reintentos para evitar bucles infinitos en casos extremadamente complejos).
    6.  Si tras agotar el ciclo no se logra la calidad esperada, presenta los intentos fallidos al usuario describiendo honestamente los problemas remanentes.

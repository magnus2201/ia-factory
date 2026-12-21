---
name: git-seguro
description: Reglas obligatorias de seguridad Git y GitHub: nunca force push, nunca secretos, nunca push directo a main/dev, y flujo estándar de PR hacia dev con auto-merge obligatorio salvo conflictos con la rama base.
---

# Git Seguro (Auto-Merge a `dev` salvo conflictos)

Aplicar antes de cualquier operación de Git, GitHub, deploy o manejo de secretos.

## 1. Prohibido en cualquier repo
- **Force push en cualquier forma:** `--force`, `-f`, `--force-with-lease`, `--force-if-includes`, `--mirror` o refspecs `+rama`.
- **Reescribir historia ya pusheada:** `git rebase`, `git reset --hard` o `git commit --amend` sobre commits ya en remoto.
- **Saltear hooks:** `--no-verify`, `-n` en commit/push o modificar `core.hooksPath` para desactivar protecciones.
- **Secretos en código o commits:** Nunca keys, tokens, contraseñas ni `.env` en el repositorio. Leer siempre desde variables de entorno.
- **Push directo a `main` o `dev`:** Todo cambio entra por rama `feature/*` (o `fix/*`) y Pull Request.

## 2. Flujo estándar obligatorio
```bash
# 1. Arrancar desde dev actualizado
git checkout dev
git pull origin dev
git checkout -b feature/<descripcion-corta>

# 2. Trabajar, validar con verify-gate.cjs y commitear
git status
git add <archivos-concretos>
git commit -m "[Feat](Componente): descripcion"

# 3. Subir solo tu rama
git push -u origin feature/<descripcion-corta>

# 4. Abrir PR hacia dev
gh pr create --base dev --title "..." --body "Qué cambia y cómo se verificó"

# 5. Comprobar conflictos y ejecutar auto-merge a dev
gh pr view --json mergeable,mergeStateStatus
# Si NO hay conflictos (mergeable == MERGEABLE):
gh pr merge --merge --delete-branch
```

## 3. Regla estricta de conflictos y `main`
- **Conflictos con `dev`:** Si `mergeable` es `CONFLICTING` (o `git merge-tree` detecta conflictos con `origin/dev`), **está prohibido frenar y entregar la respuesta sin resolverlos**, y **prohibido usar `--ours`/`--theirs` a ciegas**. El agente debe:
  1. Traer `origin/dev` a la rama actual sin `--force` ni `rebase`: `git fetch origin dev && git merge origin/dev`.
  2. Resolver los conflictos preservando los cambios recientes de `dev` y la funcionalidad nueva, verificar con tests + `verify-gate.cjs`, commitear y pushear.
  3. Completar el auto-merge hacia `dev` (`gh pr merge --merge --delete-branch`).
- **Rama `main` (producción):** Nunca auto-mergear ni pushear directo a `main` sin autorización explícita del usuario; si hay conflictos con `main`, frenar y reportar al usuario.

## 4. Si un push es rechazado (`non-fast-forward`)
```bash
git pull origin <tu-rama>
git push
```
Nunca resolver un rechazo con `--force`.

/**
 * Wrapper HTTP autenticado con validación previa de expiración JWT e interceptación de 401.
 * Origen: Atlas_app (modernizado a TypeScript + Bearer token estándar).
 */

export interface AuthFetchOptions {
  getAccessToken: () => string | null | Promise<string | null>;
  onUnauthorized?: () => void | Promise<void>;
  tokenPrefix?: string;
}

export function isJwtExpired(token: string, skewSeconds = 15): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload.exp !== 'number') return false;
    const now = Math.floor(Date.now() / 1000);
    return payload.exp - skewSeconds <= now;
  } catch {
    return false;
  }
}

export function createAuthFetch({
  getAccessToken,
  onUnauthorized,
  tokenPrefix = 'Bearer'
}: AuthFetchOptions) {
  let handlingUnauthorized = false;

  const triggerUnauthorized = async () => {
    if (handlingUnauthorized || !onUnauthorized) return;
    handlingUnauthorized = true;
    try {
      await onUnauthorized();
    } finally {
      setTimeout(() => {
        handlingUnauthorized = false;
      }, 1500);
    }
  };

  return async (url: string, options: RequestInit = {}): Promise<Response | null> => {
    const token = await getAccessToken();

    if (!token || isJwtExpired(token)) {
      console.warn('[fetchWithAuth] Token ausente o expirado.');
      await triggerUnauthorized();
      return null;
    }

    const headers = new Headers(options.headers || {});
    if (!headers.has('Authorization')) {
      headers.set('Authorization', tokenPrefix ? `${tokenPrefix} ${token}` : token);
    }

    const response = await fetch(url, {
      ...options,
      headers
    });

    if (response.status === 401) {
      console.warn('[fetchWithAuth] Servidor retornó 401 Unauthorized.');
      await triggerUnauthorized();
      return null;
    }

    return response;
  };
}

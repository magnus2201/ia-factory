# Kit Reutilizable: Mercado Pago (OAuth + Webhooks + Checkout)

Plantilla genérica y libre de secretos para integrar **Mercado Pago** en cualquier app web + backend Node.js (pagos únicos con `Preference` y suscripciones/débito automático con `PreApproval`).

## Archivos incluidos
- **`MercadoPagoAccountCard.tsx`**: Componente React desacoplado (recibe `apiBaseUrl`, `authToken`, `tenantId`, `canManage` y `endpoints`) para conectar, verificar (`GET /users/me`) y desvincular la cuenta vendedora.
- **`mpCrypto.js`**: Utilidades backend Node.js (zero dependencies):
  - `encryptSecret` / `decryptSecret` (AES-256-GCM para guardar `access_token` / `refresh_token` cifrados en DB).
  - `signOAuthState` / `verifyOAuthState` (HMAC-SHA256 con `timingSafeEqual` y expiración de 15 min).
  - `verifyMpWebhookSignature` (valida `x-signature` HMAC-SHA256 oficial de Mercado Pago).

## Variables de entorno requeridas (en backend, nunca en frontend)
```env
MP_CLIENT_ID=
MP_CLIENT_SECRET=
MP_WEBHOOK_SECRET=
MP_TOKEN_ENCRYPTION_KEY= # mínimo 32 caracteres o 64 hex
MP_OAUTH_REDIRECT_URI=https://tu-api.com/api/v1/payments/mp/oauth/callback
MP_WEBHOOK_URL=https://tu-api.com/api/v1/payments/mp/webhook
```

## Endpoints mínimos del backend
1. `GET /payments/mp/status` → devuelve `{ ok, configured, account }`.
2. `POST /payments/mp/connect` → genera `state = signOAuthState({ tenantId, userId, ts: Date.now() })` y devuelve URL `https://auth.mercadopago.com.ar/authorization?...`.
3. `GET /api/v1/payments/mp/oauth/callback` → valida `verifyOAuthState(state)`, intercambia `code` en `POST https://api.mercadopago.com/oauth/token`, cifra tokens con `encryptSecret(...)`, llama `GET /users/me` para verificar y redirige a tu frontend con `?mp=connected|cancelled|error`.
4. `POST /payments/mp/verify` → renueva token si vence en `<5 min` y re-verifica vía `GET /users/me`.
5. `DELETE /payments/mp/disconnect` → limpia tokens cifrados en DB.
6. `POST /api/v1/payments/mp/webhook` → valida **siempre** `verifyMpWebhookSignature(...)` antes de activar pedidos/suscripciones.

## Dependencia backend recomendada
```bash
npm install mercadopago
```

## Checklist en Mercado Pago Developers
1. Crear aplicación en https://www.mercadopago.com.ar/developers/panel.
2. Registrar la **Redirect URI** exacta (`MP_OAUTH_REDIRECT_URI`).
3. Configurar la URL de **Webhooks** (`MP_WEBHOOK_URL`) para eventos de `payment` y `subscription_preapproval`, y copiar la clave secreta a `MP_WEBHOOK_SECRET`.
4. Nunca guardar tokens OAuth en texto plano ni exponer `MP_CLIENT_SECRET` en el bundle frontend.

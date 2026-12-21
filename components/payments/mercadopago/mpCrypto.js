const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getEncryptionKey() {
    const raw = process.env.MP_TOKEN_ENCRYPTION_KEY;
    if (!raw || raw.trim().length < 32) {
        throw new Error('MP_TOKEN_ENCRYPTION_KEY is required (minimum 32 characters).');
    }
    const trimmed = raw.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        return Buffer.from(trimmed, 'hex');
    }
    return crypto.createHash('sha256').update(trimmed).digest();
}

function encryptSecret(plaintext) {
    if (!plaintext) return null;
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(ciphertext) {
    if (!ciphertext) return null;
    const parts = String(ciphertext).split(':');
    if (parts.length !== 3) {
        throw new Error('Invalid encrypted token format.');
    }
    const [ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
}

function signOAuthState(payload) {
    const secret = process.env.MP_CLIENT_SECRET || process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('Missing MP_CLIENT_SECRET or JWT_SECRET to sign OAuth state.');
    }
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifyOAuthState(state, maxAgeMs = 15 * 60 * 1000) {
    if (!state || typeof state !== 'string') return null;
    const parts = state.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const secret = process.env.MP_CLIENT_SECRET || process.env.JWT_SECRET;
    if (!secret) return null;
    const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }
    try {
        const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        const tsNum = Number(decoded?.ts);
        if (!decoded?.tenantId || !Number.isFinite(tsNum) || tsNum <= 0) return null;
        if (Date.now() - tsNum > maxAgeMs) return null;
        return decoded;
    } catch {
        return null;
    }
}

/**
 * Validates Mercado Pago webhook HMAC-SHA256 `x-signature` header.
 * Ref: https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks
 */
function verifyMpWebhookSignature({ xSignature, xRequestId, dataId, secret }) {
    if (!secret || !xSignature || !dataId) return false;

    const parts = String(xSignature).split(',');
    let ts = null;
    let hash = null;
    for (const part of parts) {
        const [k, v] = part.split('=').map((s) => s.trim());
        if (k === 'ts') ts = v;
        if (k === 'v1') hash = v;
    }
    if (!ts || !hash) return false;

    const normalizedId = String(dataId).toLowerCase();
    const manifest = `id:${normalizedId};${xRequestId ? `request-id:${xRequestId};` : ''}ts:${ts};`;
    const computed = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

    const computedBuf = Buffer.from(computed, 'hex');
    let providedBuf;
    try {
        providedBuf = Buffer.from(hash, 'hex');
    } catch {
        return false;
    }
    if (computedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(computedBuf, providedBuf);
}

module.exports = {
    encryptSecret,
    decryptSecret,
    signOAuthState,
    verifyOAuthState,
    verifyMpWebhookSignature,
};

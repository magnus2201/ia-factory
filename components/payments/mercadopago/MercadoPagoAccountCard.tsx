import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../ui/Button';
import { Badge } from '../../ui/Badge';

export interface MpAccountStatus {
  tenantId: string;
  provider?: string;
  mpUserId?: string | null;
  mpEmail?: string | null;
  mpNickname?: string | null;
  liveMode?: boolean;
  verificationStatus: 'DISCONNECTED' | 'PENDING' | 'VERIFIED' | 'ERROR';
  verifiedAt?: string | null;
  lastError?: string | null;
  hasCredentials?: boolean;
}

export interface MercadoPagoAccountCardProps {
  apiBaseUrl: string;
  authToken?: string | null;
  tenantId?: string | null;
  canManage?: boolean;
  endpoints?: {
    status: string;
    connect: string;
    verify: string;
    disconnect: string;
  };
  returnParam?: string;
  onStatusChange?: (account: MpAccountStatus | null) => void;
}

const DEFAULT_ENDPOINTS = {
  status: '/payments/mp/status',
  connect: '/payments/mp/connect',
  verify: '/payments/mp/verify',
  disconnect: '/payments/mp/disconnect',
};

/**
 * Reusable Mercado Pago OAuth Account Connection Card (connect / verify / disconnect).
 * Decoupled from app-specific AuthContext so it drops into any React project.
 */
export function MercadoPagoAccountCard({
  apiBaseUrl,
  authToken,
  tenantId,
  canManage = true,
  endpoints = DEFAULT_ENDPOINTS,
  returnParam = 'mp',
  onStatusChange,
}: MercadoPagoAccountCardProps) {
  const [account, setAccount] = useState<MpAccountStatus | null>(null);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'connect' | 'verify' | 'disconnect' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const base = apiBaseUrl.replace(/\/+$/, '');

  const fetchStatus = useCallback(async () => {
    if (!authToken || !canManage) {
      setLoading(false);
      return;
    }
    try {
      const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      const res = await fetch(`${base}${endpoints.status}${q}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setConfigured(Boolean(data.configured));
        setAccount(data.account || null);
        onStatusChange?.(data.account || null);
      }
    } catch {
      // Silent if backend is temporarily unreachable
    } finally {
      setLoading(false);
    }
  }, [base, endpoints.status, authToken, tenantId, canManage, onStatusChange]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const mpParam = url.searchParams.get(returnParam);
    if (!mpParam) return;
    if (mpParam === 'connected') {
      setFeedback({ type: 'ok', text: 'Cuenta de Mercado Pago vinculada y verificada.' });
      fetchStatus();
    } else if (mpParam === 'cancelled') {
      setFeedback({ type: 'error', text: 'Se canceló la vinculación con Mercado Pago.' });
    } else if (mpParam === 'error') {
      setFeedback({ type: 'error', text: 'No se pudo completar la vinculación con Mercado Pago.' });
    }
    url.searchParams.delete(returnParam);
    window.history.replaceState({}, '', url.toString());
  }, [returnParam, fetchStatus]);

  if (!canManage) return null;

  const handleAction = async (action: 'connect' | 'verify' | 'disconnect') => {
    if (!authToken) return;
    setBusyAction(action);
    setFeedback(null);
    const method = action === 'disconnect' ? 'DELETE' : 'POST';
    try {
      const res = await fetch(`${base}${endpoints[action]}`, {
        method,
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tenantId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.msg || `No se pudo completar la acción (${action})`);
      }
      if (action === 'connect') {
        if (!data.url) throw new Error('El servidor no devolvió URL de autorización OAuth.');
        window.location.href = data.url;
        return;
      }
      setAccount(data.account || null);
      onStatusChange?.(data.account || null);
      setFeedback({
        type: 'ok',
        text:
          action === 'verify'
            ? 'Cuenta verificada correctamente.'
            : 'Cuenta de Mercado Pago desvinculada.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al comunicarse con Mercado Pago',
      });
      if (action === 'verify') fetchStatus();
    } finally {
      setBusyAction(null);
    }
  };

  const status = account?.verificationStatus || 'DISCONNECTED';
  const isConnected = status !== 'DISCONNECTED' && Boolean(account?.hasCredentials);

  return (
    <div
      data-testid="mercadopago-account-card"
      style={{
        borderRadius: '12px',
        border: '1px solid var(--border-base, #e2e8f0)',
        background: 'var(--surface-card, #ffffff)',
        padding: '16px',
        display: 'grid',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'grid', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '14px', color: 'var(--text-main, #0f172a)' }}>
              Cobros con Mercado Pago
            </strong>
            <Badge variant={status === 'VERIFIED' ? 'success' : status === 'ERROR' ? 'error' : status === 'PENDING' ? 'warning' : 'secondary'}>
              {loading ? 'Cargando' : status === 'VERIFIED' ? 'Verificada' : status === 'PENDING' ? 'Pendiente' : status === 'ERROR' ? 'Error' : 'Sin vincular'}
            </Badge>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>
            {isConnected
              ? `Cuenta vinculada: ${account?.mpNickname || account?.mpEmail || `ID ${account?.mpUserId}`}.`
              : 'Vinculá tu cuenta de Mercado Pago para recibir pagos únicos y débito automático.'}
          </span>
          {!configured && (
            <span style={{ fontSize: '12px', color: '#b45309' }}>
              Faltan credenciales de plataforma (`MP_CLIENT_ID` / `MP_CLIENT_SECRET`) en el backend.
            </span>
          )}
          {account?.lastError && status === 'ERROR' && (
            <span style={{ fontSize: '12px', color: '#b91c1c' }}>{account.lastError}</span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {!isConnected ? (
            <Button
              size="sm"
              isLoading={busyAction === 'connect'}
              disabled={busyAction !== null || loading}
              onClick={() => handleAction('connect')}
            >
              Conectar Mercado Pago
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                isLoading={busyAction === 'verify'}
                disabled={busyAction !== null}
                onClick={() => handleAction('verify')}
              >
                Verificar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isLoading={busyAction === 'disconnect'}
                disabled={busyAction !== null}
                onClick={() => handleAction('disconnect')}
              >
                Desvincular
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          style={{
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '12px',
            background: feedback.type === 'ok' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            color: feedback.type === 'ok' ? '#047857' : '#b91c1c',
          }}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

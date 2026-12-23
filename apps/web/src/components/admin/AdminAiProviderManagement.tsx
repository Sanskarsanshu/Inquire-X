'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Lock,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ApiClientError,
  adminApi,
  type AiProviderValidationResultDTO,
  type AiProviderVersionDTO,
  type AiProvidersDashboardDTO,
  type ManagedAiProviderDTO,
} from '@/lib/api';

function connectionBadge(status: ManagedAiProviderDTO['connectionStatus']) {
  if (status === 'CONNECTED') {
    return { label: 'Connected', ink: 'var(--blk-success)', soft: 'var(--blk-success-soft)' };
  }
  if (status === 'ERROR') {
    return { label: 'Error', ink: 'var(--blk-error)', soft: 'var(--blk-error-soft)' };
  }
  return {
    label: 'Disconnected',
    ink: 'var(--bjork-text-muted)',
    soft: 'var(--bjork-surface-active)',
  };
}

function sourceLabel(source: ManagedAiProviderDTO['source'], version: number | null): string {
  if (source === 'VAULT_DB') return `Encrypted Vault · v${version ?? 1}`;
  if (source === 'ENV_FALLBACK') return 'Environment Fallback (.env)';
  if (source === 'DEACTIVATED') return 'Deactivated by Admin';
  return 'Not Configured';
}

export function AdminAiProviderManagement({
  onProviderChanged,
}: {
  onProviderChanged?: () => void;
}) {
  const [data, setData] = useState<AiProvidersDashboardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Replace API Key Modal state (ephemeral in memory only — NEVER stored in web storage!)
  const [replaceTarget, setReplaceTarget] = useState<ManagedAiProviderDTO | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<AiProviderValidationResultDTO | null>(
    null,
  );
  const [reauthMode, setReauthMode] = useState<'password' | 'totp'>('password');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthTotp, setReauthTotp] = useState('');
  const [activating, setActivating] = useState(false);

  // Deactivate / Enable / Rollback Reauthentication Modal
  const [actionModal, setActionModal] = useState<
    | null
    | { kind: 'deactivate'; provider: ManagedAiProviderDTO }
    | { kind: 'enable'; provider: ManagedAiProviderDTO }
    | { kind: 'rollback'; provider: ManagedAiProviderDTO; version: AiProviderVersionDTO }
  >(null);
  const [actionReason, setActionReason] = useState('');
  const [actionReauthMode, setActionReauthMode] = useState<'password' | 'totp'>('password');
  const [actionPassword, setActionPassword] = useState('');
  const [actionTotp, setActionTotp] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.aiProviders();
      setData(res);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Unable to load AI provider settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const clearReplaceModal = () => {
    setReplaceTarget(null);
    setApiKeyDraft('');
    setShowKey(false);
    setValidationResult(null);
    setReauthPassword('');
    setReauthTotp('');
    setValidating(false);
    setActivating(false);
  };

  const clearActionModal = () => {
    setActionModal(null);
    setActionReason('');
    setActionPassword('');
    setActionTotp('');
    setActionBusy(false);
  };

  const handleTestConnection = async (provider: ManagedAiProviderDTO) => {
    if (testingProvider) return;
    setTestingProvider(provider.provider);
    setBanner(null);
    try {
      const res = await adminApi.testAiProviderConnection(provider.provider);
      setBanner({
        type: res.connected ? 'ok' : 'err',
        text: res.message,
      });
      await loadProviders();
      onProviderChanged?.();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingProvider(null);
    }
  };

  const handleValidateKey = async () => {
    if (!replaceTarget || validating) return;
    const candidate = apiKeyDraft.trim();
    if (candidate.length < 10) {
      setValidationResult({
        valid: false,
        provider: replaceTarget.provider,
        maskedKey: '••••',
        ttsAvailable: false,
        llmAvailable: false,
        sttAvailable: false,
        ttsLatencyMs: 0,
        llmLatencyMs: 0,
        errorCategory: 'BAD_REQUEST',
        message: 'API key is too short (minimum 10 characters).',
        validationToken: null,
        expiresInSeconds: null,
      });
      return;
    }

    setValidating(true);
    setValidationResult(null);
    try {
      const res = await adminApi.validateAiProviderKey(replaceTarget.provider, candidate);
      setValidationResult(res);
    } catch (err) {
      setValidationResult({
        valid: false,
        provider: replaceTarget.provider,
        maskedKey: '••••',
        ttsAvailable: false,
        llmAvailable: false,
        sttAvailable: false,
        ttsLatencyMs: 0,
        llmLatencyMs: 0,
        errorCategory: err instanceof ApiClientError ? err.code : 'UNKNOWN_ERROR',
        message: err instanceof ApiClientError ? err.message : 'Validation request failed.',
        validationToken: null,
        expiresInSeconds: null,
      });
    } finally {
      setValidating(false);
    }
  };

  const handleSaveAndActivate = async (e: FormEvent) => {
    e.preventDefault();
    if (!replaceTarget || !validationResult?.valid || !validationResult.validationToken || activating) {
      return;
    }

    setActivating(true);
    setBanner(null);
    try {
      const res = await adminApi.activateAiProviderKey(replaceTarget.provider, {
        apiKey: apiKeyDraft.trim(),
        validationToken: validationResult.validationToken,
        ...(reauthMode === 'password'
          ? { adminPassword: reauthPassword }
          : { totpCode: reauthTotp.trim() }),
      });
      // Immediately scrub sensitive state from memory!
      clearReplaceModal();
      setBanner({
        type: 'ok',
        text: `${replaceTarget.displayName} updated to v${res.version} (${res.maskedKey}) and hot-reloaded live with zero restart.`,
      });
      await loadProviders();
      onProviderChanged?.();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Failed to activate API key.',
      });
      setActivating(false);
    }
  };

  const handleConfirmActionModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionModal || actionBusy) return;
    setActionBusy(true);
    setBanner(null);

    const reauthPayload =
      actionReauthMode === 'password'
        ? { adminPassword: actionPassword }
        : { totpCode: actionTotp.trim() };

    try {
      if (actionModal.kind === 'deactivate') {
        await adminApi.deactivateAiProvider(actionModal.provider.provider, {
          ...reauthPayload,
          reason: actionReason.trim() || undefined,
        });
        setBanner({
          type: 'ok',
          text: `${actionModal.provider.displayName} deactivated immediately. Active AI requests will no longer use this provider until re-enabled.`,
        });
      } else if (actionModal.kind === 'enable') {
        const res = await adminApi.enableAiProvider(actionModal.provider.provider, reauthPayload);
        setBanner({ type: 'ok', text: `${actionModal.provider.displayName} activated: ${res.message}` });
      } else {
        const res = await adminApi.rollbackAiProvider(actionModal.provider.provider, {
          ...reauthPayload,
          targetVersionId: actionModal.version.id,
        });
        setBanner({ type: 'ok', text: res.message });
      }
      clearActionModal();
      await loadProviders();
      onProviderChanged?.();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Action failed.',
      });
      setActionBusy(false);
    }
  };

  const canSubmitActivate =
    Boolean(validationResult?.valid && validationResult.validationToken) &&
    (reauthMode === 'password'
      ? reauthPassword.trim().length > 0
      : /^\d{6}$/.test(reauthTotp.trim())) &&
    !activating;

  const canSubmitAction =
    (actionReauthMode === 'password'
      ? actionPassword.trim().length > 0
      : /^\d{6}$/.test(actionTotp.trim())) && !actionBusy;

  return (
    <section className="space-y-4">
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--blk-accent-ink)]">
            Runtime Credential Vault
          </p>
          <h2 className="mt-0.5 text-[18px] font-semibold tracking-[-0.015em] text-[color:var(--bjork-text)]">
            AI Provider Management
          </h2>
          <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
            Validate, replace, activate, deactivate, or roll back encrypted AI provider credentials
            at runtime without editing <code>.env</code> or restarting the server.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadProviders()}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3.5 text-xs font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Encryption Master Key Warning (if missing) */}
      {data && !data.encryptionKeyConfigured && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs"
          style={{
            background: 'var(--blk-error-soft)',
            color: 'var(--blk-error)',
            borderColor: 'var(--blk-error)',
          }}
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Encryption Master Key Missing</p>
            <p className="mt-0.5">
              Set a 64-character hex <code>AI_CREDENTIALS_ENCRYPTION_KEY</code> in your server
              environment / KMS before saving encrypted provider credentials.
            </p>
          </div>
        </div>
      )}

      {/* Status Feedback Banner */}
      {banner && (
        <div
          role="status"
          className="flex items-start justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-medium"
          style={
            banner.type === 'ok'
              ? {
                  background: 'var(--blk-success-soft)',
                  color: 'var(--blk-success)',
                  borderColor: 'var(--blk-success)',
                }
              : {
                  background: 'var(--blk-error-soft)',
                  color: 'var(--blk-error)',
                  borderColor: 'var(--blk-error)',
                }
          }
        >
          <div className="flex items-start gap-2">
            {banner.type === 'ok' ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            ) : (
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss">
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Provider Cards */}
      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] py-10 text-xs text-[color:var(--bjork-text-muted)]">
          <Loader2 className="size-4 animate-spin" />
          <span>Loading AI provider configuration…</span>
        </div>
      ) : (
        <div className="space-y-4">
          {(data?.providers ?? []).map((provider) => {
            const st = connectionBadge(provider.connectionStatus);
            const isTesting = testingProvider === provider.provider;

            return (
              <article
                key={provider.provider}
                className="rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] space-y-4"
              >
                {/* Top Row: Name + Status + Encryption Badge */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="grid size-8 place-items-center rounded-xl"
                        style={{
                          background: 'var(--bjork-accent-soft)',
                          color: 'var(--blk-accent-ink)',
                        }}
                      >
                        <Sparkles className="size-4" />
                      </span>
                      <h3 className="text-[15px] font-semibold text-[color:var(--bjork-text)]">
                        {provider.displayName}
                      </h3>
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ background: st.soft, color: st.ink }}
                      >
                        <span className="size-1.5 rounded-full" style={{ background: st.ink }} />
                        {st.label}
                      </span>
                      <span className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-2.5 py-0.5 font-mono text-[10.5px] text-[color:var(--bjork-text-medium)]">
                        {sourceLabel(provider.source, provider.activeVersion)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                      {provider.description}
                    </p>
                  </div>
                </div>

                {/* Metadata Grid: Masked Key, Service Availability, Last Validated */}
                <div className="grid gap-3 md:grid-cols-3 text-xs">
                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5 space-y-1">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      Masked Credential
                    </p>
                    <p className="font-mono text-[13px] font-semibold text-[color:var(--bjork-text)]">
                      {provider.maskedKey || 'No key configured'}
                    </p>
                    <p className="flex items-center gap-1 text-[10.5px] text-[color:var(--bjork-text-muted)]">
                      <Lock className="size-3" />
                      <span>AES-256-GCM encrypted at rest</span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5 space-y-1.5">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      Service Availability
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'TTS Voice', ok: provider.ttsAvailable },
                        { label: 'LLM Chat', ok: provider.llmAvailable },
                        { label: 'STT Auto', ok: provider.sttAvailable },
                      ].map((svc) => (
                        <span
                          key={svc.label}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                          style={
                            svc.ok
                              ? {
                                  background: 'var(--blk-success-soft)',
                                  color: 'var(--blk-success)',
                                }
                              : {
                                  background: 'var(--bjork-surface-active)',
                                  color: 'var(--bjork-text-muted)',
                                }
                          }
                        >
                          {svc.ok ? (
                            <CheckCircle2 className="size-3" />
                          ) : (
                            <XCircle className="size-3" />
                          )}
                          {svc.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5 space-y-1">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      Last Successful Validation
                    </p>
                    <p className="font-medium text-[color:var(--bjork-text)]">
                      {provider.lastValidatedAt
                        ? new Date(provider.lastValidatedAt).toLocaleString()
                        : 'Not yet validated via Admin'}
                    </p>
                    {provider.lastValidationResult && (
                      <p className="truncate text-[10.5px] text-[color:var(--bjork-text-muted)]">
                        {provider.lastValidationResult}
                      </p>
                    )}
                  </div>
                </div>

                {/* Safe Last Error Box (if any) */}
                {provider.lastErrorCategory && provider.lastErrorMessage && (
                  <div
                    className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs"
                    style={{
                      background: 'var(--blk-error-soft)',
                      color: 'var(--blk-error)',
                      borderColor: 'var(--blk-error)',
                    }}
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        Last Error: <span className="font-mono">{provider.lastErrorCategory}</span>
                        {provider.lastErrorAt && (
                          <span className="ml-2 font-normal opacity-80">
                            · {new Date(provider.lastErrorAt).toLocaleString()}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5">{provider.lastErrorMessage}</p>
                    </div>
                  </div>
                )}

                {/* Action Bar */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[color:var(--bjork-border)] pt-3.5">
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => void handleTestConnection(provider)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-4 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                  >
                    {isTesting ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Zap className="size-3.5 text-[color:var(--blk-accent-ink)]" />
                    )}
                    <span>{isTesting ? 'Testing Live…' : 'Test Connection'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      clearReplaceModal();
                      setReplaceTarget(provider);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-opacity hover:opacity-90"
                    style={{
                      background: 'var(--blk-accent-fill)',
                      color: 'var(--blk-accent-fill-ink)',
                    }}
                  >
                    <KeyRound className="size-3.5" />
                    <span>{provider.maskedKey ? 'Replace API Key' : 'Add API Key'}</span>
                  </button>

                  {provider.isEnabled ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearActionModal();
                        setActionModal({ kind: 'deactivate', provider });
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-4 text-xs font-semibold text-[color:var(--blk-error)] hover:bg-[var(--blk-error-soft)]"
                    >
                      <Power className="size-3.5" />
                      <span>Deactivate</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        clearActionModal();
                        setActionModal({ kind: 'enable', provider });
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <Power className="size-3.5" />
                      <span>Re-Validate &amp; Activate</span>
                    </button>
                  )}
                </div>

                {/* Credential Version History & Controlled Rollback */}
                {provider.versions.length > 0 && (
                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--bjork-text)]">
                        <History className="size-3.5 text-[color:var(--blk-accent-ink)]" />
                        <span>Credential Versions &amp; Controlled Rollback ({provider.versions.length})</span>
                      </p>
                      <span className="text-[10.5px] text-[color:var(--bjork-text-muted)]">
                        Rollback live-validates the prior key before switching
                      </span>
                    </div>

                    <ul className="divide-y divide-[color:var(--bjork-border)]">
                      {provider.versions.map((ver) => (
                        <li
                          key={ver.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[color:var(--bjork-text)]">
                                v{ver.version}
                              </span>
                              <span className="font-mono text-[11.5px] text-[color:var(--bjork-text-medium)]">
                                {ver.maskedKey}
                              </span>
                              {ver.isActive && provider.isEnabled && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    background: 'var(--blk-success-soft)',
                                    color: 'var(--blk-success)',
                                  }}
                                >
                                  ACTIVE
                                </span>
                              )}
                              <span className="text-[10.5px] text-[color:var(--bjork-text-soft)]">
                                {ver.encryptionVersion}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[10.5px] text-[color:var(--bjork-text-muted)]">
                              Added {new Date(ver.createdAt).toLocaleString()}
                              {ver.validatedAt
                                ? ` · Validated ${new Date(ver.validatedAt).toLocaleString()}`
                                : ''}
                            </p>
                          </div>

                          {!ver.isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                clearActionModal();
                                setActionModal({ kind: 'rollback', provider, version: ver });
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                            >
                              <RotateCcw className="size-3" />
                              <span>Rollback to v{ver.version}</span>
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}

          {/* Recent Provider Security Audit History */}
          {data && data.auditHistory.length > 0 && (
            <div className="rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)] space-y-2.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--bjork-text)]">
                <ClipboardList className="size-3.5 text-[color:var(--blk-accent-ink)]" />
                <span>AI Provider Audit History ({data.auditHistory.length})</span>
              </p>
              <ul className="max-h-48 divide-y divide-[color:var(--bjork-border)] overflow-y-auto text-[11.5px]">
                {data.auditHistory.map((log) => (
                  <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-[color:var(--bjork-text)]">
                        {log.action}
                      </span>
                      {log.reason && (
                        <span className="ml-2 text-[color:var(--bjork-text-muted)]">
                          · {log.reason}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={
                          log.outcome === 'SUCCESS'
                            ? { background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }
                            : { background: 'var(--blk-error-soft)', color: 'var(--blk-error)' }
                        }
                      >
                        {log.outcome}
                      </span>
                      <span className="font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* SECURE REPLACE / ADD API KEY MODAL */}
      {replaceTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Replace API Key for ${replaceTarget.displayName}`}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveAndActivate}
            autoComplete="off"
            className="w-full max-w-lg space-y-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[color:var(--bjork-text)]">
                  {replaceTarget.maskedKey ? 'Replace API Key' : 'Add API Key'} ·{' '}
                  {replaceTarget.displayName}
                </h3>
                <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                  The new key is validated live against Sarvam LLM &amp; TTS first. Your existing
                  working key is untouched if validation fails.
                </p>
              </div>
              <button
                type="button"
                onClick={clearReplaceModal}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Step 1: Password-masked API key input + Validate */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[color:var(--bjork-text-medium)]">
                New Provider API Key (write-only · encrypted with AES-256-GCM)
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  autoComplete="new-password"
                  spellCheck={false}
                  maxLength={512}
                  value={apiKeyDraft}
                  onChange={(e) => {
                    setApiKeyDraft(e.target.value);
                    // Invalidate prior validation token whenever key text changes
                    if (validationResult) setValidationResult(null);
                  }}
                  placeholder="Paste your Sarvam AI API key (e.g. sk_...)"
                  className="h-10 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] pl-3 pr-10 font-mono text-xs text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2.5 rounded-md p-1 text-[color:var(--bjork-text-muted)] hover:text-[color:var(--bjork-text)]"
                >
                  {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-[color:var(--bjork-text-muted)]">
                  Never stored in browser storage, cookies, or logs.
                </span>
                <button
                  type="button"
                  disabled={validating || apiKeyDraft.trim().length < 10}
                  onClick={() => void handleValidateKey()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3.5 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-40"
                >
                  {validating ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="size-3.5 text-[color:var(--blk-accent-ink)]" />
                  )}
                  <span>{validating ? 'Validating Live…' : 'Validate Key'}</span>
                </button>
              </div>
            </div>

            {/* Live Validation Result Card */}
            {validationResult && (
              <div
                role="status"
                className="rounded-xl border p-3.5 text-xs space-y-1.5"
                style={
                  validationResult.valid
                    ? {
                        background: 'var(--blk-success-soft)',
                        color: 'var(--blk-success)',
                        borderColor: 'var(--blk-success)',
                      }
                    : {
                        background: 'var(--blk-error-soft)',
                        color: 'var(--blk-error)',
                        borderColor: 'var(--blk-error)',
                      }
                }
              >
                <p className="flex items-center gap-1.5 font-semibold">
                  {validationResult.valid ? (
                    <CheckCircle2 className="size-4 shrink-0" />
                  ) : (
                    <XCircle className="size-4 shrink-0" />
                  )}
                  <span>
                    {validationResult.valid
                      ? `Key Validated (${validationResult.maskedKey})`
                      : `Validation Failed${validationResult.errorCategory ? ` · ${validationResult.errorCategory}` : ''}`}
                  </span>
                </p>
                <p>{validationResult.message}</p>
                <div className="flex flex-wrap gap-2 pt-0.5 font-mono text-[10.5px]">
                  <span>LLM: {validationResult.llmAvailable ? `OK (${validationResult.llmLatencyMs}ms)` : 'FAILED'}</span>
                  <span>·</span>
                  <span>TTS: {validationResult.ttsAvailable ? `OK (${validationResult.ttsLatencyMs}ms)` : 'FAILED'}</span>
                </div>
              </div>
            )}

            {/* Step 2: Administrator Reauthentication (only highlighted once key validates) */}
            <div
              className={`space-y-2.5 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5 transition-opacity ${
                validationResult?.valid ? 'opacity-100' : 'opacity-55'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--bjork-text)]">
                  <Lock className="size-3.5 text-[color:var(--blk-accent-ink)]" />
                  <span>Administrator Reauthentication</span>
                </p>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setReauthMode('password')}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                      reauthMode === 'password'
                        ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                        : 'text-[color:var(--bjork-text-muted)]'
                    }`}
                  >
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setReauthMode('totp')}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                      reauthMode === 'totp'
                        ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                        : 'text-[color:var(--bjork-text-muted)]'
                    }`}
                  >
                    Authenticator Code
                  </button>
                </div>
              </div>

              {reauthMode === 'password' ? (
                <input
                  type="password"
                  autoComplete="current-password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter your Administrator password to confirm"
                  className="h-9 w-full rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
                />
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={reauthTotp}
                  onChange={(e) => setReauthTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit TOTP authenticator code"
                  className="h-9 w-full rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 font-mono text-xs tracking-widest text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={clearReplaceModal}
                className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmitActivate}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
              >
                {activating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-3.5" />
                )}
                <span>{activating ? 'Activating…' : 'Save & Activate'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REAUTHENTICATION MODAL FOR DEACTIVATE / ENABLE / ROLLBACK */}
      {actionModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm AI Provider Configuration Change"
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleConfirmActionModal}
            autoComplete="off"
            className="w-full max-w-md space-y-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl"
          >
            <div>
              <h3 className="text-base font-semibold text-[color:var(--bjork-text)]">
                {actionModal.kind === 'deactivate'
                  ? `Deactivate ${actionModal.provider.displayName}?`
                  : actionModal.kind === 'enable'
                    ? `Activate ${actionModal.provider.displayName}?`
                    : `Roll Back to v${actionModal.version.version} (${actionModal.version.maskedKey})?`}
              </h3>
              <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                {actionModal.kind === 'deactivate'
                  ? 'TTS, Voice Mode STT, and Sarvam LLM calls will pause immediately until reactivated.'
                  : actionModal.kind === 'enable'
                    ? 'The stored key will be live-validated against Sarvam before re-enabling.'
                    : 'The historical key will be decrypted server-side, live-validated against Sarvam, and atomically activated if healthy.'}
              </p>
            </div>

            {actionModal.kind === 'deactivate' && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Reason (optional, recorded to audit log)
                </span>
                <input
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="e.g. Scheduled key rotation or maintenance"
                  className="h-9 w-full rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                />
              </label>
            )}

            <div className="space-y-2 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[color:var(--bjork-text)]">
                  Administrator Reauthentication
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setActionReauthMode('password')}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                      actionReauthMode === 'password'
                        ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                        : 'text-[color:var(--bjork-text-muted)]'
                    }`}
                  >
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionReauthMode('totp')}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                      actionReauthMode === 'totp'
                        ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                        : 'text-[color:var(--bjork-text-muted)]'
                    }`}
                  >
                    TOTP
                  </button>
                </div>
              </div>

              {actionReauthMode === 'password' ? (
                <input
                  type="password"
                  autoComplete="current-password"
                  value={actionPassword}
                  onChange={(e) => setActionPassword(e.target.value)}
                  placeholder="Enter your Administrator password"
                  className="h-9 w-full rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                />
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={actionTotp}
                  onChange={(e) => setActionTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit authenticator code"
                  className="h-9 w-full rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 font-mono text-xs tracking-widest text-[color:var(--bjork-text)] outline-none"
                />
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={clearActionModal}
                className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmitAction}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 ${
                  actionModal.kind === 'deactivate'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {actionBusy && <Loader2 className="size-3.5 animate-spin" />}
                <span>
                  {actionModal.kind === 'deactivate'
                    ? 'Confirm Deactivate'
                    : actionModal.kind === 'enable'
                      ? 'Validate & Activate'
                      : `Rollback to v${actionModal.version.version}`}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

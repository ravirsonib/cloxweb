import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Modal, Notice } from '@/components/ui';
import { getErrorDetail, requestStepUpOtp, verifyStepUpOtp } from '@/lib/api';
import { registerStepUpHandler } from '@/lib/step-up-bridge';

/**
 * Shared Super Admin Step-Up OTP challenge modal (QA-SEC-05).
 * Mounted once in AppProviders; automatically invoked by the Axios interceptor
 * whenever a protected financial/governance mutation returns 403 STEP_UP_REQUIRED.
 */
export function StepUpOtpModal() {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState('');
  const [debugCode, setDebugCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resolverRef = useRef<((token: string | null) => void) | null>(null);

  const sendCode = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await requestStepUpOtp();
      setDebugCode(res.debugCode ?? null);
    } catch (err) {
      setError(getErrorDetail(err));
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    return registerStepUpHandler(() => {
      return new Promise<string | null>((resolve) => {
        resolverRef.current = resolve;
        setCode('');
        setDebugCode(null);
        setError(null);
        setOpen(true);
        void sendCode();
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClose = () => {
    setOpen(false);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(null);
  };

  const handleVerify = async () => {
    const trimmed = code.trim();
    if (!/^\d{4,8}$/.test(trimmed)) {
      setError(
        t('stepUp.invalidCodeFormat', {
          defaultValue: 'Enter the 6-digit verification code sent to your admin email.',
        }),
      );
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const res = await verifyStepUpOtp(trimmed);
      setOpen(false);
      const resolve = resolverRef.current;
      resolverRef.current = null;
      resolve?.(res.stepUpToken);
    } catch (err) {
      setError(getErrorDetail(err));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={verifying}
      title={t('stepUp.title', { defaultValue: 'Admin Security Verification (Step-Up OTP)' })}
      description={t('stepUp.description', {
        defaultValue:
          'This sensitive financial or governance action requires a fresh one-time code sent to your Super Admin email.',
      })}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={sending || verifying}
            onClick={() => void sendCode()}
          >
            {sending
              ? t('loading')
              : t('stepUp.resend', { defaultValue: 'Resend code' })}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" disabled={verifying} onClick={handleClose}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={verifying || code.trim().length < 4}
              onClick={() => void handleVerify()}
            >
              {verifying
                ? t('loading')
                : t('stepUp.verifyAndContinue', { defaultValue: 'Verify & continue' })}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {debugCode ? (
          <Notice tone="info">
            {t('stepUp.devOtp', {
              defaultValue: 'Dev OTP: {{code}}',
              code: debugCode,
            })}
          </Notice>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field label={t('stepUp.codeLabel', { defaultValue: '6-digit verification code' })}>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && code.trim().length >= 4 && !verifying) {
                void handleVerify();
              }
            }}
            placeholder="123456"
            className="clox-input font-mono tracking-widest"
          />
        </Field>
      </div>
    </Modal>
  );
}

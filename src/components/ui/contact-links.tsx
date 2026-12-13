import { forwardRef, useState, type AnchorHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Mail, Phone } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Mask a phone number for privacy on UI displays (e.g. "0412 345 678" -> "04•• ••• 678",
 * "+61 412 345 678" -> "+61 4•• ••• 678"). Keeps prefix and last 3 digits recognizable
 * while hiding the full number until explicitly revealed.
 */
export function maskPhoneNumber(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length <= 4) {
    return '•'.repeat(Math.max(1, digits.length - 1)) + digits.slice(-1);
  }
  // Australian +61 format (e.g. +61412345678 -> +61 4•• ••• 678)
  if (cleaned.startsWith('+61') && digits.length >= 11) {
    const local = digits.slice(2);
    return `+61 ${local[0]}•• ••• ${local.slice(-3)}`;
  }
  // Australian 10-digit mobile/landline (e.g. 0412345678 -> 04•• ••• 678)
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 2)}•• ••• ${digits.slice(-3)}`;
  }
  // Generic fallback: preserve first 2 and last 3 digits
  const prefix = cleaned.startsWith('+') ? `+${digits.slice(0, 2)}` : digits.slice(0, 2);
  const middleLen = Math.max(3, digits.length - 5);
  return `${prefix} ${'•'.repeat(middleLen)} ${digits.slice(-3)}`;
}

export interface PhoneLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  phone?: string | null;
  /** Whether to show the phone icon. Defaults to true. */
  showIcon?: boolean;
  /** Fallback string when phone is not provided. Defaults to '—'. */
  fallback?: string;
  /** Display as a badge chip (pill). */
  badge?: boolean;
  /** Mask the phone number by default for UI privacy. Defaults to true. */
  masked?: boolean;
  /** Allow authorised viewer to toggle Show / Hide when masked. Defaults to true. */
  allowReveal?: boolean;
}

/**
 * Standardized phone display & tap-to-call link.
 * Masked by default (`04•• ••• 678`, no `tel:` href or raw `title`) with an optional
 * Show/Hide eye toggle for authorised roles.
 */
export const PhoneLink = forwardRef<HTMLAnchorElement, PhoneLinkProps>(
  function PhoneLink(
    {
      phone,
      showIcon = true,
      fallback = '—',
      badge = false,
      masked = true,
      allowReveal = true,
      className,
      onClick,
      ...props
    },
    ref,
  ) {
    const { t } = useTranslation();
    const [revealed, setRevealed] = useState(false);

    if (!phone || !phone.trim()) {
      return <span className={cn('text-clox-mute text-xs', className)}>{fallback}</span>;
    }

    const cleanPhone = phone.trim();
    const isMasked = masked && !revealed;

    const baseClasses = cn(
      'inline-flex items-center gap-1.5 font-mono text-xs text-clox-ink shrink-0',
      badge &&
        'rounded-full border border-clox-border-soft bg-clox-surface-alt px-2.5 py-1 font-medium',
      className,
    );

    if (isMasked) {
      return (
        <span className={baseClasses}>
          {showIcon ? (
            <Phone className={cn('h-3.5 w-3.5 text-clox-orange shrink-0', badge && 'h-3 w-3')} />
          ) : null}
          <span>{maskPhoneNumber(cleanPhone)}</span>
          {allowReveal ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setRevealed(true);
              }}
              className="ml-0.5 inline-flex items-center rounded p-0.5 text-clox-mute hover:bg-clox-surface-alt hover:text-clox-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-clox-orange"
              aria-label={t('phoneMask.show', { defaultValue: 'Show phone number' })}
              title={t('phoneMask.show', { defaultValue: 'Show phone number' })}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </span>
      );
    }

    return (
      <span className={cn('inline-flex items-center gap-1 shrink-0', badge && 'gap-1.5')}>
        <a
          ref={ref}
          href={`tel:${cleanPhone}`}
          onClick={onClick}
          className={cn(
            baseClasses,
            'hover:text-clox-orange hover:underline transition-colors',
            badge && 'hover:border-clox-orange hover:no-underline',
          )}
          title={cleanPhone}
          {...props}
        >
          {showIcon ? (
            <Phone className={cn('h-3.5 w-3.5 text-clox-orange shrink-0', badge && 'h-3 w-3')} />
          ) : null}
          <span>{cleanPhone}</span>
        </a>
        {masked && allowReveal ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setRevealed(false);
            }}
            className="inline-flex items-center rounded p-0.5 text-clox-mute hover:bg-clox-surface-alt hover:text-clox-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-clox-orange"
            aria-label={t('phoneMask.hide', { defaultValue: 'Hide phone number' })}
            title={t('phoneMask.hide', { defaultValue: 'Hide phone number' })}
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </span>
    );
  },
);

export interface EmailLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  email?: string | null;
  /** Whether to show the mail icon. Defaults to true. */
  showIcon?: boolean;
  /** Fallback string when email is not provided. Defaults to '—'. */
  fallback?: string;
  /** Display as a badge chip (pill). */
  badge?: boolean;
  /** Optional max width for truncation. */
  maxWidthClassName?: string;
}

/**
 * Standardized mailto link.
 * Renders a clickable `mailto:${email}` link with an icon, truncation, and hover states.
 */
export const EmailLink = forwardRef<HTMLAnchorElement, EmailLinkProps>(
  function EmailLink(
    {
      email,
      showIcon = true,
      fallback = '—',
      badge = false,
      maxWidthClassName,
      className,
      ...props
    },
    ref,
  ) {
    if (!email || !email.trim()) {
      return <span className={cn('text-clox-mute text-xs', className)}>{fallback}</span>;
    }

    const cleanEmail = email.trim();

    return (
      <a
        ref={ref}
        href={`mailto:${cleanEmail}`}
        className={cn(
          'inline-flex items-center gap-1.5 text-xs text-clox-ink hover:text-clox-orange hover:underline transition-colors min-w-0',
          badge &&
            'rounded-full border border-clox-border-soft bg-clox-surface-alt px-2.5 py-1 font-medium hover:border-clox-orange hover:no-underline',
          className,
        )}
        title={cleanEmail}
        {...props}
      >
        {showIcon ? (
          <Mail className={cn('h-3.5 w-3.5 text-clox-orange shrink-0', badge && 'h-3 w-3')} />
        ) : null}
        <span className={cn('truncate', maxWidthClassName)}>{cleanEmail}</span>
      </a>
    );
  },
);

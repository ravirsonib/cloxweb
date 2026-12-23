import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/cn';

export type RefCodeBadgeProps = {
  /** Human-readable CLOX reference code (e.g. JOB-26-00481, SND-00142, DRV-00315). */
  code?: string | null;
  /** Optional fallback UUID if refCode is not yet populated. */
  fallbackId?: string | null;
  /** Optional prefix label, e.g. "Ref". */
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
};

/**
 * Shared monospace pill for CLOX readable Reference Codes (`refCode`) with 1-click copy.
 * Cab & Ops theme-safe (`data-theme="cab|ops"`).
 */
export function RefCodeBadge({
  code,
  fallbackId,
  label,
  size = 'xs',
  className,
}: RefCodeBadgeProps) {
  const [copied, setCopied] = useState(false);
  const display = code?.trim() || (fallbackId ? `${fallbackId.slice(0, 8)}…` : null);
  const copyValue = code?.trim() || fallbackId || '';

  if (!display) return null;

  async function handleCopy(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!copyValue || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(copyValue);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied — ignore silently.
    }
  }

  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      title={copied ? 'Copied!' : `Copy ${copyValue}`}
      className={cn(
        'inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-clox-border bg-clox-surface-alt/80 font-mono font-semibold tracking-tight text-clox-ink transition hover:border-clox-orange hover:text-clox-orange focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clox-orange',
        size === 'xs' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs',
        className,
      )}
    >
      {label ? <span className="font-sans font-normal text-clox-mute">{label}</span> : null}
      <span>{display}</span>
      {copied ? (
        <Check className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden />
      ) : (
        <Copy className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
      )}
    </button>
  );
}

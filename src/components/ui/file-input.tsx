import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

type FileInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** Controlled selected filename (optional; otherwise derived from last change). */
  fileName?: string | null;
  /** Optional override for the empty-state primary dropzone CTA text. */
  actionLabel?: ReactNode;
  /** Optional override for the empty-state sub-hint inside the dropzone. */
  actionHint?: ReactNode;
};

export const FileInput = forwardRef<HTMLInputElement, FileInputProps>(function FileInput(
  {
    label,
    hint,
    error,
    required,
    fileName,
    actionLabel,
    actionHint,
    className,
    id,
    disabled,
    onChange,
    accept,
    capture,
    ...props
  },
  ref,
) {
  const { t } = useTranslation('common');
  const autoId = useId();
  const inputId = id ?? autoId;
  const innerRef = useRef<HTMLInputElement | null>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);
  const [localName, setLocalName] = useState<string | null>(null);
  const displayName = fileName !== undefined ? fileName : localName;

  useEffect(() => {
    // Allow re-selecting the same file after the parent clears fileName.
    if (fileName === null && innerRef.current) {
      innerRef.current.value = '';
      setLocalName(null);
    }
  }, [fileName]);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0]?.name ?? null;
    setLocalName(next);
    onChange?.(event);
  }

  return (
    <div className={cn('clox-file-field mb-4', className)}>
      {label ? (
        <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
          <label htmlFor={inputId}>{label}</label>
          {required ? <span className="ml-0.5 text-[var(--status-danger)]">*</span> : null}
        </span>
      ) : null}
      {hint ? <p className="mb-2 text-xs text-clox-faint">{hint}</p> : null}
      <div
        className={cn(
          'clox-file-drop',
          disabled && 'clox-file-drop-disabled',
          error && 'clox-file-drop-error',
        )}
      >
        {/* Full-area hit target — more reliable than sr-only + label on mobile */}
        <input
          ref={innerRef}
          id={inputId}
          type="file"
          accept={accept}
          capture={capture}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          className="clox-file-drop-input"
          onChange={handleChange}
          {...props}
        />
        <span className="clox-file-drop-icon" aria-hidden>
          <Upload className="h-5 w-5" strokeWidth={2} />
        </span>
        <span className="clox-file-drop-text">
          {displayName ? displayName : (actionLabel ?? t('fileInput.choose'))}
        </span>
        {displayName ? (
          <span className="clox-file-drop-hint">{t('fileInput.replace')}</span>
        ) : (
          <span className="clox-file-drop-hint">{actionHint ?? t('fileInput.hint')}</span>
        )}
      </div>
      {error ? (
        <p className="mt-1.5 text-[12px] font-medium text-[var(--status-danger)]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, X } from 'lucide-react';
import { searchAuLocalities, type AuLocality } from '@/lib/api';

export function formatAuLocalityLabel(
  suburb?: string | null,
  state?: string | null,
  postcode?: string | null,
): string {
  const s = suburb?.trim() ?? '';
  const st = state?.trim().toUpperCase() ?? '';
  const pc = postcode?.trim() ?? '';
  if (!s) return '';
  if (st && pc) return `${s}, ${st} ${pc}`;
  if (st) return `${s}, ${st}`;
  if (pc) return `${s} ${pc}`;
  return s;
}

type Props = {
  state?: string;
  /** Optional set of active AU state codes (e.g. from regionsMeta). Filters out inactive states. */
  allowedStates?: Set<string> | null;
  placeholder?: string;
  /** Currently selected locality label (e.g. "Kippax, ACT 2615") so the picker retains & displays it. */
  selectedLabel?: string;
  onSelect: (locality: AuLocality) => void;
};

/**
 * Lightweight Australian suburb/postcode quick-search backed by the self-hosted
 * AU locality index (`/geolocation/localities`). Selecting a result populates
 * suburb, state, postcode, and accurate locality coordinates in one click, and
 * retains the selected locality in the field for reference.
 */
export function AuLocalityPicker({
  state,
  allowedStates,
  placeholder,
  selectedLabel,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const listboxId = useId();
  const normalizedSelected = selectedLabel?.trim() ?? '';
  const [query, setQuery] = useState(normalizedSelected);
  const [isShowingSelected, setIsShowingSelected] = useState(Boolean(normalizedSelected));
  const [results, setResults] = useState<AuLocality[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSyncedLabelRef = useRef(normalizedSelected);

  useEffect(() => {
    if (normalizedSelected !== lastSyncedLabelRef.current) {
      lastSyncedLabelRef.current = normalizedSelected;
      setQuery(normalizedSelected);
      setIsShowingSelected(Boolean(normalizedSelected));
      setResults([]);
      setOpen(false);
    }
  }, [normalizedSelected]);

  useEffect(() => {
    if (isShowingSelected) {
      setResults([]);
      setLoading(false);
      setLoadError(false);
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      setResults([]);
      setLoading(false);
      setLoadError(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    const timer = window.setTimeout(() => {
      searchAuLocalities({
        q: trimmed,
        preferState: state?.trim() || undefined,
        limit: 8,
      })
        .then((items) => {
          if (cancelled) return;
          const filtered =
            allowedStates && allowedStates.size > 0
              ? items.filter((it) => allowedStates.has(it.state.trim().toUpperCase()))
              : items;
          setResults(filtered);
          setActiveIndex(0);
          setOpen(true);
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setLoadError(true);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, isShowingSelected, state, allowedStates]);

  function selectLocality(item: AuLocality) {
    const formatted = formatAuLocalityLabel(item.suburb, item.state, item.postcode);
    lastSyncedLabelRef.current = formatted;
    setIsShowingSelected(true);
    setQuery(formatted);
    setResults([]);
    setOpen(false);
    onSelect(item);
  }

  function handleClear() {
    setIsShowingSelected(false);
    setQuery('');
    setResults([]);
    setOpen(false);
    inputRef.current?.focus();
  }

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative mb-2">
      <div className="relative">
        <MapPin
          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-clox-mute"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="text"
          name="au-locality-quickfill"
          role="combobox"
          aria-expanded={open && !isShowingSelected && query.trim().length >= 1}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && results[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          autoComplete="nope"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setIsShowingSelected(false);
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            if (isShowingSelected) {
              e.currentTarget.select();
            } else if (results.length > 0) {
              setOpen(true);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
            } else if (e.key === 'ArrowDown' && results.length > 0) {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((prev) => (prev + 1) % results.length);
            } else if (e.key === 'ArrowUp' && results.length > 0) {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (open && results[activeIndex]) {
                selectLocality(results[activeIndex]!);
              }
            } else if (e.key === 'Tab') {
              setOpen(false);
            }
          }}
          placeholder={
            placeholder ??
            t('localityPicker.placeholder', {
              defaultValue: 'Quick-fill suburb or postcode (e.g. Mildura or 3500)…',
            })
          }
          className="w-full rounded-clox-sm border border-clox-border bg-clox-surface py-1.5 pl-8 pr-8 text-base sm:text-xs text-clox-ink placeholder:text-clox-faint focus:border-clox-orange focus:outline-none"
        />
        {query.length > 0 ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label={t('localityPicker.clear', { defaultValue: 'Clear locality search' })}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-clox-mute hover:bg-clox-surface-alt hover:text-clox-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {open && !isShowingSelected && query.trim().length >= 1 ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-clox-sm border border-clox-border bg-clox-surface shadow-clox-2"
        >
          {loading ? (
            <div className="px-3 py-2 text-xs text-clox-mute">
              {t('localityPicker.searching', { defaultValue: 'Searching AU localities…' })}
            </div>
          ) : loadError ? (
            <div className="px-3 py-2 text-xs text-red-600">
              {t('localityPicker.loadError', {
                defaultValue:
                  'Could not load suburbs right now. Enter suburb and postcode manually below.',
              })}
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-clox-mute">
              {t('localityPicker.empty', { defaultValue: 'No matching suburb or postcode.' })}
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={`${item.postcode}-${item.suburb}-${item.state}`}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectLocality(item)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs text-clox-ink hover:bg-clox-orange/10 ${
                  idx === activeIndex ? 'bg-clox-orange/10' : ''
                }`}
              >
                <span className="font-medium">{item.suburb}</span>
                <span className="font-mono text-[11px] text-clox-mute">
                  {item.state} {item.postcode}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

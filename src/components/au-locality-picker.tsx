import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { searchAuLocalities, type AuLocality } from '@/lib/api';

type Props = {
  state?: string;
  placeholder?: string;
  onSelect: (locality: AuLocality) => void;
};

/**
 * Lightweight Australian suburb/postcode quick-search backed by the self-hosted
 * AU locality index (`/geolocation/localities`). Selecting a result populates
 * suburb, state, postcode, and accurate locality coordinates in one click.
 */
export function AuLocalityPicker({ state, placeholder, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AuLocality[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      setResults([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchAuLocalities({
        q: trimmed,
        preferState: state?.trim() || undefined,
        limit: 8,
      })
        .then((items) => {
          if (cancelled) return;
          setResults(items);
          setOpen(true);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, state]);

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
          type="search"
          name="au-locality-quickfill"
          autoComplete="new-password"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          placeholder={placeholder ?? 'Quick-fill suburb or postcode (e.g. Mildura or 3500)…'}
          className="w-full rounded-clox-sm border border-clox-border bg-clox-surface py-1.5 pl-8 pr-3 text-xs text-clox-ink placeholder:text-clox-faint focus:border-clox-orange focus:outline-none"
        />
      </div>
      {open && query.trim().length >= 1 ? (
        <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-clox-sm border border-clox-border bg-clox-surface shadow-clox-2">
          {loading ? (
            <div className="px-3 py-2 text-xs text-clox-mute">Searching AU localities…</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-clox-mute">No matching suburb or postcode.</div>
          ) : (
            results.map((item) => (
              <button
                key={`${item.postcode}-${item.suburb}-${item.state}`}
                type="button"
                onClick={() => {
                  onSelect(item);
                  setQuery('');
                  setResults([]);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-clox-ink hover:bg-clox-orange/10"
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

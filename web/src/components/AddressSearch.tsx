import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { AddressSuggestion, LatLng } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

const MIN_LENGTH = 3;
const DEBOUNCE_MS = 250;

/**
 * A search box that suggests addresses while typing (when the server has address search).
 * Choosing one hands it to `onSelect`; the address fields stay editable for corrections.
 */
export function AddressSearch({
  onSelect,
  near,
}: {
  onSelect: (s: AddressSuggestion) => void;
  near?: LatLng | null;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const status = useQuery({
    queryKey: ['geocoding', 'status'],
    queryFn: () => api.get<{ available: boolean }>('/geocoding/status'),
    staleTime: Infinity,
  });
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const enabled = !!status.data?.available && query.length >= MIN_LENGTH;
  const results = useQuery({
    queryKey: ['geocoding', 'search', query, locale, near?.lat, near?.lng],
    queryFn: () =>
      api.get<AddressSuggestion[]>('/geocoding/search', {
        q: query,
        lang: locale,
        ...(near && { lat: near.lat, lng: near.lng }),
      }),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    retry: false,
  });

  if (!status.data?.available) return null;
  const suggestions = enabled ? (results.data ?? []) : [];
  const expanded =
    open && enabled && (suggestions.length > 0 || results.isFetched);
  const down =
    results.error instanceof ApiError && results.error.status === 503;

  const choose = (s: AddressSuggestion) => {
    onSelect(s);
    setText(s.label);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="field address-search">
      <label className="field-label" htmlFor={`${id}-input`}>
        {t('address.search')}
      </label>
      <div className="combo">
        <input
          id={`${id}-input`}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={`${id}-list`}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          autoComplete="off"
          placeholder={t('address.searchPlaceholder')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && suggestions.length) {
              e.preventDefault();
              setOpen(true);
              setActive((a) => (a + 1) % suggestions.length);
            } else if (e.key === 'ArrowUp' && suggestions.length) {
              e.preventDefault();
              setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1));
            } else if (e.key === 'Enter' && expanded) {
              // Never submits the form from here: Enter picks a suggestion.
              e.preventDefault();
              const pick = suggestions[active >= 0 ? active : 0];
              if (pick) choose(pick);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {expanded && (
          <ul
            className="suggestions"
            role="listbox"
            id={`${id}-list`}
            aria-label={t('address.search')}
          >
            {suggestions.map((s, i) => (
              <li
                key={s.label}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : undefined}
                // mousedown, not click: it comes before the input loses focus and closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(s);
                }}
              >
                {s.label}
              </li>
            ))}
            {suggestions.length === 0 && !down && (
              <li className="muted">{t('address.searchNone')}</li>
            )}
          </ul>
        )}
      </div>
      <span className="field-hint">
        {down ? t('address.searchDown') : t('address.searchHint')}
      </span>
    </div>
  );
}

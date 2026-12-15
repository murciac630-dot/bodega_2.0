import React, { useEffect, useState } from 'react';
import { formatQuantity, parseQuantityInput } from '../utils';

export default function DecimalQtyInput({
  value,
  onChange,
  onZeroOrEmpty,
  className = '',
  ariaLabel = 'Cantidad del producto'
}) {
  const [draft, setDraft] = useState(() => formatQuantity(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatQuantity(value));
    }
  }, [value, focused]);

  const handleInputChange = (event) => {
    const raw = event.target.value;
    // Allow digits, dot or comma while typing decimals (e.g. "0.", "0,5", "1.25")
    if (raw !== '' && !/^\d*[.,]?\d*$/.test(raw)) return;
    setDraft(raw);

    const parsed = parseQuantityInput(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      const accepted = onChange(parsed);
      if (accepted === false) {
        setDraft(formatQuantity(value));
      }
    }
  };

  const commitDraft = () => {
    setFocused(false);
    const trimmed = draft.trim();
    if (!trimmed) {
      if (onZeroOrEmpty) {
        const handled = onZeroOrEmpty();
        if (handled === false) {
          setDraft(formatQuantity(value));
        }
      } else {
        setDraft(formatQuantity(value));
      }
      return;
    }

    const parsedZeroAllowed = parseQuantityInput(trimmed, { allowZero: true });
    if (Number.isFinite(parsedZeroAllowed) && parsedZeroAllowed === 0) {
      if (onZeroOrEmpty) {
        const handled = onZeroOrEmpty();
        if (handled === false) {
          setDraft(formatQuantity(value));
        }
      } else {
        setDraft(formatQuantity(value));
      }
      return;
    }

    const parsed = parseQuantityInput(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(formatQuantity(value));
      return;
    }

    const accepted = onChange(parsed);
    if (accepted === false) {
      setDraft(formatQuantity(value));
    } else {
      setDraft(formatQuantity(parsed));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.target.select();
      }}
      onChange={handleInputChange}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(formatQuantity(value));
          setFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}

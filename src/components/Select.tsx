import React, { useEffect, useRef, useState } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  icon?: string;
}

interface SelectProps {
  value: string;
  options: ReadonlyArray<SelectOption>;
  onChange: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
  mono?: boolean;
  align?: 'left' | 'right';
  ariaLabel?: string;
  placeholder?: string;
}

export function Select({
  value,
  options,
  onChange,
  disabled = false,
  compact = false,
  mono = false,
  align = 'left',
  ariaLabel,
  placeholder = 'Select…',
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  function toggleOpen() {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      }
      return next;
    });
  }

  function selectValue(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleOpen();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % Math.max(1, options.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        prev <= 0 ? Math.max(0, options.length - 1) : prev - 1,
      );
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const target = options[highlightedIndex];
      if (target) {
        selectValue(target.value);
      }
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className={`sb-select${compact ? ' sb-select--compact' : ''}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        className={`sb-select-trigger${open ? ' sb-select-trigger--open' : ''}${
          mono ? ' sb-select--mono' : ''
        }`}
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
      >
        <span className="sb-select-value">
          {selectedOption?.icon && (
            <i className={`${selectedOption.icon} icon icon--sm`} aria-hidden="true" />
          )}
          <span className="sb-select-text">{selectedOption?.label ?? placeholder}</span>
        </span>
        <i
          className={`ri-arrow-down-s-line icon icon--sm sb-select-chevron${
            open ? ' sb-select-chevron--open' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <ul
          className={`sb-select-menu${mono ? ' sb-select--mono' : ''}${
            align === 'right' ? ' sb-select-menu--right' : ''
          }`}
          role="listbox"
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isHighlighted = index === highlightedIndex;
            return (
              <li
                key={option.value}
                role="option"
                aria-selected={isSelected}
                className={`sb-select-option${
                  isSelected ? ' sb-select-option--selected' : ''
                }${isHighlighted ? ' sb-select-option--active' : ''}`}
                onMouseEnter={() => setHighlightedIndex(index)}
                onClick={() => selectValue(option.value)}
              >
                <span className="sb-select-option-label">
                  {option.icon && (
                    <i className={`${option.icon} icon icon--sm`} aria-hidden="true" />
                  )}
                  <span>{option.label}</span>
                </span>
                {isSelected && (
                  <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

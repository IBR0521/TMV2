"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "./cn";

/**
 * An address field that suggests places as you type.
 *
 * It looks and behaves like `Input` until there is something to suggest; then
 * a list opens under it, the same surface and hairline border as a Panel. Up
 * and down move through it, Enter picks, Escape closes. Picking puts the
 * address in the field and hands the whole choice — coordinates included — to
 * the screen, which is what lets a warehouse the Census cannot find land on
 * the map anyway.
 *
 * The kit does not fetch: the screen passes `suggest`, so where suggestions
 * come from stays out of the design system.
 */
export type AddressSuggestion = {
  label: string;
  address: string;
};

const control =
  "w-full h-9.5 px-3 rounded-md bg-surface border border-border-input text-14 text-text placeholder:text-text-muted outline-none focus:border-primary";

export function AddressInput<T extends AddressSuggestion>({
  value,
  onChange,
  onChoose,
  suggest,
  placeholder,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (text: string) => void;
  onChoose: (choice: T) => void;
  suggest: (text: string, signal: AbortSignal) => Promise<T[]>;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const listId = useId();
  const [options, setOptions] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /** Only search for what the person typed, not for a pick being written back. */
  const typed = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!typed.current) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void suggest(value, controller.signal).then((found) => {
        if (controller.signal.aborted) return;
        setOptions(found);
        setActive(-1);
        // Only while the field still has the cursor: an answer that comes back
        // after somebody has moved on must not open over the next field.
        setOpen(found.length > 0 && document.activeElement === field.current);
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, suggest]);

  function choose(choice: T) {
    typed.current = false;
    onChange(choice.address);
    onChoose(choice);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open || options.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((at) => (at + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((at) => (at <= 0 ? options.length - 1 : at - 1));
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      const picked = options[active];
      if (picked !== undefined) choose(picked);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <span className="relative block">
      <input
        ref={field}
        value={value}
        onChange={(event) => {
          typed.current = true;
          onChange(event.target.value);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setOpen(options.length > 0)}
        onBlur={() => setOpen(false)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={control}
      />
      {open ? (
        <span
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-20 flex flex-col rounded-md border border-border bg-surface py-1"
        >
          {options.map((option, index) => (
            <span
              key={`${option.label}|${option.address}`}
              role="option"
              aria-selected={index === active}
              // Mouse down, not click: a click lands after the field's blur
              // has already closed the list.
              onMouseDown={(event) => {
                event.preventDefault();
                choose(option);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn(
                "flex flex-col gap-0.5 px-3 py-2 cursor-pointer",
                index === active && "bg-selected",
              )}
            >
              <span className="text-14 text-text">{option.label}</span>
              {option.address !== option.label ? (
                <span className="text-12 text-text-muted">{option.address}</span>
              ) : null}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { Search, X, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { UserAvatar } from "./UserAvatar";
import { TOKENS } from "../../constants";
import { NamePickerProps, MultiProps, SingleProps } from "../../types";
import { useUsers } from "../../hooks/useUsers";

/** The most the list of names is tall, the gap to the input and the space kept free at the edge of the window. */
const MENU_MAX_HEIGHT = 220;
const MENU_GAP = 4;
const MENU_EDGE = 8;
const MENU_MIN_HEIGHT = 96;

/**
 * Where the list of names goes relative to its input: under it, unless it does not fit there and there is more room
 * above (a field near the bottom of the window). Never taller than the room it has (but at least `MENU_MIN_HEIGHT`).
 */
export function menuPlacement(inputTop: number, inputBottom: number, viewportHeight: number): { side: "below" | "above"; maxHeight: number } {
  const below = viewportHeight - inputBottom - MENU_GAP - MENU_EDGE;
  const above = inputTop - MENU_GAP - MENU_EDGE;
  const side = below >= MENU_MAX_HEIGHT || below >= above ? "below" : "above";
  const room = side === "below" ? below : above;
  return { side, maxHeight: Math.max(MENU_MIN_HEIGHT, Math.min(MENU_MAX_HEIGHT, room)) };
}

export function NamePicker(props: NamePickerProps) {
  const { options, placeholder = "Zoek naam…", color = "sky" } = props;
  const tk = TOKENS[color];

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  // Tapping the field lists everyone, so nobody has to type a name to find it. Picking one closes the list
  // again (it would otherwise lie over the button under the field).
  const [browsing, setBrowsing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Where the menu sits: under the input, or above it when there is not enough room below, never taller than the room it has.
  const [menuRect, setMenuRect] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null);
  const { data: users = [] } = useUsers();

  const isMulti = props.multiple === true;
  const selected = isMulti ? (props as MultiProps).value : [];
  const maxSelect = isMulti ? (props as MultiProps).maxSelect : undefined;
  const atMax = maxSelect !== undefined && selected.length >= maxSelect;

  // A single option (e.g. a member who can only act for themselves) is shown
  // straight away instead of waiting for a search that can only find one name.
  const showAll = !query.trim() && (options.length === 1 || (browsing && options.length > 0));

  const filtered = showAll
    ? options
    : query.trim()
    ? options.filter((o) => {
        const q = query.toLowerCase();
        if (o.toLowerCase().includes(q)) return true;
        const user = users.find((u) => u.name === o || u.discord_username === o || u.aliases?.includes(o));
        if (!user) return false;
        return (
          user.name.toLowerCase().includes(q) ||
          (user.discord_username ?? "").toLowerCase().includes(q) ||
          (user.aliases?.some((a) => a.toLowerCase().includes(q)) ?? false)
        );
      })
    : [];

  // ── Multi-select: close on outside pointerdown only ──────────────────────
  useEffect(() => {
    if (!isMulti || !open) return;

    function onOutside(e: PointerEvent) {
      if (containerRef.current?.contains(e.target as Node)) return;
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      setQuery("");
    }

    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [isMulti, open]);

  // ── Single-select: close on blur ─────────────────────────────────────────
  function handleBlur() {
    if (isMulti) return;
    setTimeout(() => {
      const active = document.activeElement;
      // What was typed stays: emptied, the field would show the old name again as if that was chosen.
      if (!containerRef.current?.contains(active) && !menuRef.current?.contains(active)) setOpen(false);
    }, 150);
  }

  // ── Options list: rendered in a fixed-position portal so it can't be
  // clipped by a scrolling/overflow-hidden ancestor (e.g. a Drawer or Modal
  // body) and always sits above them regardless of stacking context. ──────
  const showMenu = open && (query.trim().length > 0 || showAll);

  useLayoutEffect(() => {
    if (!showMenu) return;
    function updatePosition() {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;
      const { side, maxHeight } = menuPlacement(rect.top, rect.bottom, window.innerHeight);
      setMenuRect(
        side === "below"
          ? { top: rect.bottom + MENU_GAP, left: rect.left, width: rect.width, maxHeight }
          : { bottom: window.innerHeight - rect.top + MENU_GAP, left: rect.left, width: rect.width, maxHeight },
      );
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [showMenu]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  function handleSingleSelect(name: string) {
    (props as SingleProps).onChange(name);
    setQuery("");
    setOpen(false);
    setBrowsing(false);
  }

  function handleMultiToggle(name: string) {
    const mp = props as MultiProps;
    if (selected.includes(name)) {
      mp.onChange(selected.filter((n) => n !== name));
    } else if (!atMax) {
      mp.onChange([...selected, name]);
    }
    // Clear the query so the results list collapses (showMenu depends on a
    // non-empty query) — otherwise it stays open covering whatever sits
    // below the input (e.g. a modal's submit button) until the user taps
    // elsewhere. Restore actual keyboard focus (not just the `open` state)
    // since clicking the result button steals it away — otherwise typing a
    // new name to add another person needs an extra click on the input.
    setQuery("");
    setOpen(true);
    inputRef.current?.focus();
    // After focus(), which would turn browsing on again.
    setBrowsing(false);
  }

  function handleDeselect(name: string) {
    (props as MultiProps).onChange(selected.filter((n) => n !== name));
    // Keep list open and refocus after deselecting a chip, same reasoning as handleMultiToggle
    setOpen(true);
    inputRef.current?.focus();
  }

  const singleValue = !isMulti ? (props as SingleProps).value : "";

  // Typed and never picked: nobody is chosen. The form around it does not save until somebody is, or the field is empty.
  const unpicked = !isMulti && query.trim().length > 0;
  useEffect(() => {
    inputRef.current?.setCustomValidity(unpicked ? "Kies een naam uit de lijst." : "");
  }, [unpicked]);

  return (
    <div ref={containerRef} className="space-y-1.5">
      {/* ── Multi: selected chips + capacity bar ─────────────────────────── */}
      {isMulti && (
        <AnimatePresence>
          {selected.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden space-y-2"
            >
              <div className="flex flex-wrap gap-1.5">
                <AnimatePresence>
                  {selected.map((name) => (
                    <motion.div
                      key={name}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.13 }}
                      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tk.chip}`}
                    >
                      <UserAvatar name={name} className="h-4 w-4 text-[9px] !border-0" />
                      <span>{name}</span>
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDeselect(name);
                        }}
                        aria-label={`${name} verwijderen`}
                        className={`hit-area -mr-1 p-1 transition-colors ${tk.chipX}`}
                      >
                        <X size={12} />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>

              {maxSelect !== undefined && (
                <div className="flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-sunken">
                    <motion.div
                      className={`h-full rounded-full transition-colors ${atMax ? tk.barFull : tk.bar}`}
                      animate={{ width: `${(selected.length / maxSelect) * 100}%` }}
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  </div>
                  <span className={`shrink-0 text-xs font-bold tabular-nums ${atMax ? tk.counterFull : tk.counter}`}>
                    {atMax ? `Vol · ${selected.length}/${maxSelect}` : `${selected.length}/${maxSelect}`}
                  </span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* ── Search input ─────────────────────────────────────────────────── */}
      <div ref={wrapperRef} className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
        />
        <input
          ref={inputRef}
          className={`input-field pl-8 ${props.invalid || (unpicked && !open) ? "input-invalid" : ""}`}
          autoFocus={props.autoFocus}
          enterKeyHint="search"
          autoCorrect="off"
          placeholder={placeholder}
          aria-label={props.multiple ? undefined : props.ariaLabel}
          value={open || unpicked ? query : singleValue}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            setBrowsing(true);
            e.target.select();
          }}
          // onClick handles the case where the input is already focused (onFocus won't re-fire)
          onClick={() => { setOpen(true); setBrowsing(true); }}
          onBlur={handleBlur}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // Never the form around it: Enter (Go on a phone) picks the first name that was found.
            e.preventDefault();
            if (!query.trim()) return;
            const first = filtered.find((name) => !selected.includes(name));
            if (!first) return;
            if (isMulti) handleMultiToggle(first);
            else handleSingleSelect(first);
          }}
          autoComplete="off"
        />
      </div>

      {unpicked && !open && <p role="alert" className="field-error">Nog niemand gekozen: kies een naam uit de lijst.</p>}

      {/* ── Options list — portaled so it escapes any clipping/scrolling ancestor ── */}
      {showMenu && menuRect && createPortal(
        <div
          ref={menuRef}
          style={{ position: "fixed", top: menuRect.top, bottom: menuRect.bottom, left: menuRect.left, width: menuRect.width, maxHeight: menuRect.maxHeight }}
          className="z-[300] overflow-y-auto overscroll-contain rounded-xl border-1.5 border-line divide-y divide-line bg-surface shadow-xl"
        >
          {filtered.length === 0 ? (
            <p className="px-4 py-4 text-center text-xs text-ink-3">
              Geen resultaten voor &ldquo;{query}&rdquo;
            </p>
          ) : (
            filtered.map((name) => {
              const isSelected = isMulti && selected.includes(name);
              const isDisabled = isMulti && atMax && !isSelected;

              return (
                <button
                  key={name}
                  type="button"
                  // Use onClick instead of onPointerDown so:
                  // 1. Scroll gestures on the list don't trigger accidental selection
                  // 2. No e.preventDefault() that could interfere with the outside-click detector
                  onClick={() => {
                    if (isMulti) handleMultiToggle(name);
                    else handleSingleSelect(name);
                  }}
                  disabled={isDisabled}
                  className={`flex w-full items-center gap-3 px-3 py-3 text-left transition-colors min-h-[48px] ${
                    isSelected
                      ? tk.activeRow
                      : isDisabled
                        ? "cursor-not-allowed opacity-35"
                        : "hover:bg-sunken active:bg-sunken"
                  }`}
                >
                  <UserAvatar name={name} className="h-7 w-7 text-xs" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-ink">
                      {name}
                    </span>
                    {(() => {
                      const q = query.toLowerCase();
                      const user = users.find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name));
                      const matchedAlias = !name.toLowerCase().includes(q)
                        ? user?.aliases?.find((a) => a.toLowerCase().includes(q))
                        : undefined;
                      return matchedAlias ? (
                        <span className="block text-[12px] text-ink-3 truncate">ook bekend als &ldquo;{matchedAlias}&rdquo;</span>
                      ) : null;
                    })()}
                    {props.note?.(name) && <span className="block truncate text-[12px] text-ink-2">{props.note(name)}</span>}
                  </span>
                  {isSelected && (
                    <Check size={16} className={`shrink-0 ${tk.check}`} />
                  )}
                  {!isMulti && singleValue === name && (
                    <span className={`h-2 w-2 shrink-0 rounded-full ${tk.dot}`} />
                  )}
                </button>
              );
            })
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}

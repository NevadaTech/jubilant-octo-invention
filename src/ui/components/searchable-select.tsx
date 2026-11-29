"use client";

import {
  forwardRef,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/ui/lib/utils";

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
}

interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  /**
   * Server-side search. When set, every keystroke is reported here and the
   * options are shown as given (the caller already filtered them), so lists
   * larger than one page stay searchable.
   */
  onSearchChange?: (search: string) => void;
  /** Trigger label for a selected value that is not among `options`. */
  selectedLabel?: string;
}

/** List height cap (Tailwind `max-h-60`) and search input height. */
const LIST_MAX_HEIGHT = 240;
const SEARCH_INPUT_HEIGHT = 44;
const GAP = 4;

const SearchableSelect = forwardRef<HTMLButtonElement, SearchableSelectProps>(
  (
    {
      options,
      value,
      onValueChange,
      placeholder = "Select...",
      searchPlaceholder = "Search...",
      emptyMessage = "No results found",
      disabled = false,
      className,
      onSearchChange,
      selectedLabel: fallbackLabel,
    },
    ref,
  ) => {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [mounted, setMounted] = useState(false);
    const [coords, setCoords] = useState({
      top: 0,
      left: 0,
      width: 0,
      openAbove: false,
      listMaxHeight: LIST_MAX_HEIGHT,
    });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const combinedRef = useCallback(
      (node: HTMLButtonElement | null) => {
        (
          triggerRef as React.MutableRefObject<HTMLButtonElement | null>
        ).current = node;
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLButtonElement | null>).current =
            node;
        }
      },
      [ref],
    );

    useEffect(() => {
      setMounted(true);
    }, []);

    const filtered = useMemo(() => {
      if (!search || onSearchChange) return options;
      const lower = search.toLowerCase();
      return options.filter(
        (o) =>
          o.label.toLowerCase().includes(lower) ||
          o.description?.toLowerCase().includes(lower),
      );
    }, [options, search, onSearchChange]);

    const selectedLabel = useMemo(
      () =>
        options.find((o) => o.value === value)?.label ??
        (value ? fallbackLabel : undefined),
      [options, value, fallbackLabel],
    );

    const handleSearchChange = (next: string) => {
      setSearch(next);
      onSearchChange?.(next);
    };

    const updateCoords = useCallback(() => {
      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const dropdownHeight = LIST_MAX_HEIGHT + SEARCH_INPUT_HEIGHT;
        const spaceBelow = window.innerHeight - rect.bottom - GAP * 2;
        const spaceAbove = rect.top - GAP * 2;
        const openAbove =
          spaceBelow < dropdownHeight && spaceAbove > spaceBelow;
        // The panel is position:fixed, so its end can never be scrolled into
        // view: shrink the list to the space left on the opening side.
        const space = openAbove ? spaceAbove : spaceBelow;
        const listMaxHeight = Math.max(
          Math.min(LIST_MAX_HEIGHT, space - SEARCH_INPUT_HEIGHT),
          0,
        );

        setCoords({
          top: openAbove ? rect.top - GAP : rect.bottom + GAP,
          left: rect.left,
          width: rect.width,
          openAbove,
          listMaxHeight,
        });
      }
    }, []);

    useLayoutEffect(() => {
      if (open) updateCoords();
    }, [open, updateCoords]);

    useEffect(() => {
      if (open) {
        const timerId = setTimeout(() => inputRef.current?.focus(), 0);
        return () => clearTimeout(timerId);
      } else {
        setSearch("");
        onSearchChange?.("");
      }
      // onSearchChange is intentionally not a dependency: only open/close
      // transitions reset the search.
    }, [open]);

    useEffect(() => {
      if (!open) return;

      const handleClickOutside = (e: MouseEvent) => {
        if (triggerRef.current?.contains(e.target as Node)) return;
        if (contentRef.current?.contains(e.target as Node)) return;
        setOpen(false);
      };

      const handleEscape = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpen(false);
      };

      const handleScroll = () => updateCoords();

      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleEscape);
      window.addEventListener("scroll", handleScroll, true);
      window.addEventListener("resize", handleScroll);

      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("keydown", handleEscape);
        window.removeEventListener("scroll", handleScroll, true);
        window.removeEventListener("resize", handleScroll);
      };
    }, [open, updateCoords]);

    return (
      <>
        <button
          ref={combinedRef}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
            className,
          )}
          onClick={() => !disabled && setOpen(!open)}
        >
          <span className={cn(!selectedLabel && "text-muted-foreground")}>
            {selectedLabel || placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>

        {mounted &&
          open &&
          createPortal(
            <div
              ref={contentRef}
              className={cn(
                "z-50 rounded-md border bg-popover text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95",
                coords.openAbove && "flex flex-col-reverse",
              )}
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: Math.max(coords.width, 280),
                ...(coords.openAbove ? { transform: "translateY(-100%)" } : {}),
              }}
            >
              <div className="flex items-center border-b px-3">
                <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                <input
                  ref={inputRef}
                  className="flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  placeholder={searchPlaceholder}
                  value={search}
                  onChange={(e) => handleSearchChange(e.target.value)}
                />
              </div>
              <div
                className="overflow-y-auto p-1"
                style={{ maxHeight: coords.listMaxHeight }}
              >
                {filtered.length === 0 ? (
                  <div className="py-6 text-center text-sm text-muted-foreground">
                    {emptyMessage}
                  </div>
                ) : (
                  filtered.map((option) => (
                    <div
                      key={option.value}
                      role="option"
                      aria-selected={value === option.value}
                      className={cn(
                        "relative flex cursor-pointer select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none hover:bg-accent hover:text-accent-foreground",
                        value === option.value &&
                          "bg-accent text-accent-foreground",
                      )}
                      onClick={() => {
                        onValueChange?.(option.value);
                        setOpen(false);
                      }}
                    >
                      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                        {value === option.value && (
                          <Check className="h-4 w-4" />
                        )}
                      </span>
                      <div className="flex flex-col">
                        <span>{option.label}</span>
                        {option.description && (
                          <span className="text-xs text-muted-foreground">
                            {option.description}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  },
);
SearchableSelect.displayName = "SearchableSelect";

export { SearchableSelect };

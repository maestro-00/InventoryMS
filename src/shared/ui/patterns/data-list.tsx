import { useId, type ReactNode } from "react";
import { cn } from "@/shared/utils/cn";
import { Input } from "../input";
import { Label } from "../label";

export function ListToolbar({
  searchValue,
  onSearchChange,
  searchLabel = "Search records",
  searchPlaceholder = "Search…",
  children,
  className,
}: {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchLabel?: string;
  searchPlaceholder?: string;
  children?: ReactNode;
  className?: string;
}) {
  const searchId = useId();
  return (
    <div
      role="search"
      className={cn(
        "flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:flex-wrap sm:items-end",
        className,
      )}
    >
      {onSearchChange ? (
        <div className="flex min-w-52 flex-1 flex-col gap-1.5">
          <Label htmlFor={searchId}>{searchLabel}</Label>
          <Input
            id={searchId}
            type="search"
            value={searchValue ?? ""}
            onChange={(event) => {
              onSearchChange(event.currentTarget.value);
            }}
            placeholder={searchPlaceholder}
          />
        </div>
      ) : null}
      {children ? (
        <div className="flex flex-wrap items-end gap-2">{children}</div>
      ) : null}
    </div>
  );
}

export function DataList<T>({
  items,
  renderItem,
  getKey,
  empty,
  loading,
  error,
  className,
}: {
  items: readonly T[];
  renderItem: (item: T) => ReactNode;
  getKey: (item: T) => string;
  empty: ReactNode;
  loading?: ReactNode;
  error?: ReactNode;
  className?: string;
}) {
  if (loading)
    return (
      <div aria-live="polite" data-list-state="loading">
        {loading}
      </div>
    );
  if (error)
    return (
      <div role="alert" data-list-state="error">
        {error}
      </div>
    );
  if (items.length === 0) return <div data-list-state="empty">{empty}</div>;

  return (
    <ul className={cn("flex flex-col gap-3", className)} data-list-state="ready">
      {items.map((item) => (
        <li key={getKey(item)}>{renderItem(item)}</li>
      ))}
    </ul>
  );
}

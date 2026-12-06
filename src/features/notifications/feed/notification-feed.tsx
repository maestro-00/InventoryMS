import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../reports/api/reports-api";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";

export function NotificationFeed() {
  const queryClient = useQueryClient();
  const feed = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchNotifications(),
  });
  const readOne = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  const readAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  const unread = (feed.data?.items ?? []).filter((item) => !item.isRead).length;
  const problem = toProblem(feed.error ?? readOne.error ?? readAll.error);

  return (
    <section aria-label="Notifications" className="space-y-4">
      <h2>Notification feed</h2>
      <p>Unread: {unread}</p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      <Button
        type="button"
        onClick={() => {
          readAll.mutate();
        }}
        disabled={readAll.isPending}
      >
        Mark all read
      </Button>
      <ul className="space-y-2">
        {(feed.data?.items ?? []).map((item) => {
          const targetPath = safeTargetPath(item);
          return (
            <li key={item.id}>
              <p>
                {item.title}
                {item.occurrences > 1 ? ` (${String(item.occurrences)})` : ""} ·{" "}
                {item.isRead ? "Read" : "Unread"}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatNotificationSeverity(item.severity)} ·{" "}
                <time dateTime={item.lastRaisedAt}>
                  {formatNotificationTime(item.lastRaisedAt)}
                </time>
              </p>
              {item.message ? <p>{item.message}</p> : null}
              {targetPath ? (
                <a href={targetPath}>Open related {targetLabel(item.targetKind)}</a>
              ) : item.fallbackMessage ? (
                <p>{item.fallbackMessage}</p>
              ) : null}
              {!item.isRead ? (
                <Button
                  type="button"
                  onClick={() => {
                    readOne.mutate(item.id);
                  }}
                >
                  Mark read
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "Time unavailable"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function formatNotificationSeverity(value: string | number): string {
  return typeof value === "number"
    ? (["Information", "Warning", "Critical"][value] ?? "Information")
    : value;
}

function targetLabel(value: string | number | null | undefined): string {
  if (typeof value === "number")
    return (
      ["product", "location", "batch", "sale", "shift", "billing"][value] ?? "record"
    );
  return value?.toLowerCase() ?? "record";
}

function safeTargetPath(item: {
  targetKind?: string | number | null | undefined;
  targetId?: string | null | undefined;
  targetPath?: string | null | undefined;
}): string | null {
  const id = item.targetId;
  const isId = (value: string | null | undefined): value is string =>
    !!value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  const allowed =
    typeof item.targetKind === "number"
      ? [
          "/inventory/alerts",
          "/locations",
          "/inventory/batches",
          isId(id) ? `/sales/${id}` : null,
          "/registers",
          "/settings/billing",
        ][item.targetKind]
      : (
          {
            Product: "/inventory/alerts",
            Location: "/locations",
            Batch: "/inventory/batches",
            Sale: isId(id) ? `/sales/${id}` : null,
            Shift: "/registers",
            Billing: "/settings/billing",
          } as const
        )[
          item.targetKind as
            "Product" | "Location" | "Batch" | "Sale" | "Shift" | "Billing"
        ];
  return allowed && item.targetPath === allowed ? allowed : null;
}

import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

export function TaskCard({
  to,
  title,
  description,
  action = "Open",
  icon,
}: {
  to: string;
  title: string;
  description: string;
  action?: string;
  icon?: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-28 flex-col justify-between rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start gap-3">
        {icon ? (
          <span className="mt-0.5 text-primary" aria-hidden>
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
        {action}
        <ArrowRight
          className="size-4 transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </span>
    </Link>
  );
}

import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../card";
import { cn } from "@/shared/utils/cn";

export interface ReviewSummaryItem {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
}

export function ReviewSummary({
  title = "Review before you continue",
  description,
  items,
  className,
}: {
  title?: string;
  description?: string;
  items: readonly ReviewSummaryItem[];
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {items.map((item) => (
            <div
              key={item.label}
              className="flex min-w-0 flex-col gap-1 border-b pb-3 last:border-b-0"
            >
              <dt className="text-sm text-muted-foreground">{item.label}</dt>
              <dd className="text-base font-semibold">{item.value}</dd>
              {item.detail ? (
                <p className="text-xs text-muted-foreground">{item.detail}</p>
              ) : null}
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

export function StepIndicator({
  steps,
  currentStep,
  className,
}: {
  steps: readonly string[];
  currentStep: number;
  className?: string;
}) {
  return (
    <nav aria-label="Progress" className={className}>
      <ol className="flex flex-wrap gap-2">
        {steps.map((step, index) => {
          const number = index + 1;
          const state =
            number < currentStep
              ? "complete"
              : number === currentStep
                ? "current"
                : "upcoming";
          return (
            <li
              key={step}
              aria-current={number === currentStep ? "step" : undefined}
              data-step-state={state}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm",
                number === currentStep && "border-primary bg-primary/5 font-medium",
              )}
            >
              <span
                aria-hidden="true"
                className="flex size-6 items-center justify-center rounded-full bg-muted text-xs"
              >
                {number}
              </span>
              <span>{step}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

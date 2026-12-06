import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "../button";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";

export function HelpDisclosure({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={label}
          className="min-h-11 gap-2"
        >
          <CircleHelp aria-hidden="true" />
          <span>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-w-sm text-sm leading-relaxed">
        <div className="flex flex-col gap-2">{children}</div>
      </PopoverContent>
    </Popover>
  );
}

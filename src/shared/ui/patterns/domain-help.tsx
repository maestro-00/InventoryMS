import type { ReactNode } from "react";
import { HelpDisclosure } from "./help-disclosure";

export const domainHelp = {
  proration:
    "A plan change is adjusted for the unused time in the current billing period. Review the amount due before confirming.",
  float:
    "The float is the cash placed in the till when a shift opens. It is included when expected closing cash is calculated.",
  variance:
    "Variance is the difference between the counted quantity and the quantity recorded in stock.",
  landedCost:
    "Landed cost spreads eligible delivery and import costs across received items so their recorded stock cost reflects acquisition.",
  expiryFirstAllocation:
    "Expiry-first allocation uses the earliest eligible expiry batch before later-expiring stock.",
  closeRemainingTasks:
    "Closing the remaining tasks records that the listed work was reviewed. It does not silently change stock or payment records.",
} as const;

export type DomainHelpTopic = keyof typeof domainHelp;

export function DomainHelp({
  topic,
  children,
}: {
  topic: DomainHelpTopic;
  children?: ReactNode;
}) {
  const labelByTopic: Record<DomainHelpTopic, string> = {
    proration: "How proration works",
    float: "What is the opening float?",
    variance: "What is variance?",
    landedCost: "What is landed cost?",
    expiryFirstAllocation: "How expiry-first allocation works",
    closeRemainingTasks: "What does closing remaining tasks do?",
  };
  return (
    <HelpDisclosure label={labelByTopic[topic]}>
      {children ?? <p>{domainHelp[topic]}</p>}
    </HelpDisclosure>
  );
}

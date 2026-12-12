import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../../shared/ui/patterns/page-header";
import { TaskCard } from "../../../shared/ui/patterns/task-card";
import { useSession } from "../../../shared/auth/session-context";
import { useAccessContext } from "../../../shared/auth/access-context";
import {
  DESTINATIONS,
  evaluateDestinationAccess,
} from "../../../app/navigation/destination-registry";

export const Route = createFileRoute("/_authenticated/inventory/")({
  component: InventoryIndexPage,
});

function InventoryIndexPage() {
  const { session } = useSession();
  const accessContext = useAccessContext();
  const resolvedAccessContext = accessContext.data;
  const taskDestinations = DESTINATIONS.filter(
    (destination) => destination.parent === "inventory",
  );
  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Inventory"
        description="Review stock activity and complete location-scoped stock tasks."
      />
      {session && accessContext.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {taskDestinations
            .filter(
              (destination) =>
                evaluateDestinationAccess(destination, {
                  session,
                  accessContext: resolvedAccessContext ?? null,
                }).visible,
            )
            .map((destination) => {
              const access = evaluateDestinationAccess(destination, {
                session,
                accessContext: resolvedAccessContext ?? null,
              });
              return (
                <TaskCard
                  key={destination.id}
                  to={destination.route}
                  title={destination.title}
                  description={destination.description}
                  action={
                    access.state === "planLocked"
                      ? `Review ${access.requiredPlanLabel ?? "plan"}`
                      : access.state === "readOnly"
                        ? "Review access"
                        : "Open task"
                  }
                />
              );
            })}
        </div>
      ) : (
        <div role="status" className="rounded-lg border bg-card p-4">
          Checking available inventory tasks…
        </div>
      )}
    </section>
  );
}

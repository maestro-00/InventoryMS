import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { LocationForm } from "../../../features/inventory/locations/location-form";
import { LocationList } from "../../../features/inventory/locations/location-list";
import { useSession } from "../../../shared/auth/session-context";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { setActiveLocationId } from "../../../shared/location/active-location-store";

export const Route = createFileRoute("/_authenticated/locations/")({
  component: LocationsPage,
});

function LocationsPage() {
  const [savedLocationId, setSavedLocationId] = useState<string | undefined>(undefined);
  const { session } = useSession();
  const activeLocationId = useActiveLocationId();

  function selectLocation(locationId: string) {
    if (!session?.tenantId) return;
    setActiveLocationId(session.tenantId, locationId);
  }

  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      <section className="flex-1">
        <h1 className="text-2xl font-semibold">Locations</h1>
        <LocationList
          selectedId={activeLocationId || savedLocationId}
          onSelect={selectLocation}
          onCreate={() => {
            document.getElementById("new-location")?.scrollIntoView();
          }}
        />
      </section>
      <section id="new-location" className="w-full lg:w-96">
        <h2 className="text-lg font-semibold">Add a location</h2>
        <LocationForm
          onSaved={(saved) => {
            setSavedLocationId(saved.id);
            selectLocation(saved.id);
          }}
        />
      </section>
    </div>
  );
}

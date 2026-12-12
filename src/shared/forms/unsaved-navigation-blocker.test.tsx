import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useRouter,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "vitest";
import {
  useUnsavedWorkGuard,
  UnsavedNavigationBlocker,
} from "./use-unsaved-work-guard";

function Home() {
  const router = useRouter();
  useUnsavedWorkGuard({
    isDirty: true,
    locationId: "location-a",
    onDiscard: () => undefined,
  });
  return (
    <button
      onClick={() => {
        void router.navigate({ to: "/next" as never });
      }}
    >
      Navigate away
    </button>
  );
}

function Root() {
  return (
    <>
      <UnsavedNavigationBlocker />
      <Outlet />
    </>
  );
}

async function renderRouter() {
  const root = createRootRoute({ component: Root });
  const home = createRoute({ getParentRoute: () => root, path: "/", component: Home });
  const next = createRoute({
    getParentRoute: () => root,
    path: "/next",
    component: () => <p>Destination</p>,
  });
  const history = createMemoryHistory({ initialEntries: ["/"] });
  const router = createRouter({ routeTree: root.addChildren([home, next]), history });
  await router.load();
  return render(<RouterProvider router={router} />);
}

afterEach(cleanup);

describe("authenticated unsaved-work route blocking", () => {
  it("keeps the current route on Stay and proceeds only after Discard", async () => {
    await renderRouter();
    fireEvent.click(screen.getByRole("button", { name: "Navigate away" }));

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.getByRole("button", { name: "Navigate away" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Navigate away" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(screen.getByText("Destination")).toBeInTheDocument());
  });
});

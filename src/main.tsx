import { createRoot } from "react-dom/client";
import "./app/styles.css";

declare global {
  interface Window {
    inventoryMocksReady?: Promise<void>;
  }
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root is required");
}

async function startMocks(): Promise<void> {
  if (import.meta.env.VITE_API_MOCKING !== "true") return;
  const [{ setupWorker }, { us1ScenarioHandlers, setMockLoginRole }] =
    await Promise.all([
      import("msw/browser"),
      import("./shared/test/msw/us1-scenario"),
    ]);
  if (sessionStorage.getItem("mockBillingRole") === "Staff") {
    setMockLoginRole("Staff");
  }
  await setupWorker(...us1ScenarioHandlers).start({ onUnhandledRequest: "bypass" });
}

window.inventoryMocksReady = startMocks();
void window.inventoryMocksReady.catch((error: unknown) => {
  console.error("Failed to start the API mock worker", error);
});

// Start loading the SPA independently of the mock worker's service-worker
// activation. App effects (including session restoration) run after the initial
// render, giving MSW time to become ready without holding the public landing route.
window.requestAnimationFrame(() => {
  window.setTimeout(() => {
    void import("./app/providers/app-providers").then(({ AppProviders }) => {
      createRoot(root).render(<AppProviders />);
    });
  }, 0);
});

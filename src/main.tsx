import { createRoot } from "react-dom/client";
import "./app/styles.css";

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

void startMocks().then(() => {
  // Let the meaningful HTML boot screen paint before pulling in the full SPA
  // provider graph and authenticated route tree.
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      void import("./app/providers/app-providers").then(({ AppProviders }) => {
        createRoot(root).render(<AppProviders />);
      });
    }, 0);
  });
});

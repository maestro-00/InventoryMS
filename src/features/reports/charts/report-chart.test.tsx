import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportChart } from "./report-chart";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ReportChart", () => {
  it("keeps chart-equivalent rows uniquely keyed for same-day sales", async () => {
    const duplicateKeyErrors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      const message = args.map(String).join(" ");
      if (message.includes("same key")) duplicateKeyErrors.push(message);
    });

    render(
      <ReportChart
        points={[
          { id: "sale-1", label: "Dec 10", value: 120 },
          { id: "sale-2", label: "Dec 10", value: 10 },
        ]}
      />,
    );

    await screen.findByRole("table", { name: "Accessible chart equivalent" });
    expect(duplicateKeyErrors).toEqual([]);
  });
});

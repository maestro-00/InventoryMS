import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useUnsavedWorkGuard } from "./use-unsaved-work-guard";
import { hasUnsavedWorkForLocation } from "./unsaved-work-store";
import { useState } from "react";

function GuardHarness({
  onDiscard,
  onNavigate,
}: {
  onDiscard: () => void;
  onNavigate: () => void;
}) {
  const [isDirty, setIsDirty] = useState(true);
  const { guard, dialog } = useUnsavedWorkGuard({
    isDirty,
    locationId: "location-a",
    onDiscard: () => {
      onDiscard();
      setIsDirty(false);
    },
  });
  return (
    <>
      <button
        onClick={() => {
          guard(onNavigate);
        }}
      >
        Leave form
      </button>
      {dialog}
    </>
  );
}

afterEach(cleanup);

describe("useUnsavedWorkGuard", () => {
  it("offers Stay and Discard, preserving work when the user stays", () => {
    const onDiscard = vi.fn();
    const onNavigate = vi.fn();
    render(<GuardHarness onDiscard={onDiscard} onNavigate={onNavigate} />);

    expect(hasUnsavedWorkForLocation("location-a")).toBe(true);
    expect(hasUnsavedWorkForLocation("location-b")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Leave form" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(onDiscard).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Leave form" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(hasUnsavedWorkForLocation("location-a")).toBe(false);
  });
});

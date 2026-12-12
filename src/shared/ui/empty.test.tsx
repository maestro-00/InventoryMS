import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./empty";

describe("Empty state primitives", () => {
  it("composes an accessible empty state and supports both media variants", () => {
    render(
      <Empty aria-label="No products">
        <EmptyHeader>
          <EmptyMedia data-testid="default-media" />
          <EmptyMedia variant="icon" data-testid="icon-media">
            <span aria-hidden="true">!</span>
          </EmptyMedia>
          <EmptyTitle>No products yet</EmptyTitle>
          <EmptyDescription>Add a product to get started.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <button type="button">Add product</button>
        </EmptyContent>
      </Empty>,
    );

    expect(screen.getByRole("region", { name: "No products" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "No products yet" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Add a product to get started.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add product" })).toBeInTheDocument();
    expect(screen.getByTestId("default-media")).toHaveAttribute(
      "data-variant",
      "default",
    );
    expect(screen.getByTestId("icon-media")).toHaveAttribute("data-variant", "icon");
  });
});

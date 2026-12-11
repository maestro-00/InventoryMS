import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../alert-dialog";
import { SelectField, TextField } from "../forms/form-field";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "../breadcrumb";
import { DataList, ListToolbar } from "./data-list";
import { DomainHelp } from "./domain-help";
import { HelpDisclosure } from "./help-disclosure";
import { PageHeader } from "./page-header";
import { ReviewSummary, StepIndicator } from "./review-summary";
import { Button } from "../button";
import { EmptyState, FilteredEmptyState } from "../states/ui-state";
import { ProblemSummary, toProblem } from "../forms/problem-summary";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../tooltip";

describe("shared journey and form patterns", () => {
  it("keeps native required semantics and connects inline errors to the field", () => {
    render(<TextField label="Business name" required error="Enter a business name" />);
    const field = screen.getByRole("textbox", { name: /business name/i });

    expect(field).toBeRequired();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("Enter a business name");
  });

  it("keeps an async-loaded select controlled from its first render", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const props = {
      label: "Location",
      options: [{ value: "main", label: "Main Shop" }],
      onChange: vi.fn(),
    };
    const view = render(<SelectField {...props} value={undefined} />);
    view.rerender(<SelectField {...props} value="main" />);

    expect(warning).not.toHaveBeenCalledWith(
      expect.stringContaining("Select is changing from uncontrolled to controlled"),
    );
    warning.mockRestore();
  });

  it("exposes SelectGroup as a labelled group rather than flattening related choices", async () => {
    const user = userEvent.setup();
    render(
      <Select>
        <SelectTrigger aria-label="Product">
          <SelectValue placeholder="Choose a product" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup aria-label="Tracked products">
            <SelectItem value="batch">Batch tracked</SelectItem>
            <SelectItem value="variant">Variant tracked</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>,
    );
    await user.click(screen.getByRole("combobox", { name: "Product" }));

    expect(
      await screen.findByRole("group", { name: "Tracked products" }),
    ).toBeVisible();
    expect(screen.getByRole("option", { name: "Batch tracked" })).toBeVisible();
  });

  it("opens supplemental help from keyboard focus and closes it with Escape", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button">What is landed cost?</button>
          </TooltipTrigger>
          <TooltipContent>
            Landed cost adds eligible delivery costs to stock cost.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const trigger = screen.getByRole("button", { name: "What is landed cost?" });
    trigger.focus();
    expect(await screen.findByRole("tooltip", {}, { timeout: 1500 })).toBeVisible();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("keeps tooltip help reachable by pointer activation on a touch-sized trigger", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className="min-h-11 min-w-11">
              Help
            </button>
          </TooltipTrigger>
          <TooltipContent>
            Eligible delivery costs allocated to received stock.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Help" });
    await user.click(trigger);
    expect(await screen.findByRole("tooltip", {}, { timeout: 1500 })).toBeVisible();
  });

  it("gives first-use empty lists a heading and a clear next action", () => {
    render(
      <EmptyState
        title="No products yet"
        actionLabel="Add a product"
        onAction={() => undefined}
      />,
    );

    expect(screen.getByRole("heading", { name: "No products yet" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add a product" })).toBeEnabled();
  });

  it("gives filtered lists a clear no-results explanation and filter reset", () => {
    render(
      <FilteredEmptyState
        title="No products match these filters"
        onReset={() => undefined}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "No products match these filters" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeEnabled();
  });

  it("keeps page purpose, breadcrumb context, and the primary page action together", () => {
    render(
      <>
        <PageHeader
          title="Stock transfers"
          eyebrow="Inventory"
          description="Move stock between approved locations."
          actions={<button>New transfer</button>}
          breadcrumbs={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbPage>Stock transfers</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
        />
      </>,
    );

    expect(screen.getByRole("heading", { name: "Stock transfers" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
    expect(screen.getByRole("button", { name: "New transfer" })).toBeVisible();
  });

  it("renders a searchable list and an empty state without flattening list items", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const { rerender } = render(
      <>
        <ListToolbar searchValue="" onSearchChange={onSearch} />
        <DataList
          items={[{ id: "a", name: "Main Shop" }]}
          getKey={(item) => item.id}
          renderItem={(item) => <span>{item.name}</span>}
          empty={<EmptyState title="No locations" />}
        />
      </>,
    );

    await user.type(screen.getByRole("searchbox", { name: "Search records" }), "Main");
    expect(onSearch).toHaveBeenCalled();
    expect(screen.getByRole("listitem")).toHaveTextContent("Main Shop");
    rerender(
      <DataList
        items={[]}
        getKey={(item: { id: string }) => item.id}
        renderItem={(item) => <span>{item.id}</span>}
        empty={<EmptyState title="No locations" />}
      />,
    );
    expect(screen.getByRole("heading", { name: "No locations" })).toBeVisible();
  });

  it("keeps list loading and error states distinct and renders optional toolbar actions", () => {
    const { rerender } = render(
      <>
        <ListToolbar onSearchChange={vi.fn()}>
          <button type="button">Create location</button>
        </ListToolbar>
        <DataList
          items={[]}
          getKey={(item: { id: string }) => item.id}
          renderItem={(item) => <span>{item.id}</span>}
          empty={<span>No locations</span>}
          loading={<span>Loading locations</span>}
        />
      </>,
    );

    expect(screen.getByRole("button", { name: "Create location" })).toBeVisible();
    expect(screen.getByRole("searchbox", { name: "Search records" })).toHaveValue("");
    expect(screen.getByText("Loading locations").parentElement).toHaveAttribute(
      "data-list-state",
      "loading",
    );

    rerender(
      <DataList
        items={[]}
        getKey={(item: { id: string }) => item.id}
        renderItem={(item) => <span>{item.id}</span>}
        empty={<span>No locations</span>}
        error="Could not load locations"
      />,
    );
    expect(screen.getByRole("alert")).toHaveAttribute("data-list-state", "error");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load locations");
  });

  it("shows topic-specific domain help and allows contextual content overrides", async () => {
    const user = userEvent.setup();
    render(
      <>
        <DomainHelp topic="proration" />
        <DomainHelp topic="float">Opening cash for this register.</DomainHelp>
      </>,
    );

    await user.click(screen.getByRole("button", { name: "How proration works" }));
    expect(
      await screen.findByText(
        /adjusted for the unused time in the current billing period/i,
      ),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "What is the opening float?" }),
    );
    expect(await screen.findByText("Opening cash for this register.")).toBeVisible();
  });

  it("summarizes reviewed values and marks the current journey step", () => {
    render(
      <>
        <ReviewSummary
          title="Review transfer"
          description="Check the destination and quantity before submitting."
          items={[
            {
              label: "Destination",
              value: "North shop",
              detail: "Primary receiving location",
            },
            { label: "Units", value: "8" },
          ]}
        />
        <StepIndicator steps={["Details", "Review", "Complete"]} currentStep={2} />
      </>,
    );

    expect(screen.getByRole("heading", { name: "Review transfer" })).toBeVisible();
    expect(screen.getByText("North shop")).toBeVisible();
    expect(
      screen.getByText("Check the destination and quantity before submitting."),
    ).toBeVisible();
    expect(screen.getByText("Primary receiving location")).toBeVisible();
    expect(screen.getByText("Review").closest("li")).toHaveAttribute(
      "aria-current",
      "step",
    );
  });

  it("keeps point-of-use help reachable from a touch-sized disclosure", async () => {
    const user = userEvent.setup();
    render(
      <HelpDisclosure label="What is landed cost?">
        Eligible delivery costs allocated to stock.
      </HelpDisclosure>,
    );

    await user.click(screen.getByRole("button", { name: "What is landed cost?" }));
    expect(
      await screen.findByText("Eligible delivery costs allocated to stock."),
    ).toBeVisible();
  });

  it("uses semantic state variants and preserves a 44px touch target for compact actions", () => {
    render(
      <Button variant="success" size="sm">
        Complete transfer
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Complete transfer" });

    expect(button).toHaveClass("bg-success", "min-h-touch");
  });

  it("connects a list failure to an announced, actionable error summary", () => {
    const problem = toProblem(new TypeError("Failed to fetch"));
    render(<ProblemSummary problem={problem} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Cannot connect to InventoryX");
    expect(screen.getByRole("alert")).toHaveTextContent(/check your connection/i);
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("keeps review cancellation available and does not confirm when cancelled", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <AlertDialog>
        <AlertDialogTrigger>Review stock change</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Review stock change</AlertDialogTitle>
          <AlertDialogDescription>
            4 units will be removed from Main Shop.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={onCancel}>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>Confirm change</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    await user.click(screen.getByRole("button", { name: "Review stock change" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "4 units will be removed",
    );
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

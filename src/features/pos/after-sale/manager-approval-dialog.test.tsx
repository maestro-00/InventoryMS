import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../shared/test/render";
import { server } from "../../../shared/test/msw/server";
import { ManagerApprovalDialog } from "./manager-approval-dialog";
import * as us1 from "../../../../tests/fixtures/provider/us1";

const baseProps = {
  open: true,
  onOpenChange: vi.fn(),
  reviewId: "protected-review-token",
  review: {
    saleId: us1.SALE_ID,
    action: "return" as const,
    lines: [
      {
        saleLineId: us1.completedSale.lines[0].id,
        quantity: "1",
        disposition: "ToStock" as const,
      },
    ],
  },
  operationKind: "return" as const,
  idempotencyKey: "stable-operation-key",
};

describe("manager after-sale approval dialog", () => {
  it("keeps the cashier session and returns a grant only after the manager completes two-factor verification", async () => {
    const user = userEvent.setup();
    const onApproved = vi.fn();
    server.use(
      http.post("*/api/v2/approvals", () =>
        HttpResponse.json({
          status: "two_factor_required",
          challengeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2099-12-04T23:59:00.000Z",
        }),
      ),
      http.post("*/api/v2/approvals/:challengeId/verify", () =>
        HttpResponse.json(
          {
            status: "approved",
            approvalId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            expiresAt: "2099-12-04T23:59:00.000Z",
          },
          { status: 201 },
        ),
      ),
    );
    const rendered = renderWithProviders(
      <ManagerApprovalDialog {...baseProps} onApproved={onApproved} />,
    );
    const cashierId = rendered.manager.getSnapshot()?.userId;

    await user.type(screen.getByLabelText(/manager email/i), "manager@example.test");
    await user.type(screen.getByLabelText(/manager password/i), "manager-secret");
    await user.click(screen.getByRole("button", { name: /verify manager/i }));
    await user.type(await screen.findByLabelText(/manager two-factor code/i), "123456");
    await user.click(screen.getByRole("button", { name: /verify code/i }));

    expect(await screen.findByText(/manager approval/i)).toBeInTheDocument();
    expect(onApproved).toHaveBeenCalledWith("cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    expect(rendered.manager.getSnapshot()?.userId).toBe(cashierId);
  });

  it("does not emit an expired or forged grant and surfaces authentication denial safely", async () => {
    const user = userEvent.setup();
    const onApproved = vi.fn();
    server.use(
      http.post("*/api/v2/approvals", () =>
        HttpResponse.json(
          {
            status: "approved",
            approvalId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            expiresAt: "2020-01-01T00:00:00.000Z",
          },
          { status: 201 },
        ),
      ),
    );
    const rendered = renderWithProviders(
      <ManagerApprovalDialog {...baseProps} onApproved={onApproved} />,
    );

    await user.type(screen.getByLabelText(/manager email/i), "manager@example.test");
    await user.type(screen.getByLabelText(/manager password/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /verify manager/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/approval has expired/i);
    expect(onApproved).not.toHaveBeenCalled();
    expect(rendered.manager.getSnapshot()?.role).toBe("Owner");
  });

  it("surfaces a denied manager credential without changing the cashier session", async () => {
    const user = userEvent.setup();
    const onApproved = vi.fn();
    server.use(
      http.post("*/api/v2/approvals", () =>
        HttpResponse.json(
          {
            title:
              "Manager authentication failed or is locked. Try again or contact an administrator.",
            status: 409,
          },
          { status: 409, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    const rendered = renderWithProviders(
      <ManagerApprovalDialog {...baseProps} onApproved={onApproved} />,
    );
    const cashierId = rendered.manager.getSnapshot()?.userId;

    await user.type(screen.getByLabelText(/manager email/i), "manager@example.test");
    await user.type(screen.getByLabelText(/manager password/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /verify manager/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /authentication failed or is locked/i,
    );
    expect(onApproved).not.toHaveBeenCalled();
    expect(rendered.manager.getSnapshot()?.userId).toBe(cashierId);
  });
});

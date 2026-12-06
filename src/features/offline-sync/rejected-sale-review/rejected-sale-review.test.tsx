import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../shared/test/msw/server";
import { RejectedSaleReview } from "./rejected-sale-review";
import { sessionManager } from "../../../shared/auth/session-manager";
import { ownerSession } from "../../../../tests/fixtures/provider/session";

describe("rejected sale review", () => {
  it("blocks cashiers without manage rights", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RejectedSaleReview canManage={false} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/only a manager/i)).toBeInTheDocument();
  });

  it("lists rejected sales and releases them for retry", async () => {
    const user = userEvent.setup();
    sessionManager.setSession({
      ...ownerSession,
      locationScope: [...ownerSession.locationScope],
      accessToken: "access",
      refreshToken: "refresh",
    });
    const resolved: Array<{ id: string; body: { resolution: string; note?: string } }> =
      [];
    server.use(
      http.get("*/api/v1/sync/rejected", () =>
        HttpResponse.json([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            clientSaleId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            registerId: "22222222-2222-4222-8222-222222222222",
            locationId: "55555555-5555-4555-8555-555555555555",
            originalAmount: 10.5,
            rejectionReason: "product missing",
            cause: "Product or stock data changed",
            impact:
              "The device-saved sale remains unchanged until a manager resolves it.",
            allowedActions: ["retryRelease", "reconcileLinked"],
            traceId: "trace-1",
            status: "Open",
            payloadHash: "abc",
          },
        ]),
      ),
      http.post("*/api/v1/sync/rejected/:id/resolve", async ({ params, request }) => {
        resolved.push({
          id: String(params["id"]),
          body: (await request.json()) as { resolution: string; note?: string },
        });
        return HttpResponse.json({ ok: true });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RejectedSaleReview canManage />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(/product or stock data changed/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/offline sale bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/gh₵10\.50/i)).toBeInTheDocument();
    expect(
      screen.getByText(/device-saved sale remains unchanged/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/product missing/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Support ref: trace-1/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/resolution note/i), "Restocked product");
    await user.click(screen.getByRole("button", { name: /review release for retry/i }));
    expect(
      await screen.findByRole("region", { name: /review offline sale resolution/i }),
    ).toBeInTheDocument();
    expect(resolved).toHaveLength(0);
    await user.click(
      screen.getByRole("button", { name: /confirm release for retry/i }),
    );
    await vi.waitFor(() => {
      expect(resolved).toEqual([
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          body: {
            resolution: "retryRelease",
            linkedReconciliationSaleId: null,
            note: "Restocked product",
          },
        },
      ]);
    });
  });
});

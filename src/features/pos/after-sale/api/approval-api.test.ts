import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../shared/test/msw/server";
import * as us1 from "../../../../../tests/fixtures/provider/us1";
import { requestApproval, verifyApproval } from "./approval-api";

describe("after-sale approval adapter", () => {
  it("sends manager credentials only to the scoped review challenge and validates a two-factor response", async () => {
    server.use(
      http.post("*/api/v2/approvals", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        expect(body.reviewId).toBe("protected-review-token");
        expect(body.operationKind).toBe("return");
        expect(body.idempotencyKey).toBe("stable-operation-key");
        expect(body.managerEmail).toBe("manager@example.test");
        expect(body.password).toBe("manager-password");
        expect(body.twoFactorCode).toBeNull();
        return HttpResponse.json({
          status: "two_factor_required",
          challengeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2026-12-04T23:59:00.000Z",
        });
      }),
    );

    const result = await requestApproval({
      reviewId: "protected-review-token",
      review: {
        saleId: us1.SALE_ID,
        action: "return",
        lines: [
          {
            saleLineId: us1.completedSale.lines[0].id,
            quantity: "1",
            disposition: "ToStock",
          },
        ],
      },
      operationKind: "return",
      idempotencyKey: "stable-operation-key",
      managerEmail: "manager@example.test",
      password: "manager-password",
    });

    expect(result.status).toBe("two_factor_required");
    expect(result.challengeId).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  });

  it("verifies a challenge and rejects a forged approved response without an approval ID", async () => {
    server.use(
      http.post(
        "*/api/v2/approvals/:challengeId/verify",
        async ({ request, params }) => {
          expect(params.challengeId).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
          expect(await request.json()).toEqual({ twoFactorCode: "123456" });
          return HttpResponse.json(
            {
              status: "approved",
              approvalId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
              expiresAt: "2026-12-04T23:59:00.000Z",
            },
            { status: 201 },
          );
        },
      ),
    );

    const result = await verifyApproval(
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      "123456",
    );
    expect(result.approvalId).toBe("cccccccc-cccc-4ccc-8ccc-cccccccccccc");

    server.use(
      http.post("*/api/v2/approvals/:challengeId/verify", () =>
        HttpResponse.json(
          { status: "approved", expiresAt: "2026-12-04T23:59:00.000Z" },
          { status: 201 },
        ),
      ),
    );
    await expect(
      verifyApproval("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "123456"),
    ).rejects.toThrow(/failed boundary validation/i);
  });
});

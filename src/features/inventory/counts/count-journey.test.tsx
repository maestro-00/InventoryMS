import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import { CountWorkflow } from "./count-workflow";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import * as us3 from "../../../../tests/fixtures/provider/us3";

const SECOND_PRODUCT_ID = "77777777-7777-4777-8777-777777777777";
const SECOND_LINE_ID = "88888888-8888-4888-8888-888888888888";

describe("count journey", () => {
  it("saves the scanned product's stable line ID in a full-scope count", async () => {
    sessionStorage.clear();
    const user = userEvent.setup();
    let savedBody: unknown;
    const scannedBarcodes: Array<string | null> = [];
    const secondProduct = {
      ...us1.productRecord,
      id: SECOND_PRODUCT_ID,
      name: "Zinc tablets",
      barcode: "6001234567899",
    };
    const count = {
      ...us3.openCount,
      scope: "Full",
      openedAt: "2026-12-04T10:00:00Z",
      totalLines: 2,
      countedLines: 0,
      uncountedExamples: [],
      version: "v1",
    };
    const lines = [
      {
        id: us3.openCount.lines[0].id,
        productId: us1.productRecord.id,
        productName: us1.productRecord.name,
        expectedQty: 2,
        countedQty: null,
        varianceQty: 0,
        varianceValue: 0,
      },
      {
        id: SECOND_LINE_ID,
        productId: SECOND_PRODUCT_ID,
        productName: secondProduct.name,
        barcode: secondProduct.barcode,
        expectedQty: 3,
        countedQty: null,
        varianceQty: 0,
        varianceValue: 0,
      },
    ];
    server.use(
      http.get("*/api/v1/locations", () => HttpResponse.json([us1.locationRecord])),
      http.get("*/api/v1/products", () =>
        HttpResponse.json({
          ...us1.pagedProducts,
          items: [us1.productRecord, secondProduct],
        }),
      ),
      http.get("*/api/v2/counts", () =>
        HttpResponse.json({
          items: [],
          page: 1,
          pageSize: 20,
          totalCount: 0,
          totalPages: 0,
          hasNext: false,
          hasPrevious: false,
        }),
      ),
      http.post("*/api/v2/counts", () =>
        HttpResponse.json(count, { status: 201, headers: { ETag: '"count-1"' } }),
      ),
      http.get(`*/api/v2/counts/${us3.COUNT_ID}/lines`, ({ request }) => {
        const barcode = new URL(request.url).searchParams.get("Barcode");
        scannedBarcodes.push(barcode);
        const matches = barcode
          ? lines.filter((line) => line.id === SECOND_LINE_ID)
          : lines;
        return HttpResponse.json({
          items: matches,
          page: 1,
          pageSize: 50,
          totalCount: matches.length,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        });
      }),
      http.put(`*/api/v2/counts/${us3.COUNT_ID}/lines`, async ({ request }) => {
        savedBody = await request.json();
        return HttpResponse.json(count, { headers: { ETag: '"count-2"' } });
      }),
    );

    renderWithProviders(<CountWorkflow />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/count scope/i), "Full");
    await user.click(screen.getByRole("button", { name: /open count/i }));
    for (const key of secondProduct.barcode) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await waitFor(() => {
      expect(scannedBarcodes).toContain(secondProduct.barcode);
    });
    const quantityInput = await screen.findByLabelText(
      /counted quantity for zinc tablets/i,
    );
    await user.type(quantityInput, "4");
    expect(screen.getByLabelText(/counted quantity for zinc tablets/i)).toHaveValue(
      "4",
    );
    await user.click(screen.getByRole("button", { name: /save counted lines/i }));

    await waitFor(() => {
      expect(savedBody).toBeDefined();
    });
    expect(scannedBarcodes).toContain(secondProduct.barcode);
    expect(savedBody).toMatchObject({
      lines: [{ lineId: SECOND_LINE_ID, countedQty: 4 }],
    });
  });
});

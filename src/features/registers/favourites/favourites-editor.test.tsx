import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import { SessionDraftStore } from "../../../shared/forms/session-draft-store";
import { sessionManager } from "../../../shared/auth/session-manager";
import { ownerSessionRecord } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import * as us2 from "../../../../tests/fixtures/provider/us2";
import { FavouritesEditor } from "./favourites-editor";

const pages = [
  { id: "page-1", name: "Grocery", productIds: [us1.PRODUCT_ID, us2.RICE_ID] },
  { id: "page-2", name: "Drinks", productIds: [] },
];

function setupFavourites(
  layout = { pages },
  productRecords: Array<{ id: string; name: string }> = [
    us1.productRecord,
    us2.riceRecord,
    us2.oilRecord,
  ],
) {
  sessionManager.signOut();
  new SessionDraftStore(sessionStorage).clearIdentityScope({
    userId: ownerSessionRecord.userId,
    tenantId: ownerSessionRecord.tenantId,
  });
  sessionStorage.clear();
  sessionManager.setSession(ownerSessionRecord);
  server.use(
    http.get(`*/api/v1/registers/${us1.REGISTER_ID}/favourites`, () =>
      HttpResponse.json({
        registerId: us1.REGISTER_ID,
        layoutJson: JSON.stringify(layout),
      }),
    ),
    http.get("*/api/v1/products", () =>
      HttpResponse.json({
        items: productRecords,
        page: 1,
        pageSize: 50,
        totalCount: productRecords.length,
      }),
    ),
  );
}

describe("favourites editor", () => {
  it("adds, removes, reorders and saves product tiles with keyboard controls", async () => {
    const user = userEvent.setup();
    setupFavourites();
    let saved:
      { pages: Array<{ id: string; name: string; productIds: string[] }> } | undefined;
    server.use(
      http.put(
        `*/api/v1/registers/${us1.REGISTER_ID}/favourites`,
        async ({ request }) => {
          const body = (await request.json()) as { layoutJson: string };
          saved = JSON.parse(body.layoutJson) as typeof saved;
          return HttpResponse.json({
            registerId: us1.REGISTER_ID,
            layoutJson: body.layoutJson,
          });
        },
      ),
    );

    renderWithProviders(<FavouritesEditor registerId={us1.REGISTER_ID} />);
    await user.click(screen.getByRole("button", { name: /load layout/i }));

    const tiles = await screen.findByRole("list", { name: /favourite products/i });
    expect(
      within(tiles)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Sugar 1kg"),
        expect.stringContaining("Rice 5kg"),
      ]),
    );
    const moveRiceEarlier = screen.getByRole("button", {
      name: /move rice 5kg earlier/i,
    });
    moveRiceEarlier.focus();
    await user.keyboard("{Enter}");
    await selectRadixOption(user, screen.getByLabelText(/product to add/i), us2.OIL_ID);
    await user.click(screen.getByRole("button", { name: /add product/i }));
    await user.click(screen.getByRole("button", { name: /remove sugar 1kg/i }));
    await user.click(screen.getByRole("button", { name: /save layout/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /favourites layout saved/i,
    );
    expect(saved?.pages[0]?.productIds).toEqual([us2.RICE_ID, us2.OIL_ID]);
  });

  it("restores an unsaved visual page edit after remount and clears it after save", async () => {
    const user = userEvent.setup();
    setupFavourites();
    server.use(
      http.put(
        `*/api/v1/registers/${us1.REGISTER_ID}/favourites`,
        async ({ request }) => {
          const body = (await request.json()) as { layoutJson: string };
          return HttpResponse.json({
            registerId: us1.REGISTER_ID,
            layoutJson: body.layoutJson,
          });
        },
      ),
    );
    const first = renderWithProviders(
      <FavouritesEditor registerId={us1.REGISTER_ID} />,
    );
    await user.click(screen.getByRole("button", { name: /load layout/i }));
    const page = await screen.findByRole("tab", { name: /drinks/i });
    await user.click(page);
    await selectRadixOption(user, screen.getByLabelText(/product to add/i), us2.OIL_ID);
    await user.click(screen.getByRole("button", { name: /add product/i }));
    first.unmount();

    renderWithProviders(<FavouritesEditor registerId={us1.REGISTER_ID} />);
    await user.click(screen.getByRole("button", { name: /load layout/i }));
    expect(
      await screen.findByText(/recovered your unsaved favourites layout/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /drinks/i }));
    const tiles = screen.getByRole("list", { name: /favourite products/i });
    expect(within(tiles).getByText("Cooking oil 1L")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /save layout/i }));
    expect(await screen.findByText(/favourites layout saved/i)).toBeInTheDocument();
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":favourites:")),
    ).toBe(false);
  });

  it("treats unparseable saved JSON as an empty visual layout", async () => {
    const user = userEvent.setup();
    setupFavourites({ pages: [] });
    server.use(
      http.get(`*/api/v1/registers/${us1.REGISTER_ID}/favourites`, () =>
        HttpResponse.json({ registerId: us1.REGISTER_ID, layoutJson: "not-json" }),
      ),
    );
    renderWithProviders(<FavouritesEditor registerId={us1.REGISTER_ID} />);
    await user.click(screen.getByRole("button", { name: /load layout/i }));
    expect(await screen.findByText(/no favourite pages/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/layout json/i)).not.toBeInTheDocument();
  });

  it("times adding and saving six ordered product tiles", async () => {
    const user = userEvent.setup();
    const extraProducts = [
      "55555555-5555-4555-8555-555555555551",
      "55555555-5555-4555-8555-555555555552",
      "55555555-5555-4555-8555-555555555553",
    ].map((id, index) => ({
      ...us1.productRecord,
      id,
      name: `Staple ${String(index + 1)}`,
      sku: `ST-${String(index + 1)}`,
    }));
    const products = [
      us1.productRecord,
      us2.riceRecord,
      us2.oilRecord,
      ...extraProducts,
    ];
    setupFavourites(
      { pages: [{ id: "page-1", name: "Grocery", productIds: [] }] },
      products,
    );
    let saved: { pages: Array<{ id: string; productIds: string[] }> } | undefined;
    server.use(
      http.put(
        `*/api/v1/registers/${us1.REGISTER_ID}/favourites`,
        async ({ request }) => {
          const body = (await request.json()) as { layoutJson: string };
          saved = JSON.parse(body.layoutJson) as typeof saved;
          return HttpResponse.json({
            registerId: us1.REGISTER_ID,
            layoutJson: body.layoutJson,
          });
        },
      ),
    );

    const startedAt = performance.now();
    renderWithProviders(<FavouritesEditor registerId={us1.REGISTER_ID} />);
    await user.click(screen.getByRole("button", { name: /load layout/i }));
    for (const product of products) {
      await selectRadixOption(
        user,
        screen.getByLabelText(/product to add/i),
        product.id,
      );
      await user.click(screen.getByRole("button", { name: /add product/i }));
    }
    await user.click(screen.getByRole("button", { name: /save layout/i }));
    await screen.findByText(/favourites layout saved/i);
    const elapsedMs = Math.round(performance.now() - startedAt);
    console.info(
      `[US10 six-product editor] scripted add-and-save time: ${String(elapsedMs)} ms`,
    );
    expect(saved?.pages[0]?.productIds).toEqual(products.map((product) => product.id));
  });
});

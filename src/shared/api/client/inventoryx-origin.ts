/** Single configured origin used by generated v1 and direct v1/v2 requests. */
export const inventoryxOrigin = new URL(
  import.meta.env.VITE_INVENTORYX_ORIGIN || "http://localhost:5291",
).origin;

export function inventoryxUrl(path: string): string {
  return new URL(path, `${inventoryxOrigin}/`).toString();
}

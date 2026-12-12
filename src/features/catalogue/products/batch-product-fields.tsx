export function BatchProductFields({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Batch tracking</legend>
      <p>Batch numbers and dates are captured when goods are received.</p>
      <p>InventoryX allocates saleable batch stock by earliest expiry date first.</p>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Manufacture date
        <input
          aria-label="Manufacture date"
          type="date"
          disabled
          className="min-h-touch rounded-md border bg-muted px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Expiry date
        <input
          aria-label="Expiry date"
          type="date"
          disabled
          className="min-h-touch rounded-md border bg-muted px-3 py-2"
        />
      </label>
    </fieldset>
  );
}

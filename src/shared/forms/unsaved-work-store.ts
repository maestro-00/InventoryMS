export interface UnsavedWorkRegistration {
  id: string;
  locationId: string;
  userId?: string;
  tenantId?: string;
  isDirty(): boolean;
  discard(): void;
}

const registrations = new Map<string, UnsavedWorkRegistration>();

export function registerUnsavedWork(registration: UnsavedWorkRegistration): () => void {
  registrations.set(registration.id, registration);
  return () => {
    registrations.delete(registration.id);
  };
}

export function hasUnsavedWorkForLocation(locationId: string): boolean {
  return [...registrations.values()].some(
    (registration) => registration.locationId === locationId && registration.isDirty(),
  );
}

export function hasUnsavedWork(): boolean {
  return [...registrations.values()].some((registration) => registration.isDirty());
}

export function discardUnsavedWorkForLocation(locationId: string): void {
  for (const registration of registrations.values()) {
    if (registration.locationId === locationId && registration.isDirty())
      registration.discard();
  }
}

export function discardAllUnsavedWork(): void {
  for (const registration of registrations.values()) {
    if (registration.isDirty()) registration.discard();
  }
}

export function discardUnsavedWorkForIdentity(scope: {
  userId: string;
  tenantId: string;
}): void {
  for (const [id, registration] of registrations) {
    if (
      registration.userId === scope.userId &&
      registration.tenantId === scope.tenantId
    ) {
      registration.discard();
      registrations.delete(id);
    }
  }
}

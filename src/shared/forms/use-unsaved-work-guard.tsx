import { useCallback, useEffect, useId, useRef } from "react";
import { useBlocker } from "@tanstack/react-router";
import { useConfirmDialog } from "../ui/use-confirm-dialog";
import {
  discardAllUnsavedWork,
  hasUnsavedWork,
  registerUnsavedWork,
} from "./unsaved-work-store";

export interface UseUnsavedWorkGuardOptions {
  isDirty: boolean;
  locationId: string;
  userId?: string;
  tenantId?: string;
  onDiscard: () => void;
}

export function useUnsavedWorkGuard(options: UseUnsavedWorkGuardOptions) {
  const { isDirty, locationId, userId, tenantId, onDiscard } = options;
  const id = useId();
  const dirtyRef = useRef<() => boolean>(() => isDirty);
  const discardRef = useRef<() => void>(() => {
    onDiscard();
  });
  const { confirm, dialog } = useConfirmDialog();

  useEffect(() => {
    dirtyRef.current = () => isDirty;
    discardRef.current = () => {
      onDiscard();
    };
  }, [isDirty, onDiscard]);

  useEffect(() => {
    const registration = {
      id,
      locationId,
      ...(userId ? { userId } : {}),
      ...(tenantId ? { tenantId } : {}),
      isDirty: () => dirtyRef.current(),
      discard: () => {
        discardRef.current();
      },
    };
    return registerUnsavedWork(registration);
  }, [id, locationId, userId, tenantId]);

  const guard = useCallback(
    (action: () => void) => {
      if (!dirtyRef.current()) {
        action();
        return;
      }
      confirm({
        title: "Unsaved changes",
        description:
          "Stay here to keep editing, or discard these changes and continue.",
        actionLabel: "Discard changes",
        cancelLabel: "Stay",
        onConfirm: () => {
          discardRef.current();
          action();
        },
      });
    },
    [confirm],
  );

  return { guard, dialog };
}

export function UnsavedNavigationBlocker() {
  const blocker = useBlocker({
    shouldBlockFn: () => hasUnsavedWork(),
    enableBeforeUnload: () => hasUnsavedWork(),
    withResolver: true,
  });
  const { confirm, dialog } = useConfirmDialog();

  useEffect(() => {
    if (blocker.status !== "blocked") return;
    const proceed = blocker.proceed;
    const reset = blocker.reset;
    confirm({
      title: "Unsaved changes",
      description:
        "Stay on this page to keep editing, or discard these changes and continue.",
      actionLabel: "Discard changes",
      cancelLabel: "Stay",
      onConfirm: () => {
        discardAllUnsavedWork();
        proceed();
      },
      onCancel: () => {
        reset();
      },
    });
  }, [blocker, confirm]);

  return dialog;
}

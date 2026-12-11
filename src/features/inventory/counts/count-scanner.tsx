import { useEffect, useRef } from "react";

/**
 * Phone count entry reuses the wedge buffer but does not ignore focused fields the way
 * the POS till does — count operators type into quantity fields between scans.
 */
export function CountScanner({ onScan }: { onScan: (barcode: string) => void }) {
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let buffer = "";
    let lastAt = 0;
    let captureTarget: HTMLInputElement | null = null;
    let captureValue = "";

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable='true']") &&
        !target.closest("[data-barcode-capture]")
      ) {
        return;
      }

      const now = Date.now();
      if (now - lastAt > 200) {
        buffer = "";
        captureTarget =
          target instanceof HTMLInputElement &&
          target.hasAttribute("data-barcode-capture")
            ? target
            : null;
        captureValue = captureTarget?.value ?? "";
      }
      lastAt = now;

      if (event.key === "Enter") {
        const barcode = buffer.trim();
        buffer = "";
        if (barcode.length >= 4) {
          event.preventDefault();
          if (captureTarget && target === captureTarget) {
            const setValue = Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            )?.set?.bind(captureTarget);
            setValue?.(captureValue);
            captureTarget.dispatchEvent(new Event("input", { bubbles: true }));
          }
          onScanRef.current(barcode);
        }
        captureTarget = null;
        captureValue = "";
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        buffer += event.key;
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return <span className="sr-only">Count scanner ready</span>;
}

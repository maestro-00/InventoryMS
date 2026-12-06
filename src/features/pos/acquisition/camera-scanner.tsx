import { memo, useEffect, useRef, useState, type FormEvent } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

function nativeDetector(): BarcodeDetectorLike | null {
  const Ctor = (globalThis as { BarcodeDetector?: new () => BarcodeDetectorLike })
    .BarcodeDetector;
  return Ctor ? new Ctor() : null;
}

export const CameraScanner = memo(function CameraScanner({
  onScan,
}: {
  onScan: (barcode: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [recovery, setRecovery] = useState<"denied" | "missing" | "unavailable" | null>(
    null,
  );
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, []);

  useEffect(() => {
    if (recovery) document.getElementById("typed-barcode")?.focus();
  }, [recovery]);

  async function startCamera() {
    setRecovery(null);
    const detector = nativeDetector();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch {
          // Scanning still works when autoplay is blocked; camera access is separate.
        }
      }
      setRunning(true);
      if (detector) {
        const found = await detector.detect(
          videoRef.current ?? document.createElement("video"),
        );
        const value = found.find((item) => item.rawValue)?.rawValue;
        if (value) {
          onScan(value);
          stopCamera();
        }
        return;
      }
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeOnceFromVideoDevice(
        undefined,
        videoRef.current ?? undefined,
      );
      if (result.getText()) onScan(result.getText());
      stopCamera();
    } catch (error) {
      stopCamera();
      const name = error instanceof Error ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setRecovery("denied");
      else if (name === "NotFoundError" || name === "OverconstrainedError")
        setRecovery("missing");
      else setRecovery("unavailable");
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    streamRef.current = null;
    setRunning(false);
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    if (typed.trim() !== "") onScan(typed.trim());
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="outline" onClick={() => void startCamera()}>
        Scan with camera
      </Button>
      <video
        ref={videoRef}
        className={running ? "h-40 w-full rounded-md" : "hidden"}
        muted
      />
      {recovery ? (
        <form className="flex flex-col gap-2" onSubmit={submitTyped}>
          <p role="status">
            {recovery === "denied"
              ? "Camera permission was denied. Allow camera access or type the barcode instead."
              : recovery === "missing"
                ? "No usable camera was found. Connect a camera or type the barcode instead."
                : "The camera could not start. Check that it is available, or type the barcode instead."}
          </p>
          <TextField
            id="typed-barcode"
            label="Type the barcode"
            data-barcode-capture=""
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
          <Button type="submit" variant="outline">
            Add typed barcode
          </Button>
        </form>
      ) : null}
    </div>
  );
});

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { enrollTwoFactor } from "../../staff/api/staff-api";
import { verifyTwoFactor } from "../../auth/api/auth-api";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";

export function TwoFactorSettings() {
  const enroll = useMutation({ mutationFn: enrollTwoFactor });
  const verify = useMutation({ mutationFn: verifyTwoFactor });
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState(false);
  const problem = toProblem(verify.error ?? enroll.error);

  return (
    <section aria-label="Two-factor authentication" className="space-y-3">
      <h2>Two-factor authentication</h2>
      <p>
        Enroll only on a device you control. Scan the setup URI or enter the shared key
        in your authenticator, then verify a current code before signing out. This setup
        flow does not issue recovery codes; keep access to your authenticator.
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {verified ? (
        <p role="status">Two-factor authentication is verified and enabled.</p>
      ) : null}
      <Button
        type="button"
        onClick={() => {
          enroll.mutate();
        }}
        disabled={enroll.isPending}
      >
        {enroll.isPending ? "Starting enrollment…" : "Enroll 2FA"}
      </Button>
      {enroll.data && !verified ? (
        <div>
          <p role="status">2FA enrollment started.</p>
          <p>
            Confirm the authenticator setup before signing out. If setup fails, enroll
            again from this account.
          </p>
          <p>Shared key: {enroll.data.sharedKey}</p>
          <p className="break-all">{enroll.data.authenticatorUri}</p>
          <label className="block" htmlFor="authenticator-code">
            Authenticator code
          </label>
          <input
            id="authenticator-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
            }}
          />
          <Button
            type="button"
            disabled={verify.isPending || !code.trim()}
            onClick={() => {
              verify.mutate(code.trim(), {
                onSuccess: () => {
                  setCode("");
                  setVerified(true);
                  enroll.reset();
                },
              });
            }}
          >
            {verify.isPending ? "Verifying setup…" : "Verify setup"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

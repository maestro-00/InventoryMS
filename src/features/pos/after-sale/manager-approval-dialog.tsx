import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../shared/ui/dialog";
import { requestApproval, verifyApproval } from "./api/approval-api";
import type { AfterSaleReviewRequest } from "./api/after-sale-api";

function isExpired(expiresAt: string | null | undefined): boolean {
  return !expiresAt || Date.parse(expiresAt) <= Date.now();
}

export function ManagerApprovalDialog({
  open,
  onOpenChange,
  reviewId,
  review,
  operationKind,
  idempotencyKey,
  onApproved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reviewId: string;
  review: AfterSaleReviewRequest;
  operationKind: "return" | "exchange" | "void";
  idempotencyKey: string;
  onApproved: (approvalId: string) => void;
}) {
  const [managerEmail, setManagerEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const resetOnClose = () => {
    setPassword("");
    setTwoFactorCode("");
    setChallengeId(null);
    setApprovalNotice(null);
  };
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetOnClose();
      request.reset();
      verify.reset();
    }
    onOpenChange(nextOpen);
  };
  const request = useMutation({
    mutationFn: requestApproval,
    onSuccess: (result) => {
      if (result.status === "approved" && result.approvalId) {
        if (isExpired(result.expiresAt)) {
          setApprovalNotice(
            "This approval has expired. Request a fresh review and approval.",
          );
          return;
        }
        onApproved(result.approvalId);
        handleOpenChange(false);
        return;
      }
      if (isExpired(result.expiresAt)) {
        setApprovalNotice(
          "This manager challenge has expired. Request a fresh review and approval.",
        );
        return;
      }
      setPassword("");
      setChallengeId(result.challengeId ?? null);
    },
  });
  const verify = useMutation({
    mutationFn: () => {
      if (!challengeId)
        throw new Error("Request a manager challenge before entering a code.");
      return verifyApproval(challengeId, twoFactorCode);
    },
    onSuccess: (result) => {
      if (result.status === "approved" && result.approvalId) {
        if (isExpired(result.expiresAt)) {
          setApprovalNotice(
            "This approval has expired. Request a fresh review and approval.",
          );
          return;
        }
        onApproved(result.approvalId);
        handleOpenChange(false);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (challengeId) {
      verify.mutate();
      return;
    }
    request.mutate({
      reviewId,
      review,
      operationKind,
      idempotencyKey,
      managerEmail,
      password,
    });
  }

  const problem = toProblem(request.error ?? verify.error);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Manager approval</DialogTitle>
          <DialogDescription>
            A manager must verify these exact reviewed terms. The cashier stays signed
            in.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          {problem ? <ProblemSummary problem={problem} /> : null}
          {approvalNotice ? <p role="alert">{approvalNotice}</p> : null}
          {!challengeId ? (
            <>
              <TextField
                label="Manager email"
                type="email"
                autoComplete="username"
                required
                value={managerEmail}
                onChange={(event) => {
                  setManagerEmail(event.target.value);
                }}
              />
              <TextField
                label="Manager password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
              />
            </>
          ) : (
            <TextField
              label="Manager two-factor code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={twoFactorCode}
              onChange={(event) => {
                setTwoFactorCode(event.target.value);
              }}
            />
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                request.isPending ||
                verify.isPending ||
                (challengeId
                  ? !twoFactorCode.trim()
                  : !managerEmail.trim() || !password)
              }
            >
              {request.isPending || verify.isPending
                ? "Verifying…"
                : challengeId
                  ? "Verify code"
                  : "Verify manager"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { acceptInvitation, InvitationAcceptanceError } from "../api/staff-api";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";

export function AcceptInvitationForm({
  userId,
  token,
}: {
  userId: string;
  token: string;
}) {
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => acceptInvitation({ userId, token, password }),
  });
  const problem = toProblem(mutation.error);
  const invitationError =
    mutation.error instanceof InvitationAcceptanceError ? mutation.error.kind : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <form aria-label="Accept invitation" className="space-y-3" onSubmit={submit}>
      <h2>Set your password</h2>
      {invitationError ? (
        <ProblemSummary
          title={
            invitationError === "expired"
              ? "Invitation expired"
              : invitationError === "invalid"
                ? "Invitation could not be verified"
                : "Invitation could not be accepted"
          }
          messages={[
            invitationError === "expired"
              ? "This invitation has expired or is no longer valid."
              : invitationError === "invalid"
                ? "We could not verify this invitation. Check the link or ask the business owner to send a new invitation."
                : "The service could not accept this invitation right now. Try again.",
            "Ask the business owner to send a new invitation if you still need access.",
          ]}
          action={<a href="/login">Back to sign in</a>}
        />
      ) : problem ? (
        <ProblemSummary
          problem={problem}
          action={<a href="/login">Back to sign in</a>}
        />
      ) : null}
      <TextField
        label="Choose password"
        type="password"
        required
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <Button type="submit" disabled={mutation.isPending}>
        Accept invitation
      </Button>
      {mutation.isSuccess ? (
        <p role="status">Invitation accepted. You can sign in.</p>
      ) : null}
    </form>
  );
}

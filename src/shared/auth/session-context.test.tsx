import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { authSessionFixture } from "../../../tests/fixtures/domain";
import { SessionManager } from "./session-manager";
import { SessionProvider, useSession } from "./session-context";

function SessionLabel() {
  const { session, accessToken, recoveryNotice } = useSession();
  return (
    <p>
      {session?.userId ?? "anonymous"} {accessToken ?? "none"}
      {recoveryNotice ? <span>{recoveryNotice}</span> : null}
    </p>
  );
}

function SessionGuard() {
  let message = "inside";
  try {
    useSession();
  } catch (error) {
    message = error instanceof Error ? error.message : "failed";
  }
  return <p>{message}</p>;
}

describe("session context", () => {
  it("exposes the memory session to descendants", () => {
    const manager = new SessionManager({ origin: "http://localhost:5088" });
    manager.setSession({
      ...authSessionFixture,
      permissions: [...authSessionFixture.permissions],
      locationScope: [...authSessionFixture.locationScope],
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });
    render(
      <SessionProvider manager={manager}>
        <SessionLabel />
      </SessionProvider>,
    );
    expect(
      screen.getByText(`${authSessionFixture.userId} access-token`),
    ).toBeInTheDocument();
  });

  it("throws when useSession is used outside the provider", () => {
    render(<SessionGuard />);
    expect(screen.getByText(/SessionProvider/)).toBeInTheDocument();
  });

  it("explains the restoring state", () => {
    const manager = new SessionManager({ origin: "http://localhost:5088" });
    render(
      <SessionProvider manager={manager}>
        <SessionLabel />
      </SessionProvider>,
    );
    expect(
      screen.getByText(
        "Your sign-in has ended. Sign in again; offline sale records remain on this device.",
      ),
    ).toBeInTheDocument();
  });
});

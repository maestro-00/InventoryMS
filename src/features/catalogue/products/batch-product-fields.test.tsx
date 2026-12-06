import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BatchProductFields } from "./batch-product-fields";

describe("BatchProductFields", () => {
  it("renders nothing when batch tracking is disabled", () => {
    const { container } = render(<BatchProductFields enabled={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows batch receipt guidance when enabled", () => {
    render(<BatchProductFields enabled />);
    expect(screen.getByText(/batch tracking/i)).toBeInTheDocument();
    expect(screen.getByText(/earliest expiry date first/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/manufacture date/i)).toBeDisabled();
    expect(screen.getByLabelText(/expiry date/i)).toBeDisabled();
  });
});

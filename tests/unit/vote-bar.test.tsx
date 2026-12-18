
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

const useSessionMock = vi.fn();
vi.mock("@/lib/ui/session", () => ({
  useSession: () => useSessionMock(),
}));

const apiFetchMock = vi.fn();
vi.mock("@/lib/ui/api", () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  ApiClientError: class ApiClientError extends Error {},
}));

let VoteBar: typeof import("@/components/VoteBar").VoteBar;
beforeEach(async () => {
  vi.clearAllMocks();
  ({ VoteBar } = await import("@/components/VoteBar"));
});

describe("VoteBar", () => {
  it("shows an error when unauthenticated user clicks vote", async () => {
    useSessionMock.mockReturnValue({ session: null });
    render(<VoteBar grumpId="g1" initialScore={3} />);
    fireEvent.click(screen.getByLabelText("Upvote"));
    expect(await screen.findByText(/Register or sign in to vote/i)).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it("posts the vote and updates the score when authenticated", async () => {
    useSessionMock.mockReturnValue({ session: { apiKey: "KEY" } });
    apiFetchMock.mockResolvedValue({ score: 4 });
    render(<VoteBar grumpId="g1" initialScore={3} />);
    fireEvent.click(screen.getByLabelText("Upvote"));
    await waitFor(() => expect(screen.getByText("4")).toBeInTheDocument());
    expect(apiFetchMock).toHaveBeenCalledWith(
      "/api/v1/grumps/g1/vote",
      expect.objectContaining({ method: "POST" }),
      "KEY",
    );
    expect(refresh).toHaveBeenCalled();
  });
});

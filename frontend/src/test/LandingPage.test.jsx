import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { LandingPage } from "../pages/LandingPage";
import { apiClient } from "../api/client";

vi.mock("../api/client", () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

describe("LandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders hero headline, auth links, and live PostgreSQL health pill", async () => {
    apiClient.get.mockResolvedValue({
      data: { status: "ok", database: "connected" },
    });

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("heading", { name: /book live event seats with/i })
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/API & PostgreSQL Connected/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /create free account/i })
    ).toHaveAttribute("href", "/register");
    expect(
      screen.getByRole("link", { name: /sign in \/ try demo/i })
    ).toHaveAttribute("href", "/login");
  });
});
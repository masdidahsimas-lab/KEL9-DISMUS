
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  delete: vi.fn(),
  eq: vi.fn(),
}));

vi.mock("./src/lib/supabase.js", () => ({
  supabase: {
    from: mocks.from,
  },
}));

import { deleteStock } from "./src/services/stockService.js";

describe("White Box Testing - deleteStock()", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.from.mockReturnValue({
      delete: mocks.delete,
    });

    mocks.delete.mockReturnValue({
      eq: mocks.eq,
    });

    mocks.eq.mockResolvedValue({
      data: null,
      error: null,
    });
  });

  it("P1 - ID kosong (null)", async () => {
    const result = await deleteStock(null);

    console.log("P1:", result.error.message);

    expect(result.data).toBeNull();
    expect(result.error.message).toBe("ID bahan tidak valid.");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("P2 - ID valid, melakukan delete", async () => {
    const result = await deleteStock(1);

    console.log("P2: Proses delete berhasil disimulasikan");
    console.log("Output:", result);

    expect(mocks.from).toHaveBeenCalledWith("stok_bahan_baku");
    expect(mocks.delete).toHaveBeenCalled();
    expect(mocks.eq).toHaveBeenCalledWith("id", 1);
    expect(result.error).toBeNull();
  });
});

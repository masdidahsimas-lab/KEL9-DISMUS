
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
}));

vi.mock("./src/lib/supabase.js", () => ({
  supabase: {
    from: mocks.from,
  },
}));

import { saveStock } from "./src/services/stockService.js";

describe("White Box Testing - saveStock()", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.from.mockReturnValue({
      update: mocks.update,
      insert: mocks.insert,
    });

    mocks.update.mockReturnValue({
      eq: mocks.eq,
    });

    mocks.eq.mockReturnValue({
      select: mocks.select,
    });

    mocks.insert.mockReturnValue({
      select: mocks.select,
    });

    mocks.select.mockReturnValue({
      single: mocks.single,
    });

    mocks.single.mockResolvedValue({
      data: { id: 1, nama_bahan: "Tepung", jumlah_stok: 10 },
      error: null,
    });
  });

  it("P1 - Nama bahan kosong", async () => {
    const result = await saveStock({
      nama_bahan: "",
      jumlah_stok: 10,
    });

    console.log("P1:", result.error.message);

    expect(result.data).toBeNull();
    expect(result.error.message).toBe("Nama bahan wajib diisi.");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("P2 - Jumlah stok negatif", async () => {
    const result = await saveStock({
      nama_bahan: "Tepung",
      jumlah_stok: -1,
    });

    console.log("P2:", result.error.message);

    expect(result.data).toBeNull();
    expect(result.error.message).toBe("Jumlah stok tidak valid.");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("P3 - Data valid dengan ID, melakukan update", async () => {
    const result = await saveStock(
      {
        nama_bahan: "Tepung",
        jumlah_stok: 10,
        satuan: "kg",
      },
      1
    );

    console.log("P3: Proses update berhasil disimulasikan");
    console.log("Output:", result);

    expect(mocks.from).toHaveBeenCalledWith("stok_bahan_baku");
    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.eq).toHaveBeenCalledWith("id", 1);
    expect(result.error).toBeNull();
  });

  it("P4 - Data valid tanpa ID, melakukan insert", async () => {
    const result = await saveStock({
      nama_bahan: "Tepung",
      jumlah_stok: 10,
      satuan: "kg",
    });

    console.log("P4: Proses insert berhasil disimulasikan");
    console.log("Output:", result);

    expect(mocks.from).toHaveBeenCalledWith("stok_bahan_baku");
    expect(mocks.insert).toHaveBeenCalled();
    expect(result.error).toBeNull();
  });
});

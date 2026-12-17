import { describe, test, expect, vi, beforeEach } from "vitest";
import { getMenus, saveMenu, deleteMenu } from "./src/services/menuService";
import { supabase } from "./src/lib/supabase";

vi.mock("./src/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe("Modul 4: Unit Testing menuService.js", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("Positive: Berhasil menambah menu baru (insert) saat ID tidak diberikan", async () => {
    const insertMock = vi.fn().mockResolvedValue({
      data: [{ id: 1, nama_menu: "Dimsum Mentai", harga: 25000 }],
      error: null,
    });
    supabase.from.mockReturnValue({ insert: insertMock });

    const payload = { nama_menu: "Dimsum Mentai", harga: 25000 };
    const result = await saveMenu(payload);

    expect(supabase.from).toHaveBeenCalledWith("menus");
    expect(insertMock).toHaveBeenCalledWith(payload);
    expect(result.error).toBeNull();
  });

  test("Negative: Mengembalikan error database saat data menu tidak valid/ditolak", async () => {
    const insertMock = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "null value in column nama_menu violates not-null constraint" },
    });
    supabase.from.mockReturnValue({ insert: insertMock });

    const result = await saveMenu({ nama_menu: null, harga: -5000 });
    expect(result.data).toBeNull();
    expect(result.error).not.toBeNull();
  });

  test("Edge Case: Berhasil memperbarui menu (update) dengan harga 0 (menu promo/gratis)", async () => {
    const eqMock = vi.fn().mockResolvedValue({ data: [{ id: 5 }], error: null });
    const updateMock = vi.fn(() => ({ eq: eqMock }));
    supabase.from.mockReturnValue({ update: updateMock });

    const result = await saveMenu({ nama_menu: "Free Teh Tawar", harga: 0 }, 5);

    expect(updateMock).toHaveBeenCalledWith({ nama_menu: "Free Teh Tawar", harga: 0 });
    expect(eqMock).toHaveBeenCalledWith("id", 5);
    expect(result.error).toBeNull();
  });

  test("Tambahan Coverage: Mengambil daftar menu (getMenus) dan menghapus menu (deleteMenu)", async () => {
    const orderMock = vi.fn().mockResolvedValue({ data: [{ id: 1 }], error: null });
    const selectMock = vi.fn(() => ({ order: orderMock }));
    const deleteEqMock = vi.fn().mockResolvedValue({ error: null });
    const deleteMock = vi.fn(() => ({ eq: deleteEqMock }));

    supabase.from.mockReturnValue({
      select: selectMock,
      delete: deleteMock,
    });

    const resGet = await getMenus();
    expect(resGet.error).toBeNull();

    const resDelete = await deleteMenu(1);
    expect(deleteEqMock).toHaveBeenCalledWith("id", 1);
    expect(resDelete.error).toBeNull();
  });
});

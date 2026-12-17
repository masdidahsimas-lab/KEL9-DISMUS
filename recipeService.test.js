import { describe, test, expect, vi, beforeEach } from "vitest";
import {
  getMenusWithPortions,
  saveMenuRecipe,
  deductMenuPortions,
  clearMenuRecipe,
} from "./src/services/recipeService";
import { supabase } from "./src/lib/supabase";

vi.mock("./src/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe("Modul 5: Unit Testing recipeService.js", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("Positive: Berhasil menyimpan resep baru dan memotong stok bahan baku", async () => {
    const bahanUpdateMock = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }));
    const menuUpdateMock = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }));
    const insertResepMock = vi.fn().mockResolvedValue({ error: null });

    supabase.from.mockImplementation((table) => {
      if (table === "stok_bahan_baku") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { jumlah_stok: 5.0 }, error: null }),
            }),
          }),
          update: bahanUpdateMock,
        };
      }
      if (table === "menus") {
        return { update: menuUpdateMock };
      }
      if (table === "menu_bahan_baku") {
        return {
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          insert: insertResepMock,
        };
      }
    });

    const result = await saveMenuRecipe(
      1,
      [{ bahan_id: 10, jumlah_dibutuhkan: 1.5 }],
      { pcs_per_adonan: 20, pcs_per_porsi: 4 },
      true
    );

    expect(result).toBe(true);
    expect(menuUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ stok_porsi: 5 })
    );
    expect(insertResepMock).toHaveBeenCalledTimes(1);
  });

  test("Negative: Melempar error jika gagal menghapus mapping resep lama di database", async () => {
    supabase.from.mockImplementation((table) => {
      if (table === "menus") {
        return { update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) };
      }
      if (table === "menu_bahan_baku") {
        return {
          delete: () => ({
            eq: vi.fn().mockResolvedValue({ error: new Error("Gagal menghapus resep lama") }),
          }),
        };
      }
    });

    await expect(
      saveMenuRecipe(1, [], { pcs_per_adonan: 10, pcs_per_porsi: 2 }, false)
    ).rejects.toThrow("Gagal menghapus resep lama");
  });

  test("Edge Case: Menyimpan resep tanpa memotong stok bahan baku dan takaran desimal", async () => {
    const bahanSelectMock = vi.fn();
    const insertResepMock = vi.fn().mockResolvedValue({ error: null });

    supabase.from.mockImplementation((table) => {
      if (table === "stok_bahan_baku") {
        return { select: bahanSelectMock };
      }
      if (table === "menus") {
        return { update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) };
      }
      if (table === "menu_bahan_baku") {
        return {
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          insert: insertResepMock,
        };
      }
    });

    const result = await saveMenuRecipe(
      2,
      [{ bahan_id: 7, jumlah_dibutuhkan: 0.25 }],
      { pcs_per_adonan: 10, pcs_per_porsi: 3 },
      false
    );

    expect(result).toBe(true);
    expect(bahanSelectMock).not.toHaveBeenCalled();
    expect(insertResepMock).toHaveBeenCalledWith([
      { menu_id: 2, bahan_id: 7, jumlah_dibutuhkan: 0.25 },
    ]);
  });

  test("Tambahan Coverage: Mengambil menu dengan porsi, memotong porsi, dan reset resep", async () => {
    const updateMenuEq = vi.fn().mockResolvedValue({ error: null });
    const deleteResepEq = vi.fn().mockResolvedValue({ error: null });

    supabase.from.mockImplementation((table) => {
      if (table === "menus") {
        return {
          select: () => ({
            order: async () => ({
              data: [
                {
                  id: 1,
                  pcs_per_adonan: 20,
                  pcs_per_porsi: 4,
                  stok_porsi: 5,
                  menu_bahan_baku: [{ id: 1 }],
                },
              ],
              error: null,
            }),
            eq: () => ({
              single: async () => ({ data: { stok_porsi: 5 }, error: null }),
            }),
          }),
          update: () => ({ eq: updateMenuEq }),
        };
      }
      if (table === "menu_bahan_baku") {
        return {
          delete: () => ({ eq: deleteResepEq }),
        };
      }
    });

    const menus = await getMenusWithPortions();
    expect(menus[0].has_recipe).toBe(true);

    await deductMenuPortions([{ menu_id: 1, jumlah: 2 }]);
    expect(updateMenuEq).toHaveBeenCalledWith("id", 1);

    const cleared = await clearMenuRecipe(1);
    expect(cleared).toBe(true);
  });
});

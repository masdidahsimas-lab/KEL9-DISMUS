import { describe, test, expect, vi, beforeEach } from "vitest";
import { createOrder } from "./src/services/orderService";
import { supabase } from "./src/lib/supabase";

vi.mock("./src/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe("Modul 3: Unit Testing orderService.js - createOrder()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("Positive: Berhasil membuat pesanan & pembayaran valid lalu memotong stok porsi", async () => {
    const updateEqMock = vi.fn().mockResolvedValue({ error: null });

    supabase.from.mockImplementation((table) => {
      if (table === "menus") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 1, nama_menu: "Dimsum Ayam", stok_porsi: 10 },
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: updateEqMock }),
        };
      }
      if (table === "pesanan") {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: 99, total_harga: 30000, status: "Menunggu" },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        insert: async () => ({ error: null }),
      };
    });

    const result = await createOrder({
      pelanggan_id: "cust-1",
      metode_pembayaran: "QRIS",
      items: [{ menu_id: 1, jumlah: 2, harga_satuan: 15000 }],
    });

    expect(result.error).toBeNull();
    expect(result.data.id).toBe(99);
    expect(updateEqMock).toHaveBeenCalledWith("id", 1);
  });

  test("Negative: Gagal membuat pesanan jika pengguna belum login atau keranjang kosong", async () => {
    const resBelumLogin = await createOrder({ pelanggan_id: null, items: [] });
    expect(resBelumLogin.error.message).toBe("Pengguna belum login.");

    const resKosong = await createOrder({ pelanggan_id: "cust-1", items: [] });
    expect(resKosong.error.message).toBe("Keranjang masih kosong.");
  });

  test("Edge Case: Jumlah beli sama persis dengan sisa stok porsi (stok menjadi tepat 0)", async () => {
    const updateMock = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }));

    supabase.from.mockImplementation((table) => {
      if (table === "menus") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 2, nama_menu: "Dimsum Udang", stok_porsi: 3 },
                error: null,
              }),
            }),
          }),
          update: updateMock,
        };
      }
      if (table === "pesanan") {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 100 }, error: null }),
            }),
          }),
        };
      }
      return { insert: async () => ({ error: null }) };
    });

    const result = await createOrder({
      pelanggan_id: "cust-1",
      items: [{ menu_id: 2, jumlah: 3, harga_satuan: 20000 }],
    });

    expect(result.error).toBeNull();
    expect(updateMock).toHaveBeenCalledWith({ stok_porsi: 0 });
  });
});

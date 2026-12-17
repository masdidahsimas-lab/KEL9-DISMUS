import { describe, test, expect, vi, beforeEach } from "vitest";
import { loginUser, registerUser } from "./src/services/authService";
import { supabase } from "./src/lib/supabase";

vi.mock("./src/lib/supabase", () => ({
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
    },
    from: vi.fn(),
  },
}));

describe("Modul 1 & 2: Unit Testing authService.js", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================
  // FUNGSI 1: loginUser() - Modul Login
  // ==========================================
  describe("loginUser()", () => {
    test("Positive: Berhasil login dengan email dan password valid", async () => {
      supabase.auth.signInWithPassword.mockResolvedValue({
        data: { user: { id: "user-123", user_metadata: {} } },
        error: null,
      });

      supabase.from.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "user-123", nama_lengkap: "Budi", role: "pelanggan" },
              error: null,
            }),
          }),
        }),
      });

      const result = await loginUser("budi@mail.com", "rahasia123");
      expect(result.error).toBeNull();
      expect(result.data.user.profile.nama_lengkap).toBe("Budi");
      expect(result.data.user.isOwnerOrManager).toBe(false);
    });

    test("Negative: Gagal login jika password salah atau akun tidak ditemukan", async () => {
      supabase.auth.signInWithPassword.mockResolvedValue({
        data: { user: null },
        error: new Error("Invalid login credentials"),
      });

      const result = await loginUser("salah@mail.com", "passwordsalah");
      expect(result.data).toBeNull();
      expect(result.error.message).toBe("Invalid login credentials");
    });

    test("Edge Case: Email memiliki spasi berlebih di awal/akhir dan role manager", async () => {
      supabase.auth.signInWithPassword.mockResolvedValue({
        data: { user: { id: "mgr-1", user_metadata: { role: "manager" } } },
        error: null,
      });

      supabase.from.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      });

      const result = await loginUser("  manager@mail.com  ", "123456");
      expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: "manager@mail.com",
        password: "123456",
      });
      expect(result.data.user.isOwnerOrManager).toBe(true);
    });
  });

  // ==========================================
  // FUNGSI 2: registerUser() - Modul Register
  // ==========================================
  describe("registerUser()", () => {
    test("Positive: Berhasil mendaftarkan pelanggan baru dan menyimpan profil", async () => {
      supabase.auth.signUp.mockResolvedValue({
        data: { user: { id: "new-user-1" } },
        error: null,
      });

      const insertMock = vi.fn().mockResolvedValue({ error: null });
      supabase.from.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
        insert: insertMock,
      });

      const result = await registerUser("siti@mail.com", "pass123", "Siti Aminah");
      expect(result.error).toBeNull();
      expect(insertMock).toHaveBeenCalledTimes(1);
    });

    test("Negative: Gagal register jika nama, email, atau password kosong", async () => {
      const result = await registerUser("   ", "", "Siti");
      expect(result.data).toBeNull();
      expect(result.error.message).toBe("Nama, email, dan password wajib diisi.");
    });

    test("Edge Case: Profil user sudah ada di database sehingga tidak insert duplikat", async () => {
      supabase.auth.signUp.mockResolvedValue({
        data: { user: { id: "existing-1" } },
        error: null,
      });

      const insertMock = vi.fn();
      supabase.from.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: "existing-1" }, error: null }),
          }),
        }),
        insert: insertMock,
      });

      const result = await registerUser("lama@mail.com", "pass123", "User Lama");
      expect(result.error).toBeNull();
      expect(insertMock).not.toHaveBeenCalled();
    });
  });
});

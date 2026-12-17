import { useState, useEffect } from "react";
import {
  X,
  Lock,
  Mail,
  User,
  LoaderCircle,
  KeyRound,
  ArrowLeft,
} from "lucide-react";
import Swal from "sweetalert2";
import {
  loginUser,
  registerUser,
  loginWithGoogle,
} from "../services/authService";
import { supabase } from "../lib/supabase";
import { validateInput } from "../utils/validation";

const hasRecoveryParam = () => {
  if (typeof window === "undefined") return false;
  return (
    window.location.hash.includes("type=recovery") ||
    window.location.search.includes("mode=reset-password")
  );
};

export default function AuthModal({ open, onClose, onSuccess, onError }) {
  const initialRecovery = hasRecoveryParam();

  // mode: "login" | "register" | "forgot" | "recovery"
  const [mode, setMode] = useState(initialRecovery ? "recovery" : "login");
  const [isRecoveryMode, setIsRecoveryMode] = useState(initialRecovery);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    const resetLoadingState = () => {
      setLoading(false);
      setGoogleLoading(false);
    };

    if (!open && !isRecoveryMode) {
      resetLoadingState();
    }

    window.addEventListener("pageshow", resetLoadingState);
    return () => window.removeEventListener("pageshow", resetLoadingState);
  }, [open, isRecoveryMode]);

  useEffect(() => {
    if (hasRecoveryParam()) {
      setMode("recovery");
      setIsRecoveryMode(true);
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("recovery");
        setIsRecoveryMode(true);
        setPassword("");
        setConfirmPassword("");
        setFieldErrors({});
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  if (!open && !isRecoveryMode) return null;

  const isRegister = mode === "register";
  const isForgot = mode === "forgot";
  const isRecovery = mode === "recovery";

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setPassword("");
    setConfirmPassword("");
    setFieldErrors({});
  };

  const handleCloseModal = () => {
    if (loading || googleLoading || isRecovery) return;
    setMode("login");
    setFieldErrors({});
    onClose?.();
  };

  const handleCancelRecovery = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await supabase.auth.signOut();
      window.history.replaceState(null, "", window.location.pathname);
      setIsRecoveryMode(false);
      switchMode("login");
    } finally {
      setLoading(false);
    }
  };

  const validateSingleField = (name, value, currentPassword = password) => {
    if (name === "fullName" && isRegister) {
      return validateInput({
        field: "Nama lengkap",
        value,
        required: true,
        type: "string",
        minLength: 2,
        format: /^[A-Za-zÀ-ÖØ-öø-ÿ\s.'-]+$/,
      });
    }
    if (name === "email" && !isRecovery) {
      return validateInput({
        field: "Email",
        value,
        required: true,
        type: "email",
      });
    }
    if (name === "password" && !isForgot) {
      return validateInput({
        field: "Password",
        value,
        required: true,
        type: "string",
        minLength: 6,
      });
    }
    if (name === "confirmPassword" && isRecovery) {
      if (!value) return "Konfirmasi password wajib diisi.";
      if (value !== currentPassword) return "Konfirmasi password tidak cocok.";
    }
    return null;
  };

  const handleFieldChange = (name, value) => {
    if (name === "fullName") setFullName(value);
    if (name === "email") setEmail(value);
    if (name === "password") {
      setPassword(value);
      if (isRecovery && confirmPassword) {
        const confirmErr = validateSingleField(
          "confirmPassword",
          confirmPassword,
          value
        );
        setFieldErrors((prev) => ({
          ...prev,
          confirmPassword: confirmErr || null,
        }));
      }
    }
    if (name === "confirmPassword") setConfirmPassword(value);

    const err = validateSingleField(name, value);
    setFieldErrors((prev) => ({ ...prev, [name]: err || null }));
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    const { error } = await loginWithGoogle();

    if (error) {
      setGoogleLoading(false);
      Swal.fire({
        icon: "error",
        title: "Gagal Login Google",
        text:
          error.message ||
          "Terjadi kesalahan saat menghubungkan ke akun Google.",
        confirmButtonColor: "#d97706",
      });
    }
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;

    const errors = {};

    if (isRegister) {
      const fullNameError = validateSingleField("fullName", fullName);
      if (fullNameError) errors.fullName = fullNameError;
    }

    if (!isRecovery) {
      const emailError = validateSingleField("email", email);
      if (emailError) errors.email = emailError;
    }

    if (!isForgot) {
      const passwordError = validateSingleField("password", password);
      if (passwordError) errors.password = passwordError;
    }

    if (isRecovery) {
      const confirmError = validateSingleField(
        "confirmPassword",
        confirmPassword
      );
      if (confirmError) errors.confirmPassword = confirmError;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      Swal.fire({
        icon: "warning",
        title: "Form Wajib Diisi Lengkap",
        text: Object.values(errors)[0],
        confirmButtonColor: "#d97706",
      });
      return;
    }

    setLoading(true);
    setFieldErrors({});

    try {
      // 1. Mode Lupa Password -> Kirim tautan reset ke email
      if (isForgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          {
            redirectTo: `${window.location.origin}/?mode=reset-password`,
          }
        );

        if (error) {
          throw new Error(
            error.message || "Gagal mengirim email reset password."
          );
        }

        setLoading(false);
        await Swal.fire({
          icon: "success",
          title: "Link Reset Terkirim!",
          text: `Silakan buka email ${email.trim()} (cek juga folder Spam) dan klik tautan untuk mengubah password.`,
          confirmButtonColor: "#d97706",
        });

        switchMode("login");
        return;
      }

      // 2. Mode Recovery -> Simpan password baru lalu paksa login ulang
      if (isRecovery) {
        const { error } = await supabase.auth.updateUser({
          password,
        });

        if (error) {
          throw new Error(error.message || "Gagal memperbarui password.");
        }

        window.history.replaceState(null, "", window.location.pathname);
        await supabase.auth.signOut();
        setLoading(false);

        await Swal.fire({
          icon: "success",
          title: "Password Berhasil Diubah!",
          text: "Silakan masuk kembali menggunakan email dan password baru Anda.",
          confirmButtonColor: "#d97706",
        });

        setIsRecoveryMode(false);
        switchMode("login");
        return;
      }

      // 3. Mode Login / Register
      const res = isRegister
        ? await registerUser(email.trim(), password, fullName.trim())
        : await loginUser(email.trim(), password);

      if (res?.error) {
        const rawMsg = res.error.message || "Gagal melakukan autentikasi.";
        onError?.(`Autentikasi gagal: ${rawMsg}`);

        const displayMsg = rawMsg.includes("Invalid login credentials")
          ? "Email atau password yang Anda masukkan salah."
          : rawMsg;

        Swal.fire({
          icon: "error",
          title: isRegister ? "Gagal Mendaftar" : "Gagal Masuk",
          text: displayMsg,
          confirmButtonColor: "#d97706",
        });
        return;
      }

      if (!res?.data?.user) {
        Swal.fire({
          icon: "error",
          title: "Gagal Autentikasi",
          text: "Data pengguna tidak ditemukan.",
          confirmButtonColor: "#d97706",
        });
        return;
      }

      Swal.fire({
        icon: "success",
        title: isRegister ? "Registrasi Berhasil!" : "Berhasil Masuk!",
        text: isRegister
          ? "Akun Anda berhasil dibuat. Silakan jelajahi menu."
          : `Selamat datang kembali, ${
              res.data.user.user_metadata?.full_name || res.data.user.email
            }!`,
        timer: 1800,
        showConfirmButton: false,
      });

      onSuccess?.(res.data.user);
      onClose?.();
    } catch (error) {
      const errText =
        error?.message || "Silakan coba kembali beberapa saat lagi.";
      onError?.(`Terjadi kesalahan: ${errText}`);

      Swal.fire({
        icon: "error",
        title: "Terjadi Kesalahan",
        text: errText,
        confirmButtonColor: "#d97706",
      });
    } finally {
      setLoading(false);
    }
  }

  const getInputStyle = (fieldName) =>
    `w-full rounded-xl border py-2 pl-10 pr-3 text-sm focus:outline-none focus:ring-2 ${
      fieldErrors[fieldName]
        ? "border-red-500 focus:border-red-500 focus:ring-red-500/20 text-red-900"
        : "border-stone-200 focus:border-amber-500 focus:ring-amber-500/20"
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/70 p-4 backdrop-blur-md">
      <div className="relative w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
        {!isRecovery && (
          <button
            type="button"
            onClick={handleCloseModal}
            disabled={loading || googleLoading}
            className="absolute right-4 top-4 rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600 disabled:opacity-50"
            aria-label="Tutup modal"
          >
            <X size={20} />
          </button>
        )}

        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            {isForgot || isRecovery ? (
              <KeyRound size={24} />
            ) : (
              <Lock size={24} />
            )}
          </div>

          <h3 className="text-xl font-bold text-stone-800">
            {isRecovery
              ? "Buat Password Baru"
              : isForgot
              ? "Lupa Password"
              : isRegister
              ? "Buat Akun Pelanggan"
              : "Masuk Akun"}
          </h3>

          <p className="mt-1 text-xs text-stone-500">
            {isRecovery
              ? "Masukkan password baru Anda, lalu masuk kembali ke akun."
              : isForgot
              ? "Masukkan email terdaftar untuk menerima tautan pengaturan ulang password."
              : isRegister
              ? "Daftarkan akun Anda untuk mulai memesan. Semua kolom wajib diisi."
              : "Masuk untuk melanjutkan ke akun Anda. Semua kolom wajib diisi."}
          </p>
        </div>

        {/* Tombol Login Google hanya tampil pada mode Login & Register */}
        {!isForgot && !isRecovery && (
          <>
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading || googleLoading}
              className="mb-4 flex w-full items-center justify-center gap-3 rounded-xl border border-stone-200 bg-white py-2.5 text-sm font-semibold text-stone-700 shadow-sm transition hover:bg-stone-50 active:scale-95 disabled:opacity-50"
            >
              {googleLoading ? (
                <LoaderCircle
                  className="animate-spin text-amber-600"
                  size={18}
                />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>
                {isRegister ? "Daftar dengan Google" : "Masuk dengan Google"}
              </span>
            </button>

            <div className="relative mb-4 flex items-center justify-center">
              <div className="w-full border-t border-stone-200"></div>
              <span className="absolute bg-white px-3 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                atau email
              </span>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">
                Nama Lengkap <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <User
                  className="absolute left-3 top-2.5 text-stone-400"
                  size={18}
                />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) =>
                    handleFieldChange("fullName", e.target.value)
                  }
                  onBlur={(e) => handleFieldChange("fullName", e.target.value)}
                  placeholder="Nama Anda"
                  autoComplete="name"
                  className={getInputStyle("fullName")}
                />
              </div>
              {fieldErrors.fullName && (
                <p className="mt-1 text-xs font-semibold text-red-600">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>
          )}

          {!isRecovery && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">
                Email <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Mail
                  className="absolute left-3 top-2.5 text-stone-400"
                  size={18}
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => handleFieldChange("email", e.target.value)}
                  onBlur={(e) => handleFieldChange("email", e.target.value)}
                  placeholder="nama@email.com"
                  autoComplete="email"
                  className={getInputStyle("email")}
                />
              </div>
              {fieldErrors.email && (
                <p className="mt-1 text-xs font-semibold text-red-600">
                  {fieldErrors.email}
                </p>
              )}
            </div>
          )}

          {!isForgot && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-stone-600">
                  {isRecovery ? "Password Baru" : "Password"}{" "}
                  <span className="text-rose-500">*</span>
                </label>

                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    disabled={loading || googleLoading}
                    className="text-xs font-semibold text-amber-600 hover:underline disabled:opacity-50"
                  >
                    Lupa password?
                  </button>
                )}
              </div>

              <div className="relative">
                <Lock
                  className="absolute left-3 top-2.5 text-stone-400"
                  size={18}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) =>
                    handleFieldChange("password", e.target.value)
                  }
                  onBlur={(e) => handleFieldChange("password", e.target.value)}
                  placeholder="Minimal 6 karakter"
                  autoComplete={
                    isRegister || isRecovery
                      ? "new-password"
                      : "current-password"
                  }
                  className={getInputStyle("password")}
                />
              </div>
              {fieldErrors.password && (
                <p className="mt-1 text-xs font-semibold text-red-600">
                  {fieldErrors.password}
                </p>
              )}
            </div>
          )}

          {isRecovery && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">
                Konfirmasi Password Baru{" "}
                <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Lock
                  className="absolute left-3 top-2.5 text-stone-400"
                  size={18}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) =>
                    handleFieldChange("confirmPassword", e.target.value)
                  }
                  onBlur={(e) =>
                    handleFieldChange("confirmPassword", e.target.value)
                  }
                  placeholder="Ulangi password baru"
                  autoComplete="new-password"
                  className={getInputStyle("confirmPassword")}
                />
              </div>
              {fieldErrors.confirmPassword && (
                <p className="mt-1 text-xs font-semibold text-red-600">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <LoaderCircle className="animate-spin" size={18} />
                Memproses...
              </>
            ) : isRecovery ? (
              "Simpan Password Baru"
            ) : isForgot ? (
              "Kirim Link Reset Password"
            ) : isRegister ? (
              "Daftar Akun"
            ) : (
              "Masuk & Lanjut"
            )}
          </button>
        </form>

        <div className="mt-4 text-center">
          {isRecovery ? (
            <button
              type="button"
              onClick={handleCancelRecovery}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-rose-600 hover:underline disabled:opacity-50"
            >
              <ArrowLeft size={14} />
              <span>Batalkan & Kembali ke Login</span>
            </button>
          ) : isForgot ? (
            <button
              type="button"
              onClick={() => switchMode("login")}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 hover:underline disabled:opacity-50"
            >
              <ArrowLeft size={14} />
              <span>Kembali ke halaman Masuk</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode(isRegister ? "login" : "register")}
              disabled={loading || googleLoading}
              className="text-xs font-semibold text-amber-600 hover:underline disabled:opacity-50"
            >
              {isRegister
                ? "Sudah punya akun? Masuk"
                : "Belum punya akun? Daftar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
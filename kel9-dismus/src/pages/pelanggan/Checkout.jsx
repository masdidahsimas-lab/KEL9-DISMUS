import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  QrCode,
  Banknote,
  User,
  Phone,
  FileText,
  Sparkles,
  LoaderCircle,
  ShoppingBag,
  AlertCircle,
  LogIn,
  ArrowLeft,
  Clock,
  ShieldCheck,
  X,
} from "lucide-react";
import Swal from "sweetalert2";

import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { createOrder, updateOrderStatus } from "../../services/orderService";
import { supabase } from "../../lib/supabase";
import { rupiah, formatWaktuRealtime } from "../../utils/format";

export default function Checkout({
  onOrderSuccess,
  onRefresh,
  onOpenAuth,
  onNavigate,
}) {
  const { cart, totalPrice, clearCart } = useCart();
  const { user } = useAuth();

  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [catatan, setCatatan] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [now, setNow] = useState(() => new Date());
  const [qrisModal, setQrisModal] = useState(null);

  // Guard agar embed & eksekusi sukses hanya berjalan 1x per transaksi
  const embeddedTokenRef = useRef(null);
  const finalizedOrderRef = useRef(null);
  const handlersRef = useRef({ clearCart, onRefresh, onOrderSuccess });
  handlersRef.current = { clearCart, onRefresh, onOrderSuccess };

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user && typeof onOpenAuth === "function") {
      onOpenAuth("login");
    }
  }, [user, onOpenAuth]);

  const cleanupSnap = useCallback(() => {
    embeddedTokenRef.current = null;
    try {
      if (window.snap && typeof window.snap.hide === "function") {
        window.snap.hide();
      }
    } catch {
      // Abaikan jika frame Snap sudah tertutup
    }
  }, []);

  // Fungsi terpusat untuk menyelesaikan transaksi QRIS saat status sudah Lunas/Settlement
  const finalizeQrisSuccess = useCallback(
    async (modalData) => {
      if (!modalData?.orderId) return;
      if (finalizedOrderRef.current === modalData.orderId) return;
      finalizedOrderRef.current = modalData.orderId;

      const waktuBayarRealtime = new Date().toISOString();

      const { error: errOrder } = await updateOrderStatus(
        modalData.orderId,
        "Diproses"
      );

      const { error: errPay } = await supabase
        .from("pembayaran")
        .update({
          status_pembayaran: "Lunas",
          total_bayar: modalData.nominalBayar,
          dibayar_pada: waktuBayarRealtime,
        })
        .eq("pesanan_id", modalData.orderId);

      if (errOrder || errPay) {
        console.error("Gagal update status:", errOrder || errPay);
      }

      cleanupSnap();
      setQrisModal(null);
      handlersRef.current.clearCart();

      if (typeof handlersRef.current.onRefresh === "function") {
        await handlersRef.current.onRefresh();
      }

      await Swal.fire({
        icon: "success",
        title: "Pembayaran QRIS Berhasil!",
        html: `
          <div style="font-size: 13px; color: #44403c; line-height: 1.6;">
            <p>Pesanan <strong>${modalData.kodePesanan}</strong> telah lunas dan otomatis berstatus <strong>Diproses</strong>.</p>
            <div style="margin-top: 10px; padding: 8px 12px; background: #fef3c7; border-radius: 12px; font-weight: 700; color: #92400e;">
              Waktu Tercatat: ${formatWaktuRealtime(waktuBayarRealtime)}
            </div>
          </div>
        `,
        confirmButtonColor: "#d97706",
        confirmButtonText: "Lihat Pesanan",
      });

      if (handlersRef.current.onOrderSuccess) {
        handlersRef.current.onOrderSuccess();
      }
    },
    [cleanupSnap]
  );

  // Embed Midtrans Snap ke modal
  useEffect(() => {
    if (!qrisModal?.token) return;
    if (embeddedTokenRef.current === qrisModal.token) return;

    const container = document.getElementById("midtrans-snap-embed");
    if (!container || typeof window.snap === "undefined") return;

    embeddedTokenRef.current = qrisModal.token;
    container.innerHTML = "";

    const currentModal = qrisModal;

    window.snap.embed(currentModal.token, {
      embedId: "midtrans-snap-embed",
      onSuccess: async () => {
        await finalizeQrisSuccess(currentModal);
      },
      onPending: async () => {
        if (finalizedOrderRef.current === currentModal.orderId) return;
        cleanupSnap();
        setQrisModal(null);
        handlersRef.current.clearCart();

        if (typeof handlersRef.current.onRefresh === "function") {
          await handlersRef.current.onRefresh();
        }

        await Swal.fire({
          icon: "info",
          title: "Menunggu Pembayaran QRIS",
          text: `Pesanan ${currentModal.kodePesanan} tercatat. Silakan selesaikan pembayaran QRIS Anda.`,
          confirmButtonColor: "#d97706",
        });

        if (handlersRef.current.onOrderSuccess) {
          handlersRef.current.onOrderSuccess();
        }
      },
      onError: () => {
        cleanupSnap();
        setQrisModal(null);
        Swal.fire({
          icon: "error",
          title: "Pembayaran Gagal",
          text: "Transaksi QRIS gagal diproses oleh Midtrans.",
          confirmButtonColor: "#e11d48",
        });
      },
      onClose: async () => {
        if (finalizedOrderRef.current === currentModal.orderId) return;
        cleanupSnap();
        setQrisModal(null);
        handlersRef.current.clearCart();

        if (typeof handlersRef.current.onRefresh === "function") {
          await handlersRef.current.onRefresh();
        }

        await Swal.fire({
          icon: "warning",
          title: "Pembayaran Belum Selesai",
          text: `Pesanan ${currentModal.kodePesanan} tersimpan dengan status Menunggu Pembayaran.`,
          confirmButtonColor: "#d97706",
        });

        if (handlersRef.current.onOrderSuccess) {
          handlersRef.current.onOrderSuccess();
        }
      },
    });
  }, [qrisModal, cleanupSnap, finalizeQrisSuccess]);

  // Auto-polling status Midtrans tiap 3 detik agar langsung Lunas tanpa klik "Check Status"
  useEffect(() => {
    if (!qrisModal?.kodePesanan) return;

    const currentModal = qrisModal;
    let isChecking = false;

    const pollInterval = setInterval(async () => {
      if (isChecking || finalizedOrderRef.current === currentModal.orderId) {
        return;
      }
      isChecking = true;

      try {
        const { data, error } = await supabase.functions.invoke(
          "check-midtrans-status",
          {
            body: { order_id: currentModal.kodePesanan },
          }
        );

        if (
          !error &&
          (data?.transaction_status === "settlement" ||
            data?.transaction_status === "capture")
        ) {
          clearInterval(pollInterval);
          await finalizeQrisSuccess(currentModal);
        }
      } catch {
        // Abaikan error sementara saat polling
      } finally {
        isChecking = false;
      }
    }, 3000);

    return () => clearInterval(pollInterval);
  }, [qrisModal, finalizeQrisSuccess]);

  const validatePhone = (value) => {
    const cleaned = String(value || "").trim();
    if (!cleaned) return "Nomor WhatsApp wajib diisi.";
    if (!/^[0-9+]{9,15}$/.test(cleaned)) {
      return "Masukkan nomor WhatsApp yang valid (9-15 digit angka).";
    }
    return "";
  };

  if (!user) {
    return (
      <div className="mx-auto flex min-h-[400px] max-w-md flex-col items-center justify-center px-4 py-12 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-600 shadow-inner">
          <AlertCircle size={32} />
        </div>
        <h2 className="text-xl font-black text-stone-800">Login Diperlukan</h2>
        <p className="mt-2 text-xs text-stone-500 leading-relaxed">
          Silakan masuk ke akun Anda untuk melanjutkan proses checkout & pembayaran dimsum.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 w-full">
          <button
            type="button"
            onClick={() => onOpenAuth && onOpenAuth("login")}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 py-3 text-xs font-bold text-white shadow-md transition hover:bg-amber-700 active:scale-95"
          >
            <LogIn size={16} />
            <span>Login Sekarang</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate("katalog")}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white py-3 text-xs font-bold text-stone-600 transition hover:bg-stone-50 active:scale-95"
          >
            <ArrowLeft size={16} />
            <span>Kembali ke Katalog</span>
          </button>
        </div>
      </div>
    );
  }

  const handleCloseQrisModal = async () => {
    if (!qrisModal) return;
    const kodeTutup = qrisModal.kodePesanan;
    cleanupSnap();
    setQrisModal(null);
    clearCart();
    if (typeof onRefresh === "function") {
      await onRefresh();
    }
    await Swal.fire({
      icon: "info",
      title: "Popup QRIS Ditutup",
      text: `Pesanan ${kodeTutup} sudah tercatat pada ${formatWaktuRealtime()} dengan status Menunggu Pembayaran.`,
      confirmButtonColor: "#d97706",
    });
    if (onOrderSuccess) onOrderSuccess();
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();

    if (cart.length === 0) {
      Swal.fire({
        icon: "warning",
        title: "Keranjang Kosong",
        text: "Silakan pilih menu dimsum terlebih dahulu.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const currentPhoneError = validatePhone(phone);
    if (currentPhoneError) {
      setPhoneError(currentPhoneError);
      Swal.fire({
        icon: "warning",
        title: "Nomor WhatsApp Wajib Diisi",
        text: currentPhoneError,
        confirmButtonColor: "#d97706",
      });
      return;
    }

    if (!paymentMethod) {
      Swal.fire({
        icon: "warning",
        title: "Pilih Metode Pembayaran",
        text: "Silakan pilih metode pembayaran (QRIS Instant atau Cash/Tunai) terlebih dahulu.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const nominalBayar = Number(totalPrice || 0);
    setSubmitting(true);

    try {
      const res = await createOrder({
        pelanggan_id: user?.id,
        items: cart,
        metode_pembayaran: paymentMethod,
        total_bayar: nominalBayar,
        total_harga: nominalBayar,
        no_hp: phone.trim(),
        catatan: catatan.trim(),
      });

      if (res?.error) {
        throw new Error(res.error.message || res.error);
      }

      const orderId = res.data?.id;
      const kodePesanan = res.data?.kode_pesanan || `DS-${Date.now()}`;

      if (paymentMethod === "QRIS") {
        if (typeof window.snap === "undefined") {
          throw new Error(
            "Script Midtrans Snap belum dimuat. Periksa tag <script> di index.html."
          );
        }

        const { data: midtransData, error: midtransErr } =
          await supabase.functions.invoke("create-midtrans-qris", {
            body: {
              order_id: kodePesanan,
              gross_amount: nominalBayar,
              customer_name:
                user?.user_metadata?.full_name ||
                user?.email?.split("@")[0] ||
                "Pelanggan Dimsum",
              customer_email: user?.email,
              customer_phone: phone.trim(),
            },
          });

        if (midtransErr || !midtransData?.token) {
          throw new Error(
            midtransErr?.message ||
              midtransData?.error ||
              "Gagal mendapatkan token pembayaran QRIS dari Midtrans."
          );
        }

        cleanupSnap();
        finalizedOrderRef.current = null;
        setQrisModal({
          token: midtransData.token,
          orderId,
          kodePesanan,
          nominalBayar,
        });
        return;
      }

      await Swal.fire({
        icon: "success",
        title: "Pesanan Berhasil Dibuat!",
        html: `
          <div style="text-align: left; font-size: 13px; color: #44403c;">
            <p style="margin-bottom: 12px; text-align: center;">Pesanan tercatat pada <strong>${formatWaktuRealtime()}</strong></p>
            
            <div style="background-color: #fef3c7; border: 1.5px dashed #d97706; padding: 12px; border-radius: 16px; text-align: center; margin-bottom: 14px;">
              <span style="font-size: 11px; color: #b45309; font-weight: 700; display: block; letter-spacing: 0.5px;">KODE PESANAN ANDA:</span>
              <span style="font-size: 22px; font-weight: 900; color: #78350f; font-family: monospace;">${kodePesanan}</span>
            </div>

            <div style="background-color: #faf8f7; border: 1px solid #e7e5e4; padding: 14px; border-radius: 16px;">
              <strong style="color: #292524; font-size: 13px; display: block; margin-bottom: 6px;">📌 Cara Pembayaran di Kasir:</strong>
              <ol style="margin-left: 18px; margin-top: 4px; padding-left: 0; line-height: 1.6;">
                <li>Datangi area <strong>Kasir Dismus Dimsum</strong>.</li>
                <li>Tunjukkan <strong>Kode Pesanan (${kodePesanan})</strong> ini kepada kasir.</li>
                <li>Lakukan pembayaran sebesar <strong style="color: #d97706;">${rupiah(nominalBayar)}</strong> secara tunai.</li>
                <li>Pesanan Anda akan langsung diproses oleh tim dapur!</li>
              </ol>
            </div>
          </div>
        `,
        confirmButtonColor: "#d97706",
        confirmButtonText: "Saya Mengerti, Lihat Pesanan",
      });

      clearCart();
      if (typeof onRefresh === "function") {
        await onRefresh();
      }
      if (onOrderSuccess) {
        onOrderSuccess();
      }
    } catch (err) {
      Swal.fire({
        icon: "error",
        title: "Gagal Membuat Pesanan",
        text: err.message || "Terjadi kesalahan pada server.",
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="text-center sm:text-left">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3.5 py-1 text-xs font-semibold text-amber-800">
            <Sparkles size={14} /> Konfirmasi Instan
          </div>
          <h1 className="mt-2 text-2xl font-black text-stone-800 sm:text-3xl">
            Pembayaran & Check-Out
          </h1>
          <p className="mt-1 text-xs text-stone-500 sm:text-sm">
            Periksa kembali rincian dimsum Anda dan pilih metode pembayaran.
          </p>
        </div>

        <div className="inline-flex items-center justify-center gap-2 self-center rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-2 text-xs font-bold text-amber-900 shadow-sm sm:self-auto">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
          </span>
          <Clock size={14} className="text-amber-600" />
          <span className="font-mono tracking-tight">
            {formatWaktuRealtime(now)}
          </span>
        </div>
      </div>

      <form
        onSubmit={handleCreateOrder}
        className="grid grid-cols-1 gap-8 lg:grid-cols-12"
      >
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-stone-800">
              <User className="text-amber-600" size={18} /> Data Pemesan
            </h2>

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Nama Pemesan
                </label>
                <input
                  type="text"
                  disabled
                  value={
                    user?.user_metadata?.full_name ||
                    user?.profile?.nama_lengkap ||
                    user?.email ||
                    "Pelanggan Dimsum"
                  }
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm font-medium text-stone-600 outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Nomor WhatsApp <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone
                    className="absolute left-3.5 top-3 text-stone-400"
                    size={16}
                  />
                  <input
                    type="tel"
                    required
                    placeholder="081234567890"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setPhoneError(validatePhone(e.target.value));
                    }}
                    onBlur={(e) => setPhoneError(validatePhone(e.target.value))}
                    className={`w-full rounded-2xl border py-2.5 pl-10 pr-4 text-sm outline-none transition focus:ring-2 ${
                      phoneError
                        ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
                        : "border-stone-200 focus:border-amber-500 focus:ring-amber-500/20"
                    }`}
                  />
                </div>
                {phoneError && (
                  <p className="mt-1 text-xs font-semibold text-rose-600">
                    {phoneError}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Catatan Pesanan (Opsional)
                </label>
                <div className="relative">
                  <FileText
                    className="absolute left-3.5 top-3 text-stone-400"
                    size={16}
                  />
                  <input
                    type="text"
                    placeholder="Contoh: Sambal dipisah, meja nomor 5..."
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    className="w-full rounded-2xl border border-stone-200 py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-stone-800">
              <Banknote className="text-amber-600" size={18} /> Pilih Pembayaran{" "}
              <span className="text-rose-500">*</span>
            </h2>

            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setPaymentMethod("QRIS")}
                className={`relative flex flex-col items-center justify-center rounded-2xl border p-4 text-center transition ${
                  paymentMethod === "QRIS"
                    ? "border-amber-500 bg-amber-50/60 ring-2 ring-amber-500/20"
                    : "border-stone-200 hover:border-amber-300 bg-white"
                }`}
              >
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                  <QrCode size={22} />
                </div>
                <span className="text-sm font-bold text-stone-800">
                  QRIS Instant
                </span>
                <span className="mt-0.5 text-[11px] text-stone-500">
                  GoPay, OVO, Dana, ShopeePay
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("Cash")}
                className={`relative flex flex-col items-center justify-center rounded-2xl border p-4 text-center transition ${
                  paymentMethod === "Cash"
                    ? "border-amber-500 bg-amber-50/60 ring-2 ring-amber-500/20"
                    : "border-stone-200 hover:border-amber-300 bg-white"
                }`}
              >
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Banknote size={22} />
                </div>
                <span className="text-sm font-bold text-stone-800">
                  Cash / Tunai
                </span>
                <span className="mt-0.5 text-[11px] text-stone-500">
                  Bayar langsung di Kasir
                </span>
              </button>
            </div>

            {!paymentMethod && (
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-amber-50/80 p-3 text-xs font-medium text-amber-800 border border-amber-200/60">
                <AlertCircle size={16} className="shrink-0 text-amber-600" />
                <span>Silakan pilih salah satu metode pembayaran di atas.</span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="sticky top-24 rounded-3xl border border-stone-200/80 bg-white p-6 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 border-b pb-3 text-base font-bold text-stone-800">
              <ShoppingBag className="text-amber-600" size={18} /> Ringkasan Dimsum
            </h2>

            <div className="max-h-60 space-y-3 overflow-y-auto pr-1">
              {cart.length === 0 ? (
                <p className="text-center text-xs text-stone-400">
                  Belum ada item di keranjang.
                </p>
              ) : (
                cart.map((item) => {
                  const qty = item.qty || item.jumlah || 1;
                  const price = item.price || item.harga || 0;

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex flex-col">
                        <span className="font-bold text-stone-800">
                          {item.nama_menu || item.name}
                        </span>
                        <span className="text-[11px] text-stone-400">
                          {qty} x {rupiah(price)}
                        </span>
                      </div>
                      <span className="font-bold text-stone-700">
                        {rupiah(price * qty)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-6 border-t border-dashed border-stone-200 pt-4 space-y-2 text-xs">
              <div className="flex justify-between text-stone-500">
                <span>Subtotal Pesanan</span>
                <span>{rupiah(totalPrice)}</span>
              </div>

              {paymentMethod === "QRIS" && (
                <div className="flex justify-between text-stone-500 transition-all duration-300">
                  <span>Biaya Layanan / QRIS</span>
                  <span className="text-emerald-600 font-semibold">Gratis</span>
                </div>
              )}

              <div className="flex justify-between border-t pt-3 text-sm font-black text-stone-800">
                <span>Total Bayar</span>
                <span className="text-base text-amber-600">
                  {rupiah(totalPrice)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || cart.length === 0}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <LoaderCircle className="animate-spin" size={18} />
                  Memproses Pesanan...
                </>
              ) : (
                "Buat Pesanan Sekarang"
              )}
            </button>
          </div>
        </div>
      </form>

      {qrisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-md">
          <div className="relative w-full max-w-md overflow-hidden rounded-[2rem] border border-amber-200/50 bg-white shadow-2xl">
            <div className="bg-gradient-to-br from-amber-600 via-amber-500 to-orange-600 px-6 py-5 text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
                    <QrCode size={22} />
                  </div>
                  <div>
                    <h3 className="text-base font-black tracking-tight">
                      Pembayaran QRIS Instan
                    </h3>
                    <p className="text-[11px] font-medium text-amber-100">
                      Order #{qrisModal.kodePesanan}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCloseQrisModal}
                  className="rounded-full bg-white/15 p-2 text-white transition hover:bg-white/25"
                  title="Tutup"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-2xl bg-stone-950/20 px-4 py-3 backdrop-blur-sm">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-100">
                    Total Tagihan
                  </span>
                  <span className="text-xl font-black tracking-tight">
                    {rupiah(qrisModal.nominalBayar)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-100">
                    Waktu Server
                  </span>
                  <span className="font-mono text-xs font-bold">
                    {formatWaktuRealtime(now)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-stone-50/70 p-4">
              <div
                id="midtrans-snap-embed"
                className="min-h-[380px] w-full overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-inner"
              />
            </div>

            <div className="flex items-center justify-between border-t border-stone-100 bg-white px-6 py-3.5 text-[11px] text-stone-500">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <ShieldCheck size={15} className="text-emerald-600" />
                Terverifikasi Otomatis
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
                Mengecek Status Otomatis...
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
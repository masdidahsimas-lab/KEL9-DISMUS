import { useEffect, useState, useCallback, useRef } from "react";
import {
  Clock,
  ShoppingBag,
  AlertCircle,
  CheckCircle2,
  QrCode,
  X,
  ShieldCheck,
  Timer,
  XCircle,
} from "lucide-react";
import Swal from "sweetalert2";

import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { updateOrderStatus } from "../../services/orderService";
import { rupiah, formatWaktuRealtime } from "../../utils/format";

const BATAS_WAKTU_QRIS_MS = 15 * 60 * 1000; // 15 menit

const formatCountdown = (ms) => {
  if (ms <= 0) return "00:00";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
};

export default function CustomerHistory({ onNavigate, onRefresh }) {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [retryingOrderId, setRetryingOrderId] = useState(null);
  const [qrisModal, setQrisModal] = useState(null);

  const embeddedTokenRef = useRef(null);
  const finalizedOrderRef = useRef(null);
  const autoExpiredIdsRef = useRef(new Set());

  // Ticker 1 detik untuk countdown 15 menit & jam modal
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchHistory = useCallback(
    async (silent = false) => {
      if (!user?.id) return;
      try {
        if (!silent) setLoading(true);
        const { data, error } = await supabase
          .from("pesanan")
          .select(`
            *,
            detail_pesanan (
              id,
              jumlah,
              harga_satuan,
              subtotal,
              menus (
                nama_menu
              )
            ),
            pembayaran (
              metode_pembayaran,
              status_pembayaran,
              total_bayar,
              dibayar_pada
            )
          `)
          .eq("pelanggan_id", user.id)
          .order("created_at", { ascending: false });

        if (error) {
          console.error("Error fetching history:", error);
        } else {
          setOrders(data || []);
        }
      } catch (err) {
        console.error("Catch history error:", err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    if (user) {
      fetchHistory();
    } else {
      setLoading(false);
    }
  }, [user, fetchHistory]);

  // Realtime listener untuk perubahan status pesanan & pembayaran
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`customer-history-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "pesanan",
          filter: `pelanggan_id=eq.${user.id}`,
        },
        () => fetchHistory(true)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "pembayaran",
        },
        () => fetchHistory(true)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, fetchHistory]);

  // Otomatis batalkan pesanan QRIS yang melewati batas 15 menit
  useEffect(() => {
    if (!orders.length) return;

    orders.forEach(async (order) => {
      const payment = Array.isArray(order.pembayaran)
        ? order.pembayaran[0]
        : order.pembayaran;
      const isQris = (payment?.metode_pembayaran || "")
        .toUpperCase()
        .includes("QRIS");
      const isUnpaid = payment?.status_pembayaran !== "Lunas";
      const isWaiting = ["Menunggu", "Pending"].includes(order.status);

      if (!isQris || !isUnpaid || !isWaiting) return;

      const createdMs = new Date(
        order.created_at || order.tanggal_pesanan
      ).getTime();
      if (Number.isNaN(createdMs)) return;

      if (
        now - createdMs >= BATAS_WAKTU_QRIS_MS &&
        !autoExpiredIdsRef.current.has(order.id)
      ) {
        autoExpiredIdsRef.current.add(order.id);
        await updateOrderStatus(order.id, "Dibatalkan");
        await fetchHistory(true);
        onRefresh?.();
      }
    });
  }, [now, orders, fetchHistory, onRefresh]);

  const cleanupSnap = useCallback(() => {
    embeddedTokenRef.current = null;
    try {
      if (window.snap && typeof window.snap.hide === "function") {
        window.snap.hide();
      }
    } catch {
      // Abaikan jika frame sudah tertutup
    }
  }, []);

  // Finalisasi ketika QRIS berhasil dibayar dari Riwayat
  const finalizeQrisSuccess = useCallback(
    async (modalData) => {
      if (!modalData?.orderId) return;
      if (finalizedOrderRef.current === modalData.orderId) return;
      finalizedOrderRef.current = modalData.orderId;

      const waktuBayarRealtime = new Date().toISOString();

      await updateOrderStatus(modalData.orderId, "Diproses");
      await supabase
        .from("pembayaran")
        .update({
          status_pembayaran: "Lunas",
          total_bayar: modalData.nominalBayar,
          dibayar_pada: waktuBayarRealtime,
        })
        .eq("pesanan_id", modalData.orderId);

      cleanupSnap();
      setQrisModal(null);
      await fetchHistory(true);
      onRefresh?.();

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
      });
    },
    [cleanupSnap, fetchHistory, onRefresh]
  );

  // Embed Midtrans Snap ke modal Riwayat
  useEffect(() => {
    if (!qrisModal?.token) return;
    if (embeddedTokenRef.current === qrisModal.token) return;

    const container = document.getElementById("midtrans-history-embed");
    if (!container || typeof window.snap === "undefined") return;

    embeddedTokenRef.current = qrisModal.token;
    container.innerHTML = "";
    const currentModal = qrisModal;

    window.snap.embed(currentModal.token, {
      embedId: "midtrans-history-embed",
      onSuccess: async () => {
        await finalizeQrisSuccess(currentModal);
      },
      onPending: () => {
        cleanupSnap();
        setQrisModal(null);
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
      onClose: () => {
        cleanupSnap();
        setQrisModal(null);
      },
    });
  }, [qrisModal, cleanupSnap, finalizeQrisSuccess]);

  // Auto-polling status Midtrans tiap 3 detik saat modal terbuka
  useEffect(() => {
    if (!qrisModal?.midtransOrderId) return;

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
            body: { order_id: currentModal.midtransOrderId },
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

  // Handler tombol "Bayar Sekarang" pada riwayat
  const handlePayNow = async (order, payment) => {
    const createdMs = new Date(
      order.created_at || order.tanggal_pesanan
    ).getTime();
    if (Date.now() - createdMs >= BATAS_WAKTU_QRIS_MS) {
      await updateOrderStatus(order.id, "Dibatalkan");
      await fetchHistory(true);
      Swal.fire({
        icon: "warning",
        title: "Waktu Pembayaran Habis",
        text: "Batas waktu 15 menit telah berakhir. Pesanan otomatis dibatalkan.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const kodePesanan = order.kode_pesanan || `DS-${order.id}`;
    const nominalBayar = Number(
      payment?.total_bayar || order.total_harga || 0
    );

    setRetryingOrderId(order.id);
    try {
      // Cek dulu apakah transaksi awal sebenarnya sudah terbayar di Midtrans
      const { data: statusData } = await supabase.functions.invoke(
        "check-midtrans-status",
        { body: { order_id: kodePesanan } }
      );

      if (
        statusData?.transaction_status === "settlement" ||
        statusData?.transaction_status === "capture"
      ) {
        finalizedOrderRef.current = null;
        await finalizeQrisSuccess({
          orderId: order.id,
          kodePesanan,
          midtransOrderId: kodePesanan,
          nominalBayar,
        });
        return;
      }

      if (typeof window.snap === "undefined") {
        throw new Error("Script Midtrans Snap belum siap. Muat ulang halaman.");
      }

      // Gunakan suffix retry agar Midtrans tidak menolak order_id yang sudah pernah dibuat
      const midtransOrderId = `${kodePesanan}-R${Math.floor(
        100 + Math.random() * 900
      )}`;

      const { data: midtransData, error: midtransErr } =
        await supabase.functions.invoke("create-midtrans-qris", {
          body: {
            order_id: midtransOrderId,
            gross_amount: nominalBayar,
            customer_name:
              user?.user_metadata?.full_name ||
              user?.email?.split("@")[0] ||
              "Pelanggan Dimsum",
            customer_email: user?.email,
          },
        });

      if (midtransErr || !midtransData?.token) {
        throw new Error(
          midtransErr?.message ||
            midtransData?.error ||
            "Gagal memuat ulang QRIS Midtrans."
        );
      }

      cleanupSnap();
      finalizedOrderRef.current = null;
      setQrisModal({
        token: midtransData.token,
        orderId: order.id,
        kodePesanan,
        midtransOrderId,
        nominalBayar,
        deadlineMs: createdMs + BATAS_WAKTU_QRIS_MS,
      });
    } catch (err) {
      Swal.fire({
        icon: "error",
        title: "Gagal Membuka QRIS",
        text: err.message || "Terjadi kesalahan saat menyiapkan pembayaran.",
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setRetryingOrderId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[300px] flex-col items-center justify-center gap-2 text-stone-500">
        <Clock className="animate-spin text-amber-600" size={30} />
        <p className="text-sm">Memuat riwayat transaksi...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6">
      <div>
        <h1 className="text-2xl font-black text-stone-800 sm:text-3xl">
          Riwayat Pembelian Saya
        </h1>
        <p className="mt-1 text-xs text-stone-500 sm:text-sm">
          Daftar seluruh pesanan dimsum yang pernah Anda buat.
        </p>
      </div>

      {!user ? (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
          <AlertCircle size={20} className="shrink-0" />
          <span>
            Silakan login terlebih dahulu untuk melihat riwayat pesanan Anda.
          </span>
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <ShoppingBag size={28} />
          </div>
          <h3 className="text-base font-bold text-stone-800">
            Belum Ada Riwayat Pesanan
          </h3>
          <p className="mt-1 max-w-sm text-xs text-stone-500">
            Anda belum melakukan pemesanan dimsum. Yuk, pilih menu favoritmu
            sekarang!
          </p>
          <button
            onClick={() => onNavigate?.("katalog")}
            className="mt-4 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-700"
          >
            Pesan Dimsum Sekarang
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const payment = Array.isArray(order.pembayaran)
              ? order.pembayaran[0]
              : order.pembayaran;
            const metodeBayar = payment?.metode_pembayaran;
            const statusBayar = payment?.status_pembayaran;
            const waktuBayar = payment?.dibayar_pada;

            const isQris = (metodeBayar || "").toUpperCase().includes("QRIS");
            const isUnpaid = statusBayar !== "Lunas";
            const isWaiting = ["Menunggu", "Pending"].includes(order.status);

            const createdMs = new Date(
              order.created_at || order.tanggal_pesanan
            ).getTime();
            const deadlineMs = createdMs + BATAS_WAKTU_QRIS_MS;
            const remainingMs = deadlineMs - now;

            const canPayNow =
              isQris && isUnpaid && isWaiting && remainingMs > 0;
            const isExpired =
              isQris &&
              isUnpaid &&
              (order.status === "Dibatalkan" || remainingMs <= 0);

            return (
              <div
                key={order.id}
                className="rounded-3xl border border-stone-200/80 bg-white p-5 shadow-sm transition hover:shadow-md"
              >
                {/* Header Pesanan */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <span className="font-mono text-base font-extrabold text-stone-800">
                      {order.kode_pesanan || `#${order.id}`}
                    </span>
                    <p className="mt-0.5 text-xs text-stone-400">
                      Dipesan:{" "}
                      {formatWaktuRealtime(
                        order.created_at || order.tanggal_pesanan
                      )}
                    </p>
                    {waktuBayar && (
                      <p className="mt-0.5 text-xs font-semibold text-emerald-600">
                        Dibayar: {formatWaktuRealtime(waktuBayar)}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {metodeBayar && (
                      <span className="rounded-full bg-stone-100 px-3 py-1 text-[11px] font-bold text-stone-600">
                        {metodeBayar}
                      </span>
                    )}
                    {statusBayar && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold ${
                          statusBayar === "Lunas"
                            ? "bg-emerald-100 text-emerald-700"
                            : isExpired
                            ? "bg-rose-100 text-rose-700"
                            : "bg-stone-100 text-stone-500"
                        }`}
                      >
                        {statusBayar === "Lunas" && <CheckCircle2 size={12} />}
                        {isExpired && <XCircle size={12} />}
                        {statusBayar === "Lunas"
                          ? "Lunas"
                          : isExpired
                          ? "Kedaluwarsa"
                          : statusBayar}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        order.status === "Selesai"
                          ? "bg-emerald-50 text-emerald-700"
                          : order.status === "Diproses"
                          ? "bg-orange-50 text-orange-700"
                          : order.status === "Dikonfirmasi"
                          ? "bg-blue-50 text-blue-700"
                          : order.status === "Dibatalkan" || isExpired
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {isExpired ? "Dibatalkan" : order.status || "Menunggu"}
                    </span>
                  </div>
                </div>

                {/* Banner Countdown & Tombol Bayar Sekarang (Batas 15 Menit) */}
                {canPayNow && (
                  <div className="mb-3 flex flex-col justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-2.5 text-xs text-amber-900">
                      <Timer size={18} className="shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold">
                          Selesaikan pembayaran QRIS sebelum waktu habis
                        </p>
                        <p className="text-[11px] text-amber-700">
                          Sisa waktu:{" "}
                          <span className="font-mono font-black text-rose-600">
                            {formatCountdown(remainingMs)}
                          </span>{" "}
                          (otomatis dibatalkan setelah 15 menit)
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={retryingOrderId === order.id}
                      onClick={() => handlePayNow(order, payment)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-amber-700 active:scale-95 disabled:opacity-50 shrink-0"
                    >
                      <QrCode size={15} />
                      <span>
                        {retryingOrderId === order.id
                          ? "Memuat QRIS..."
                          : "Bayar Sekarang"}
                      </span>
                    </button>
                  </div>
                )}

                {/* Rincian Menu */}
                <div className="space-y-2 text-xs text-stone-600">
                  {order.detail_pesanan && order.detail_pesanan.length > 0 ? (
                    order.detail_pesanan.map((item, idx) => {
                      const namaMenu = item.menus?.nama_menu || "Menu Dimsum";
                      const harga = item.harga_satuan || 0;
                      const qty = item.jumlah || 1;

                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between"
                        >
                          <span>
                            <strong className="text-stone-800">{namaMenu}</strong>{" "}
                            x{qty}
                          </span>
                          <span className="font-semibold text-stone-700">
                            {rupiah(harga * qty)}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <p className="italic text-stone-400 text-[11px]">
                      Tidak ada rincian item.
                    </p>
                  )}
                </div>

                {/* Catatan Pesanan */}
                {order.catatan && (
                  <div className="mt-3 rounded-xl border border-stone-100 bg-stone-50 p-2.5 text-[11px] text-stone-500">
                    <span className="font-bold text-stone-700">Catatan:</span>{" "}
                    {order.catatan}
                  </div>
                )}

                {/* Total Bayar */}
                <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-xs sm:text-sm">
                  <span className="font-bold text-stone-600">
                    Total Pembayaran
                  </span>
                  <span className="text-base font-black text-amber-600">
                    {rupiah(order.total_harga || 0)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Lanjutkan Pembayaran QRIS */}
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
                      Lanjutkan Pembayaran QRIS
                    </h3>
                    <p className="text-[11px] font-medium text-amber-100">
                      Order #{qrisModal.kodePesanan}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    cleanupSnap();
                    setQrisModal(null);
                  }}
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
                    Sisa Waktu
                  </span>
                  <span className="font-mono text-sm font-black text-amber-200">
                    {formatCountdown(qrisModal.deadlineMs - now)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-stone-50/70 p-4">
              <div
                id="midtrans-history-embed"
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
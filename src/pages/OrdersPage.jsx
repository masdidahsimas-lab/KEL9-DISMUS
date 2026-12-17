import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  QrCode,
  Banknote,
  Clock,
  CheckCircle2,
  ArrowRight,
  Filter,
  Sparkles,
  ShoppingBag,
  RotateCcw,
} from "lucide-react";

import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import { rupiah, tanggal } from "../utils/format";
import { supabase } from "../lib/supabase";

const STATUS_OPTIONS = [
  "Menunggu",
  "Dikonfirmasi",
  "Diproses",
  "Selesai",
  "Dibatalkan",
];

// Pemetaan alur status berikutnya (Termasuk penanganan status 'Pending')
const NEXT_STATUS_MAP = {
  Pending: "Dikonfirmasi",
  Menunggu: "Dikonfirmasi",
  Dikonfirmasi: "Diproses",
  Diproses: "Selesai",
};

// Helper Ekstrak Metode Pembayaran dari Object / Relasi Array Supabase
const getPaymentMethod = (order) => {
  if (order.metode_pembayaran) return order.metode_pembayaran;

  if (Array.isArray(order.pembayaran) && order.pembayaran.length > 0) {
    return order.pembayaran[0].metode_pembayaran || "Cash";
  }

  if (order.pembayaran && typeof order.pembayaran === "object") {
    return order.pembayaran.metode_pembayaran || "Cash";
  }

  return "Cash";
};

const getPaymentInfo = (order) => {
  if (Array.isArray(order.pembayaran) && order.pembayaran.length > 0) {
    return order.pembayaran[0];
  }
  if (order.pembayaran && typeof order.pembayaran === "object") {
    return order.pembayaran;
  }
  return {};
};

// Helper Ekstrak Daftar Item Pesanan
const getOrderItems = (order, detailsMap = {}, menuMap = {}) => {
  const rawItems =
    order.detail_pesanan ||
    order.pesanan_detail ||
    order.order_items ||
    order.items ||
    detailsMap[order.id] ||
    [];

  if (!Array.isArray(rawItems)) return [];

  return rawItems.map((item, idx) => ({
    key: item.id || `${order.id}-${idx}`,
    nama:
      item.menus?.nama_menu ||
      item.menu?.nama_menu ||
      menuMap[Number(item.menu_id)] ||
      item.nama_menu ||
      item.name ||
      `Menu #${item.menu_id || idx + 1}`,
    jumlah: Number(item.jumlah ?? item.qty ?? item.quantity ?? 1),
  }));
};

export default function OrdersPage({
  orders = [],
  onStatus,
  onError,
  onRefresh,
}) {
  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("Semua");
  const [filterPayment, setFilterPayment] = useState("Semua");
  const [updatingId, setUpdatingId] = useState(null);
  const [detailsMap, setDetailsMap] = useState({});
  const [menuMap, setMenuMap] = useState({});

  // Ambil daftar nama menu dari tabel `menus` agar menu_id selalu terbaca namanya
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;

    async function fetchMenuNames() {
      const { data, error } = await supabase
        .from("menus")
        .select("id, nama_menu");

      if (cancelled || error || !Array.isArray(data)) return;

      const map = {};
      for (const m of data) {
        map[Number(m.id)] = m.nama_menu;
      }
      setMenuMap(map);
    }

    fetchMenuNames();

    return () => {
      cancelled = true;
    };
  }, [orders]);

  // Fallback: ambil detail_pesanan jika prop orders belum menyertakan relasi item
  useEffect(() => {
    if (!supabase || !Array.isArray(orders) || orders.length === 0) return;

    const missingIds = orders
      .filter(
        (o) =>
          !Array.isArray(o.detail_pesanan) &&
          !Array.isArray(o.pesanan_detail) &&
          !Array.isArray(o.order_items) &&
          !Array.isArray(o.items)
      )
      .map((o) => o.id);

    if (missingIds.length === 0) return;

    let cancelled = false;

    async function fetchOrderDetails() {
      const { data, error } = await supabase
        .from("detail_pesanan")
        .select("id, pesanan_id, menu_id, jumlah, menus(nama_menu)")
        .in("pesanan_id", missingIds);

      if (cancelled || error || !Array.isArray(data)) return;

      const grouped = {};
      for (const row of data) {
        if (!grouped[row.pesanan_id]) grouped[row.pesanan_id] = [];
        grouped[row.pesanan_id].push(row);
      }
      setDetailsMap(grouped);
    }

    fetchOrderDetails();

    return () => {
      cancelled = true;
    };
  }, [orders]);

  // Realtime listener untuk perubahan status dan pesanan baru
  useEffect(() => {
    const channel = supabase
      .channel("orders-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public" },
        () => {
          onRefresh?.();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [onRefresh]);

  // Filter Data Pesanan (termasuk pencarian berdasarkan nama menu yang dipesan)
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const method = getPaymentMethod(o);
      const itemsText = getOrderItems(o, detailsMap, menuMap)
        .map((it) => it.nama)
        .join(" ");

      const matchQuery =
        `${o.kode_pesanan || ""} ${o.status || ""} ${o.catatan || ""} ${method} ${itemsText}`
          .toLowerCase()
          .includes(query.toLowerCase());

      const matchStatus =
        filterStatus === "Semua" ||
        o.status === filterStatus ||
        (filterStatus === "Menunggu" && o.status === "Pending");

      const matchPayment =
        filterPayment === "Semua" ||
        method.toLowerCase().includes(filterPayment.toLowerCase());

      return matchQuery && matchStatus && matchPayment;
    });
  }, [orders, query, filterStatus, filterPayment, detailsMap, menuMap]);

  // Statistik Ringkasan
  const stats = useMemo(() => {
    return {
      total: orders.length,
      menunggu: orders.filter((o) => ["Menunggu", "Pending"].includes(o.status))
        .length,
      dikonfirmasi: orders.filter((o) => o.status === "Dikonfirmasi").length,
      diproses: orders.filter((o) => o.status === "Diproses").length,
      selesai: orders.filter((o) => o.status === "Selesai").length,
    };
  }, [orders]);

  async function handleStatusChange(order, newStatus) {
    if (!onStatus || newStatus === order.status) return;

    const paymentMethod = getPaymentMethod(order);
    const isQris = paymentMethod.toUpperCase().includes("QRIS");
    const paymentInfo = getPaymentInfo(order);
    const isLunas = paymentInfo?.status_pembayaran === "Lunas";

    if (
      isQris &&
      !isLunas &&
      ["Dikonfirmasi", "Diproses", "Selesai"].includes(newStatus)
    ) {
      onError?.(
        "Pembayaran QRIS belum lunas. Pesanan tidak dapat dikonfirmasi atau diproses sebelum pembayaran QRIS berhasil."
      );
      return;
    }

    if (
      !isQris &&
      !isLunas &&
      (newStatus === "Diproses" || newStatus === "Selesai")
    ) {
      onError?.(
        "Pesanan Cash belum lunas. Klik 'Dikonfirmasi' terlebih dahulu setelah pelanggan membayar tunai di kasir."
      );
      return;
    }

    setUpdatingId(order.id);
    try {
      if (!isQris && newStatus === "Dikonfirmasi" && !isLunas) {
        const nominalBayar = Number(
          paymentInfo?.total_bayar || order.total_harga || order.total_amount || 0
        );

        const { error: payError } = await supabase
          .from("pembayaran")
          .update({
            status_pembayaran: "Lunas",
            total_bayar: nominalBayar,
            dibayar_pada: new Date().toISOString(),
          })
          .eq("pesanan_id", order.id);

        if (payError) throw payError;
      }

      await onStatus(order, newStatus);
      await onRefresh?.();
    } catch (error) {
      onError?.(`Gagal memperbarui status pesanan: ${error.message}`);
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="w-full max-w-full space-y-5 overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-800">
            <Sparkles size={13} /> Panel Kelola Pesanan
          </div>
          <h1 className="mt-1 text-2xl font-black text-stone-800 sm:text-3xl">
            Daftar Pesanan
          </h1>
          <p className="mt-1 text-xs text-stone-500 sm:text-sm">
            Pantau pembayaran, konfirmasi pesanan masuk, dan perbarui status dapur secara real-time.
          </p>
        </div>
      </div>

      {/* Ringkasan Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-4">
        <div className="min-w-0 rounded-2xl border border-stone-200/80 bg-white p-3.5 sm:p-4 shadow-sm">
          <span className="block truncate text-[10px] sm:text-[11px] font-bold text-stone-400 uppercase tracking-wide">
            Perlu Dikonfirmasi
          </span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xl sm:text-2xl font-black text-amber-600">
              {stats.menunggu}
            </span>
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Clock size={17} />
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-stone-200/80 bg-white p-3.5 sm:p-4 shadow-sm">
          <span className="block truncate text-[10px] sm:text-[11px] font-bold text-stone-400 uppercase tracking-wide">
            Dikonfirmasi
          </span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xl sm:text-2xl font-black text-blue-600">
              {stats.dikonfirmasi}
            </span>
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <CheckCircle2 size={17} />
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-stone-200/80 bg-white p-3.5 sm:p-4 shadow-sm">
          <span className="block truncate text-[10px] sm:text-[11px] font-bold text-stone-400 uppercase tracking-wide">
            Sedang Diproses
          </span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xl sm:text-2xl font-black text-orange-600">
              {stats.diproses}
            </span>
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
              <RotateCcw size={17} />
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-stone-200/80 bg-white p-3.5 sm:p-4 shadow-sm">
          <span className="block truncate text-[10px] sm:text-[11px] font-bold text-stone-400 uppercase tracking-wide">
            Pesanan Selesai
          </span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xl sm:text-2xl font-black text-emerald-600">
              {stats.selesai}
            </span>
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <ShoppingBag size={17} />
            </div>
          </div>
        </div>
      </div>

      {/* Bar Pencarian & Filter */}
      <div className="flex flex-col gap-2.5 rounded-3xl border border-stone-200/80 bg-white p-3.5 sm:p-4 shadow-sm sm:flex-row sm:items-center justify-between">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3.5 top-3 text-stone-400" size={17} />
          <input
            type="text"
            className="w-full rounded-2xl border border-stone-200 py-2.5 pl-10 pr-3 text-xs font-medium text-stone-800 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            placeholder="Cari kode, menu, catatan..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <div className="min-w-0 flex items-center gap-1.5 rounded-2xl border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-semibold text-stone-600">
            <Filter size={13} className="shrink-0 text-stone-400" />
            <select
              className="w-full min-w-0 truncate bg-transparent outline-none cursor-pointer font-bold text-stone-700"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="Semua">Semua Status</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 flex items-center gap-1.5 rounded-2xl border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-semibold text-stone-600">
            <select
              className="w-full min-w-0 truncate bg-transparent outline-none cursor-pointer font-bold text-stone-700"
              value={filterPayment}
              onChange={(e) => setFilterPayment(e.target.value)}
            >
              <option value="Semua">Semua Bayar</option>
              <option value="QRIS">QRIS</option>
              <option value="Cash">Cash / Tunai</option>
            </select>
          </div>
        </div>
      </div>

      {/* Daftar Pesanan (Responsif HP & Desktop) */}
      {filteredOrders.length === 0 ? (
        <div className="overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-sm">
          <EmptyState
            title="Tidak Ada Pesanan Ditemukan"
            description="Coba ubah kata kunci pencarian atau filter status pesanan Anda."
          />
        </div>
      ) : (
        <>
          {/* 1. Tampilan Kartu Responsif untuk HP & Tablet (< xl) */}
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:hidden">
            {filteredOrders.map((o) => {
              const paymentMethod = getPaymentMethod(o);
              const isQris = paymentMethod.toUpperCase().includes("QRIS");
              const nextStatus = NEXT_STATUS_MAP[o.status];
              const orderedItems = getOrderItems(o, detailsMap, menuMap);

              return (
                <article
                  key={o.id}
                  className="min-w-0 overflow-hidden flex flex-col justify-between rounded-3xl border border-stone-200/80 bg-white p-4 shadow-sm"
                >
                  <div>
                    {/* Baris Atas: Kode Pesanan, Waktu & Badge Status */}
                    <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs sm:text-sm font-extrabold text-stone-800">
                          {o.kode_pesanan || `#${o.id}`}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-stone-400">
                          {tanggal(o, true)}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <StatusBadge status={o.status} />
                      </div>
                    </div>

                    {/* Daftar Menu Dipesan */}
                    <div className="mt-3 rounded-2xl bg-stone-50/80 p-3 border border-stone-100">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider text-stone-400 mb-1.5">
                        Menu Dipesan
                      </span>
                      {orderedItems.length === 0 ? (
                        <span className="text-[11px] italic text-stone-400">
                          Detail item tidak tersedia
                        </span>
                      ) : (
                        <ul className="space-y-1.5">
                          {orderedItems.map((item) => (
                            <li
                              key={item.key}
                              className="flex items-start gap-2 text-xs font-semibold text-stone-700"
                            >
                              <span className="inline-flex items-center justify-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800 shrink-0">
                                {item.jumlah}x
                              </span>
                              <span className="min-w-0 break-words">
                                {item.nama}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {o.catatan && (
                        <p className="mt-2 border-t border-stone-200/60 pt-2 text-[11px] text-stone-500 italic break-words">
                          Catatan: {o.catatan}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Bagian Bawah: Metode Bayar, Total & Kontrol Status */}
                  <div className="mt-3.5 space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {isQris ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800 border border-amber-200">
                          <QrCode size={13} className="shrink-0 text-amber-600" />
                          QRIS Instant
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                          <Banknote size={13} className="shrink-0 text-emerald-600" />
                          Cash / Tunai
                        </span>
                      )}

                      <div className="text-right">
                        <span className="block text-[10px] font-medium text-stone-400">
                          Total
                        </span>
                        <span className="text-sm font-black text-amber-600">
                          {rupiah(o.total_harga || o.total_amount || 0)}
                        </span>
                      </div>
                    </div>

                    {/* Tombol Pintasan & Dropdown */}
                    <div className="flex items-center gap-2 border-t border-stone-100 pt-3">
                      {nextStatus && (
                        <button
                          type="button"
                          disabled={updatingId === o.id}
                          onClick={() => handleStatusChange(o, nextStatus)}
                          className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700 active:scale-95 disabled:opacity-50"
                        >
                          <span className="truncate">{nextStatus}</span>
                          <ArrowRight size={14} className="shrink-0" />
                        </button>
                      )}

                      <select
                        className={`${
                          nextStatus ? "w-32 sm:w-36" : "w-full"
                        } rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs font-bold text-stone-700 outline-none transition focus:border-amber-500 disabled:opacity-50 cursor-pointer`}
                        value={
                          o.status === "Pending"
                            ? "Menunggu"
                            : o.status || "Menunggu"
                        }
                        disabled={updatingId === o.id}
                        onChange={(e) => handleStatusChange(o, e.target.value)}
                        aria-label={`Ubah status pesanan ${o.id}`}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* 2. Tampilan Tabel Penuh untuk Layar Desktop (xl+) */}
          <div className="hidden xl:block overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1120px] text-left text-xs">
                <thead className="bg-stone-100/70 font-extrabold text-stone-600 uppercase tracking-wider border-b border-stone-200/60">
                  <tr>
                    <th className="px-5 py-4">Kode Pesanan</th>
                    <th className="px-5 py-4">Menu Dipesan</th>
                    <th className="px-5 py-4">Waktu Transaksi</th>
                    <th className="px-5 py-4">Metode Bayar</th>
                    <th className="px-5 py-4">Total</th>
                    <th className="px-5 py-4">Status Saat Ini</th>
                    <th className="px-5 py-4 text-right pr-28">Aksi</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-stone-100 bg-white">
                  {filteredOrders.map((o) => {
                    const paymentMethod = getPaymentMethod(o);
                    const isQris = paymentMethod.toUpperCase().includes("QRIS");
                    const nextStatus = NEXT_STATUS_MAP[o.status];
                    const orderedItems = getOrderItems(o, detailsMap, menuMap);

                    return (
                      <tr key={o.id} className="transition hover:bg-stone-50/70">
                        <td className="px-5 py-4 align-top">
                          <span className="font-extrabold text-stone-800">
                            {o.kode_pesanan || `#${o.id}`}
                          </span>
                          {o.catatan && (
                            <p className="mt-0.5 text-[11px] text-stone-400 italic line-clamp-2">
                              Catatan: {o.catatan}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top max-w-[260px]">
                          {orderedItems.length === 0 ? (
                            <span className="text-[11px] italic text-stone-400">
                              Detail item tidak tersedia
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {orderedItems.map((item) => (
                                <li
                                  key={item.key}
                                  className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-700"
                                >
                                  <span className="inline-flex items-center justify-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800 shrink-0">
                                    {item.jumlah}x
                                  </span>
                                  <span className="truncate">{item.nama}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top text-stone-600 font-medium whitespace-nowrap">
                          {tanggal(o, true)}
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          {isQris ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-800 border border-amber-200">
                              <QrCode size={13} className="text-amber-600" />
                              QRIS Instant
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                              <Banknote size={13} className="text-emerald-600" />
                              Cash / Tunai
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top font-black text-amber-600 text-sm whitespace-nowrap">
                          {rupiah(o.total_harga || o.total_amount || 0)}
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <StatusBadge status={o.status} />
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            {nextStatus && (
                              <button
                                type="button"
                                disabled={updatingId === o.id}
                                onClick={() => handleStatusChange(o, nextStatus)}
                                className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-amber-700 active:scale-95 disabled:opacity-50 shrink-0"
                                title={`Ubah langsung ke status ${nextStatus}`}
                              >
                                <span>{nextStatus}</span>
                                <ArrowRight size={12} />
                              </button>
                            )}

                            <select
                              className="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-700 outline-none transition focus:border-amber-500 disabled:opacity-50 cursor-pointer shadow-2xs shrink-0"
                              value={
                                o.status === "Pending"
                                  ? "Menunggu"
                                  : o.status || "Menunggu"
                              }
                              disabled={updatingId === o.id}
                              onChange={(e) =>
                                handleStatusChange(o, e.target.value)
                              }
                              aria-label={`Ubah status pesanan ${o.id}`}
                            >
                              {STATUS_OPTIONS.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
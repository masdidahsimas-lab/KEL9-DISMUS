import React, { useState, useEffect } from "react";
import {
  X,
  Plus,
  Trash2,
  Save,
  LoaderCircle,
  Boxes,
  Calculator,
  RotateCcw,
  AlertTriangle,
  Clock,
} from "lucide-react";
import Swal from "sweetalert2";
import { supabase } from "../lib/supabase";
import { saveMenuRecipe, clearMenuRecipe } from "../services/recipeService";

const formatJamAtur = (isoString) => {
  if (!isoString) return null;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function RecipeModal({
  menu,
  rawMaterials = [],
  isOpen,
  onClose,
  onRefresh,
}) {
  const [liveMaterials, setLiveMaterials] = useState(rawMaterials);
  const [recipe, setRecipe] = useState([]);
  const [pcsPerAdonan, setPcsPerAdonan] = useState("");
  const [pcsPerPorsi, setPcsPerPorsi] = useState("");
  const [potongStok, setPotongStok] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setLiveMaterials(rawMaterials);
  }, [rawMaterials]);

  // Realtime sinkronisasi stok_bahan_baku saat modal terbuka
  useEffect(() => {
    if (!isOpen || !supabase) return;

    const refreshLiveMaterials = async () => {
      const { data, error } = await supabase
        .from("stok_bahan_baku")
        .select("*")
        .order("nama_bahan", { ascending: true });

      if (!error && data) {
        setLiveMaterials(data);
      }
    };

    refreshLiveMaterials();

    const channel = supabase
      .channel("recipe-modal-materials-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "stok_bahan_baku" },
        () => refreshLiveMaterials()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen]);

  useEffect(() => {
    if (menu) {
      setPcsPerAdonan(menu.pcs_per_adonan ?? "");
      setPcsPerPorsi(menu.pcs_per_porsi ?? "");

      if (menu.menu_bahan_baku) {
        setRecipe(
          menu.menu_bahan_baku.map((r) => ({
            bahan_id: r.bahan_id,
            jumlah_dibutuhkan: r.jumlah_dibutuhkan,
          }))
        );
      } else {
        setRecipe([]);
      }
    }
  }, [menu]);

  if (!isOpen || !menu) return null;

  const handleAddRow = () => {
    const unselectedMaterials = liveMaterials.filter(
      (m) => !recipe.some((r) => Number(r.bahan_id) === Number(m.id))
    );

    if (unselectedMaterials.length === 0) {
      Swal.fire({
        icon: "warning",
        title: "Bahan Sudah Lengkap",
        text: "Semua bahan baku dari stok sudah dimasukkan ke dalam resep menu ini.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const availableInStock = unselectedMaterials.find(
      (m) => Number(m.jumlah_stok ?? 0) > 0
    );

    if (!availableInStock) {
      Swal.fire({
        icon: "warning",
        title: "Stok Bahan Baku Habis (0)",
        text: "Semua sisa bahan baku memiliki stok 0. Silakan isi stok terlebih dahulu di menu Stok Bahan Baku.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const unitLower = String(availableInStock.satuan || "").toLowerCase();
    const isWeightOrVolume = ["kg", "liter", "l"].includes(unitLower);
    const defaultQty = isWeightOrVolume
      ? Math.min(0.5, Number(availableInStock.jumlah_stok))
      : 1;

    setRecipe([
      ...recipe,
      { bahan_id: availableInStock.id, jumlah_dibutuhkan: defaultQty },
    ]);
  };

  const handleRemoveRow = (index) => {
    setRecipe(recipe.filter((_, i) => i !== index));
  };

  const handleItemChange = (index, field, value) => {
    const updated = [...recipe];
    updated[index] = {
      ...updated[index],
      [field]: value,
    };
    setRecipe(updated);
  };

  const handleClearRecipe = async () => {
    const confirm = await Swal.fire({
      title: "Kosongkan Bahan Baku?",
      text: `Seluruh resep dan stok porsi untuk menu "${menu.nama_menu}" akan di-reset ke 0.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#e11d48",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Ya, Kosongkan!",
      cancelButtonText: "Batal",
    });

    if (!confirm.isConfirmed) return;

    setClearing(true);
    try {
      await clearMenuRecipe(menu.id);
      setRecipe([]);
      setPcsPerAdonan("");
      setPcsPerPorsi("");

      Swal.fire({
        icon: "success",
        title: "Resep Dikosongkan",
        text: `Resep dan stok porsi ${menu.nama_menu} telah di-reset.`,
        timer: 1500,
        showConfirmButton: false,
      });

      if (onRefresh) await onRefresh();
      onClose();
    } catch (err) {
      Swal.fire({
        icon: "error",
        title: "Gagal Mengosongkan",
        text: err.message || "Terjadi kesalahan.",
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setClearing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!pcsPerAdonan || Number(pcsPerAdonan) <= 0) {
      Swal.fire({
        icon: "warning",
        title: "Kolom Wajib Diisi",
        text: "Masukkan jumlah pcs yang dihasilkan dalam 1 adonan.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    if (!pcsPerPorsi || Number(pcsPerPorsi) <= 0) {
      Swal.fire({
        icon: "warning",
        title: "Kolom Wajib Diisi",
        text: "Masukkan jumlah pcs yang dijual dalam 1 porsi.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    if (recipe.length === 0) {
      Swal.fire({
        icon: "warning",
        title: "Bahan Baku Wajib Diisi",
        text: "Tambahkan minimal 1 bahan baku ke dalam resep menu ini.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    const hasInvalidIngredient = recipe.some(
      (item) => !item.bahan_id || Number(item.jumlah_dibutuhkan) <= 0
    );
    if (hasInvalidIngredient) {
      Swal.fire({
        icon: "warning",
        title: "Takaran Wajib Diisi",
        text: "Pastikan setiap bahan baku memiliki takaran jumlah lebih dari 0.",
        confirmButtonColor: "#d97706",
      });
      return;
    }

    if (potongStok) {
      const zeroStockMaterials = recipe
        .map((item) =>
          liveMaterials.find((m) => Number(m.id) === Number(item.bahan_id))
        )
        .filter((m) => !m || Number(m.jumlah_stok ?? 0) <= 0);

      if (zeroStockMaterials.length > 0) {
        const materialNames = zeroStockMaterials
          .map((m) => m?.nama_bahan || "Bahan baku")
          .join(", ");

        Swal.fire({
          icon: "warning",
          title: "Stok Bahan Baku Kosong (0)!",
          text: `Bahan "${materialNames}" memiliki stok 0 sehingga produksi batch baru tidak dapat disimpan. Isi stok gudang terlebih dahulu atau hapus centang potong stok jika hanya ingin mengubah resep.`,
          confirmButtonColor: "#d97706",
        });
        return;
      }

      const insufficientItem = recipe.find((item) => {
        const mat = liveMaterials.find(
          (m) => Number(m.id) === Number(item.bahan_id)
        );
        return (
          mat &&
          Number(item.jumlah_dibutuhkan || 0) > Number(mat.jumlah_stok ?? 0)
        );
      });

      if (insufficientItem) {
        const mat = liveMaterials.find(
          (m) => Number(m.id) === Number(insufficientItem.bahan_id)
        );

        Swal.fire({
          icon: "warning",
          title: "Stok Bahan Tidak Mencukupi!",
          text: `Stok "${mat.nama_bahan}" hanya tersisa ${mat.jumlah_stok} ${mat.satuan}, kurang dari kebutuhan ${insufficientItem.jumlah_dibutuhkan} ${mat.satuan}.`,
          confirmButtonColor: "#d97706",
        });
        return;
      }
    }

    setSubmitting(true);

    try {
      await saveMenuRecipe(
        menu.id,
        recipe,
        {
          pcs_per_adonan: pcsPerAdonan,
          pcs_per_porsi: pcsPerPorsi,
        },
        potongStok
      );

      const totalPorsiBaru = Math.floor(
        Number(pcsPerAdonan) / Number(pcsPerPorsi)
      );

      Swal.fire({
        icon: "success",
        title: "Resep & Porsi Disimpan",
        text: potongStok
          ? `Bahan baku terpotong dari gudang & stok siap jual ${menu.nama_menu} dikunci menjadi ${totalPorsiBaru} porsi.`
          : `Komposisi resep ${menu.nama_menu} diperbarui tanpa mengubah stok porsi berjalan.`,
        timer: 2200,
        showConfirmButton: false,
      });

      if (onRefresh) await onRefresh();
      onClose();
    } catch (err) {
      Swal.fire({
        icon: "error",
        title: "Gagal Menyimpan Resep",
        text: err.message || "Terjadi kesalahan sistem.",
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const hasilPorsiBulat =
    Number(pcsPerPorsi) > 0 && Number(pcsPerAdonan) > 0
      ? Math.floor(Number(pcsPerAdonan) / Number(pcsPerPorsi))
      : 0;

  const waktuTerakhirDiatur = formatJamAtur(menu.stok_diatur_pada);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl transition-all max-h-[92vh] overflow-y-auto">
        {/* Header Modal */}
        <div className="flex items-start justify-between border-b pb-4 gap-3">
          <div>
            <h3 className="text-lg font-black text-stone-800">
              Atur Resep & Konfigurasi Porsi
            </h3>
            <p className="text-xs text-amber-600 font-bold mt-0.5">
              Menu: {menu.nama_menu}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
              <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 border border-emerald-200">
                Stok Pelanggan Saat Ini: {Number(menu.stok_porsi ?? 0)} Porsi
              </span>
              {waktuTerakhirDiatur && (
                <span className="inline-flex items-center gap-1 text-stone-400">
                  <Clock size={11} /> Diatur: {waktuTerakhirDiatur}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-stone-400 hover:bg-stone-100 transition"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* SKALA ADONAN & PORSI */}
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
            <div className="flex items-center justify-between text-amber-800 font-extrabold text-xs">
              <span className="flex items-center gap-2">
                <Calculator size={16} />
                Input Skala Resep & Porsi
              </span>
              {(recipe.length > 0 || pcsPerAdonan) && (
                <button
                  type="button"
                  onClick={handleClearRecipe}
                  disabled={clearing}
                  className="flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 underline transition"
                >
                  <RotateCcw size={12} />
                  <span>Clear Resep</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">
                  Hasil 1 Adonan (pcs) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={pcsPerAdonan}
                  onChange={(e) => setPcsPerAdonan(e.target.value)}
                  className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                  placeholder="Contoh: 35"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">
                  Isi 1 Porsi (pcs) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={pcsPerPorsi}
                  onChange={(e) => setPcsPerPorsi(e.target.value)}
                  className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                  placeholder="Contoh: 3"
                />
              </div>
            </div>

            {pcsPerAdonan && pcsPerPorsi && (
              <p className="text-[11px] text-amber-800 font-medium">
                1 Adonan ({pcsPerAdonan} pcs) ={" "}
                <strong>{hasilPorsiBulat} Porsi siap jual</strong> (tetap
                tersedia di pelanggan sampai terjual habis).
              </p>
            )}
          </div>

          {/* CHECKBOX PRODUKSI BATCH & POTONG STOK */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-3">
            <div className="flex items-start gap-2.5">
              <input
                type="checkbox"
                id="potongStok"
                checked={potongStok}
                onChange={(e) => setPotongStok(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-amber-600 focus:ring-amber-500"
              />
              <label
                htmlFor="potongStok"
                className="text-xs font-bold text-stone-700 cursor-pointer leading-relaxed"
              >
                Produksi batch sekarang (potong stok bahan baku di gudang & set{" "}
                <span className="text-amber-700">
                  {hasilPorsiBulat} porsi
                </span>{" "}
                ke katalog pelanggan)
              </label>
            </div>
          </div>

          <p className="text-xs font-semibold text-stone-600">
            {pcsPerAdonan
              ? `Takaran bahan baku untuk 1 Adonan (${pcsPerAdonan} pcs):`
              : "Takaran bahan baku untuk 1 Adonan:"}{" "}
            <span className="text-rose-500">*</span>
          </p>

          {/* DAFTAR BAHAN BAKU */}
          <div className="max-h-52 space-y-3 overflow-y-auto pr-1">
            {recipe.length === 0 ? (
              <div className="py-6 text-center text-xs text-stone-400 border border-dashed border-stone-200 rounded-2xl">
                <Boxes
                  className="mx-auto mb-2 opacity-40 text-amber-600"
                  size={28}
                />
                Belum ada bahan baku (wajib tambah minimal 1 bahan baku).
              </div>
            ) : (
              recipe.map((item, index) => {
                const selectedMaterial = liveMaterials.find(
                  (m) => Number(m.id) === Number(item.bahan_id)
                );
                const materialUnit = selectedMaterial?.satuan || "";
                const currentStock = Number(selectedMaterial?.jumlah_stok ?? 0);
                const neededQty = Number(item.jumlah_dibutuhkan || 0);
                const isZeroStock =
                  potongStok && (!selectedMaterial || currentStock <= 0);
                const isInsufficient =
                  potongStok && !isZeroStock && neededQty > currentStock;
                const hasStockWarning = isZeroStock || isInsufficient;

                return (
                  <div
                    key={index}
                    className={`rounded-2xl border p-3 transition ${
                      hasStockWarning
                        ? "border-rose-300 bg-rose-50/70"
                        : "border-stone-200 bg-stone-50/50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <select
                          required
                          value={item.bahan_id}
                          onChange={(e) =>
                            handleItemChange(index, "bahan_id", e.target.value)
                          }
                          className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-bold outline-none ${
                            hasStockWarning
                              ? "border-rose-300 text-rose-700 focus:border-rose-500"
                              : "border-stone-200 text-stone-700 focus:border-amber-500"
                          }`}
                        >
                          {liveMaterials.map((m) => {
                            const matStock = Number(m.jumlah_stok ?? 0);
                            const isSelected =
                              Number(m.id) === Number(item.bahan_id);
                            return (
                              <option
                                key={m.id}
                                value={m.id}
                                disabled={
                                  potongStok && matStock <= 0 && !isSelected
                                }
                              >
                                {m.nama_bahan} (Stok: {matStock} {m.satuan}
                                {matStock <= 0 ? " - Habis" : ""})
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="w-32 flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min="0.001"
                          step="any"
                          required
                          value={item.jumlah_dibutuhkan}
                          onChange={(e) =>
                            handleItemChange(
                              index,
                              "jumlah_dibutuhkan",
                              e.target.value
                            )
                          }
                          className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-bold text-center outline-none ${
                            hasStockWarning
                              ? "border-rose-300 text-rose-700 focus:border-rose-500"
                              : "border-stone-200 text-stone-800 focus:border-amber-500"
                          }`}
                          placeholder="Takaran"
                        />
                        <span className="min-w-[28px] text-[11px] font-extrabold text-stone-600">
                          {materialUnit}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveRow(index)}
                        className="rounded-xl p-2 text-rose-500 hover:bg-rose-100 transition shrink-0"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    {isZeroStock && (
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
                        <AlertTriangle size={13} className="shrink-0" />
                        <span>
                          Stok {selectedMaterial?.nama_bahan || "bahan"} sedang 0{" "}
                          {materialUnit}. Isi stok terlebih dahulu untuk
                          produksi batch baru.
                        </span>
                      </p>
                    )}

                    {isInsufficient && (
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
                        <AlertTriangle size={13} className="shrink-0" />
                        <span>
                          Stok {selectedMaterial?.nama_bahan} hanya{" "}
                          {currentStock} {materialUnit} (kurang dari {neededQty}{" "}
                          {materialUnit}).
                        </span>
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={handleAddRow}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-amber-500/60 bg-amber-50/50 py-2.5 text-xs font-bold text-amber-700 hover:bg-amber-100/60 transition"
          >
            <Plus size={16} />
            <span>Tambah Bahan Baku</span>
          </button>

          {/* ACTIONS */}
          <div className="flex items-center justify-between border-t pt-4">
            <button
              type="button"
              onClick={handleClearRecipe}
              disabled={clearing || recipe.length === 0}
              className="flex items-center gap-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40 transition"
            >
              <RotateCcw size={14} />
              <span>Clear Resep</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-2xl border border-stone-200 px-4 py-2.5 text-xs font-bold text-stone-600 hover:bg-stone-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex items-center justify-center gap-2 rounded-2xl bg-amber-600 px-5 py-2.5 text-xs font-bold text-white shadow-md hover:bg-amber-700 active:scale-95 disabled:opacity-50"
              >
                {submitting ? (
                  <LoaderCircle className="animate-spin" size={16} />
                ) : (
                  <Save size={16} />
                )}
                <span>Simpan Resep</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
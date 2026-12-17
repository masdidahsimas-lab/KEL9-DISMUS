import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  Coffee,
  LoaderCircle,
  AlertTriangle,
  Boxes,
  Utensils,
} from "lucide-react";
import Swal from "sweetalert2";

import Modal, { Button, Field, inputClass } from "../components/Modal";
import EmptyState from "../components/EmptyState";
import { rupiah } from "../utils/format";
import { saveMenu, deleteMenu } from "../services/menuService";
import {
  validateInput,
  VALID_MENU_CATEGORIES,
} from "../utils/validation";
import { supabase } from "../lib/supabase";

export default function MenuPage({
  menus = [],
  onRefresh,
  onError,
  onMessage,
  onNavigate,
}) {
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const [form, setForm] = useState({
    nama_menu: "",
    kategori: "dimsum",
    harga: "",
    deskripsi: "",
    tersedia: true,
  });

  const [fieldErrors, setFieldErrors] = useState({});

  const isUnconfiguredStock = (menuItem) => !menuItem?.has_recipe;

  const isOutOfStock = (menuItem) =>
    Boolean(menuItem?.has_recipe) && Number(menuItem?.estimasi_porsi ?? 0) <= 0;

  useEffect(() => {
    const channel = supabase
      .channel("menus-realtime")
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

  const filtered = useMemo(
    () =>
      menus.filter((m) =>
        `${m.nama_menu} ${m.kategori || ""}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [menus, query]
  );

  function open(item = null) {
    setEdit(item);
    setFieldErrors({});

    setForm(
      item
        ? {
            nama_menu: item.nama_menu || "",
            kategori: item.kategori?.toLowerCase() || "dimsum",
            harga: String(item.harga ?? ""),
            deskripsi: item.deskripsi || "",
            tersedia: item.tersedia ?? true,
          }
        : {
            nama_menu: "",
            kategori: "dimsum",
            harga: "",
            deskripsi: "",
            tersedia: true,
          }
    );

    onError?.("");
    setModal(true);
  }

  async function submit(e) {
    e.preventDefault();

    if (saving) return;

    const errors = {};

    const namaMenuError = validateInput({
      field: "Nama menu",
      value: form.nama_menu,
      required: true,
      type: "string",
      minLength: 2,
      format: /^[A-Za-z0-9À-ÖØ-öø-ÿ\s.'-]+$/,
    });
    if (namaMenuError) errors.nama_menu = namaMenuError;

    const kategoriError = validateInput({
      field: "Kategori",
      value: form.kategori,
      required: true,
      domain: VALID_MENU_CATEGORIES,
    });
    if (kategoriError) errors.kategori = kategoriError;

    const harga = Number(form.harga);
    const hargaError = validateInput({
      field: "Harga menu",
      value: form.harga,
      required: true,
      type: "number",
      min: 0,
      integer: true,
    });
    if (hargaError) errors.harga = hargaError;

    const deskripsiError = validateInput({
      field: "Deskripsi",
      value: form.deskripsi,
      type: "string",
      minLength: 0,
    });
    if (deskripsiError) errors.deskripsi = deskripsiError;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);

      Swal.fire({
        icon: "error",
        title: "Input Tidak Valid",
        text: Object.values(errors)[0],
        confirmButtonColor: "#e11d48",
      });
      return;
    }

    setSaving(true);
    setFieldErrors({});

    try {
      const trimmedName = form.nama_menu.trim();
      const res = await saveMenu(
        {
          nama_menu: trimmedName,
          kategori: form.kategori.trim().toLowerCase() || "dimsum",
          harga: harga,
          deskripsi: form.deskripsi.trim(),
          tersedia: form.tersedia,
        },
        edit?.id
      );

      if (res?.error) {
        Swal.fire({
          icon: "error",
          title: "Gagal Menyimpan",
          text: res.error.message || res.error,
          confirmButtonColor: "#e11d48",
        });
        return;
      }

      setModal(false);
      await onRefresh?.();

      // Munculkan pop-up Update Stok jika menu baru atau stoknya belum ditentukan
      if (!edit || isUnconfiguredStock(edit)) {
        const promptResult = await Swal.fire({
          icon: "warning",
          title: "Update Stok Menu",
          html: `Menu <strong>"${trimmedName}"</strong> belum ditentukan stok/resepnya sehingga <strong>belum muncul di katalog pelanggan</strong>.<br/><br/>Atur stok & resep menu sekarang?`,
          showCancelButton: true,
          confirmButtonColor: "#d97706",
          cancelButtonColor: "#6b7280",
          confirmButtonText: "Update Stok Sekarang",
          cancelButtonText: "Nanti Saja",
        });

        if (promptResult.isConfirmed) {
          onNavigate?.("resep");
        }
      } else {
        Swal.fire({
          icon: "success",
          title: "Berhasil!",
          text: "Menu berhasil diperbarui.",
          timer: 2000,
          showConfirmButton: false,
        });
      }
    } catch (error) {
      Swal.fire({
        icon: "error",
        title: "Terjadi Kesalahan",
        text: error.message || error,
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setSaving(false);
    }
  }

  async function remove(item) {
    const confirmResult = await Swal.fire({
      title: "Hapus Menu?",
      text: `Apakah Anda yakin ingin menghapus "${item.nama_menu}"?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#e11d48",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Ya, Hapus!",
      cancelButtonText: "Batal",
    });

    if (!confirmResult.isConfirmed) return;

    try {
      setDeleting(item.id);

      const res = await deleteMenu(item.id);

      if (res?.error) {
        Swal.fire({
          icon: "error",
          title: "Gagal Hapus",
          text: res.error.message || res.error,
          confirmButtonColor: "#e11d48",
        });
        return;
      }

      Swal.fire({
        icon: "success",
        title: "Terhapus!",
        text: "Menu berhasil dihapus.",
        timer: 2000,
        showConfirmButton: false,
      });

      await onRefresh?.();
    } catch (error) {
      Swal.fire({
        icon: "error",
        title: "Terjadi Kesalahan",
        text: error.message || error,
        confirmButtonColor: "#e11d48",
      });
    } finally {
      setDeleting(null);
    }
  }

  const getInputStyle = (fieldName) =>
    `${inputClass} ${
      fieldErrors[fieldName]
        ? "border-red-500 focus:border-red-500 focus:ring-red-500"
        : ""
    }`;

  return (
    <section className="space-y-6">
      {/* Judul dan Tombol Tambah */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-extrabold">Kelola Menu</h2>
          <p className="mt-2 text-stone-500">
            Atur nama, kategori, harga, dan ketersediaan menu.
          </p>
        </div>

        <Button type="button" onClick={() => open()}>
          <Plus size={18} />
          Tambah Menu
        </Button>
      </div>

      {/* Kolom Pencarian */}
      <div className="flex items-center gap-3 rounded-2xl border bg-white px-4">
        <Search className="text-stone-400" />
        <input
          className="min-h-14 w-full outline-none"
          placeholder="Cari nama atau kategori menu..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* Daftar Menu */}
      {filtered.length === 0 ? (
        <EmptyState
          title="Menu belum tersedia"
          description="Tambahkan menu baru atau ubah pencarian."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((m) => {
            const belumStok = isUnconfiguredStock(m);
            const habis = isOutOfStock(m);

            return (
              <article
                key={m.id}
                className={`rounded-2xl border p-5 shadow-soft transition ${
                  belumStok
                    ? "border-amber-300 bg-amber-50/30"
                    : habis
                    ? "border-rose-200 bg-rose-50/30"
                    : "border-stone-100 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`rounded-xl p-3 ${
                      belumStok
                        ? "bg-amber-100 text-amber-700"
                        : habis
                        ? "bg-rose-100 text-rose-600"
                        : "bg-brand-50 text-brand-600"
                    }`}
                  >
                    <Coffee />
                  </div>

                  {/* Badge Status & Stok */}
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {belumStok ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 border border-amber-200">
                        <AlertTriangle size={13} />
                        Stok Belum Ditentukan
                      </span>
                    ) : habis ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-extrabold text-rose-700 border border-rose-200">
                        <AlertTriangle size={13} />
                        Stok Habis (0 Porsi)
                      </span>
                    ) : !m.tersedia ? (
                      <span className="h-fit rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-stone-500">
                        Tidak tersedia
                      </span>
                    ) : (
                      <>
                        <span className="h-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                          Tersedia
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                            m.estimasi_porsi <= 5
                              ? "bg-amber-100 text-amber-800"
                              : "bg-stone-100 text-stone-600"
                          }`}
                        >
                          <Boxes size={12} />
                          {m.estimasi_porsi} Porsi
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <h3 className="mt-4 text-lg font-extrabold text-stone-800">
                  {m.nama_menu}
                </h3>

                <p className="text-sm capitalize text-stone-500">
                  {m.kategori || "Tanpa kategori"}
                </p>

                <p className="mt-3 min-h-10 text-sm leading-6 text-stone-600">
                  {m.deskripsi || "Belum ada deskripsi."}
                </p>

                {belumStok && (
                  <p className="mt-2 rounded-xl bg-amber-100/70 px-3 py-1.5 text-xs font-semibold text-amber-900">
                    Menu belum tampil di pelanggan sebelum stok/resep diatur.
                  </p>
                )}

                <p
                  className={`mt-4 text-xl font-extrabold ${
                    habis ? "text-stone-400 line-through" : "text-brand-700"
                  }`}
                >
                  {rupiah(m.harga)}
                </p>

                {/* Tombol Aksi */}
                <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
                  {belumStok && (
                    <Button
                      type="button"
                      onClick={() => onNavigate?.("resep")}
                    >
                      <Utensils size={16} />
                      Atur Stok
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => open(m)}
                  >
                    <Edit3 size={16} />
                    Edit
                  </Button>

                  <Button
                    type="button"
                    variant="danger"
                    disabled={deleting === m.id}
                    onClick={() => remove(m)}
                  >
                    {deleting === m.id ? (
                      <LoaderCircle className="animate-spin" size={16} />
                    ) : (
                      <Trash2 size={16} />
                    )}
                    Hapus
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Tambah dan Edit Menu */}
      {modal && (
        <Modal
          title={edit ? "Edit Menu" : "Tambah Menu Baru"}
          onClose={() => !saving && setModal(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            {edit && isUnconfiguredStock(edit) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                <span>
                  Stok/resep menu ini <strong>belum ditentukan</strong>, sehingga belum muncul di halaman pelanggan sampai diatur di menu <strong>Resep Menu & Stok Porsi</strong>.
                </span>
              </div>
            )}

            {edit && isOutOfStock(edit) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />
                <span>
                  Stok bahan baku untuk menu ini sedang <strong>0 porsi</strong>, sehingga menu otomatis nonaktif di katalog pelanggan sampai stok bahan baku ditambah.
                </span>
              </div>
            )}

            <Field label="Nama menu">
              <input
                required
                className={getInputStyle("nama_menu")}
                type="text"
                value={form.nama_menu}
                onChange={(e) => {
                  setForm({ ...form, nama_menu: e.target.value });
                  if (fieldErrors.nama_menu)
                    setFieldErrors({ ...fieldErrors, nama_menu: null });
                }}
              />
              {fieldErrors.nama_menu && (
                <p className="mt-1 text-xs text-red-600 font-semibold">
                  {fieldErrors.nama_menu}
                </p>
              )}
            </Field>

            <Field label="Kategori">
              <select
                required
                className={getInputStyle("kategori")}
                value={form.kategori}
                onChange={(e) => {
                  setForm({ ...form, kategori: e.target.value });
                  if (fieldErrors.kategori)
                    setFieldErrors({ ...fieldErrors, kategori: null });
                }}
              >
                <option value="dimsum">Dimsum</option>
                <option value="minuman">Minuman</option>
              </select>
              {fieldErrors.kategori && (
                <p className="mt-1 text-xs text-red-600 font-semibold">
                  {fieldErrors.kategori}
                </p>
              )}
            </Field>

            <Field label="Harga (rupiah)">
              <input
                required
                className={getInputStyle("harga")}
                type="number"
                min="0"
                step="1"
                value={form.harga}
                onChange={(e) => {
                  setForm({ ...form, harga: e.target.value });
                  if (fieldErrors.harga)
                    setFieldErrors({ ...fieldErrors, harga: null });
                }}
              />
              {fieldErrors.harga && (
                <p className="mt-1 text-xs text-red-600 font-semibold">
                  {fieldErrors.harga}
                </p>
              )}
            </Field>

            <Field label="Deskripsi">
              <textarea
                required
                className={getInputStyle("deskripsi")}
                rows="3"
                value={form.deskripsi}
                onChange={(e) => {
                  setForm({ ...form, deskripsi: e.target.value });
                  if (fieldErrors.deskripsi)
                    setFieldErrors({ ...fieldErrors, deskripsi: null });
                }}
              />
              {fieldErrors.deskripsi && (
                <p className="mt-1 text-xs text-red-600 font-semibold">
                  {fieldErrors.deskripsi}
                </p>
              )}
            </Field>

            <label className="flex min-h-12 items-center gap-3 rounded-xl bg-stone-50 p-3 cursor-pointer">
              <input
                type="checkbox"
                className="h-5 w-5 accent-rose-600"
                checked={form.tersedia}
                onChange={(e) =>
                  setForm({ ...form, tersedia: e.target.checked })
                }
              />
              <span className="text-sm font-medium">
                Menu tersedia untuk dipesan
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => setModal(false)}
              >
                Batal
              </Button>

              <Button type="submit" disabled={saving}>
                {saving && (
                  <LoaderCircle className="animate-spin" size={18} />
                )}
                {saving ? "Menyimpan..." : "Simpan Menu"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
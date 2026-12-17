import { supabase } from "../lib/supabase";

const ORDER_STATUSES = [
  "Menunggu",
  "Dikonfirmasi",
  "Diproses",
  "Selesai",
  "Dibatalkan",
];

// FETCH DATA DENGAN JOIN TABEL PEMBAYARAN DAN DETAIL PESANAN
export async function getOrders() {
  return supabase
    .from("pesanan")
    .select(`
      *,
      pembayaran (*),
      detail_pesanan (
        *,
        menus (*)
      )
    `)
    .order("created_at", { ascending: false });
}

export async function updateOrderStatus(orderId, newStatus) {
  // Jika pesanan dibatalkan, kembalikan stok_porsi ke masing-masing menu
  if (newStatus === "Dibatalkan") {
    const { data: existingOrder } = await supabase
      .from("pesanan")
      .select("status, detail_pesanan(menu_id, jumlah)")
      .eq("id", orderId)
      .single();

    if (
      existingOrder &&
      existingOrder.status !== "Dibatalkan" &&
      Array.isArray(existingOrder.detail_pesanan)
    ) {
      for (const item of existingOrder.detail_pesanan) {
        const { data: menuRow } = await supabase
          .from("menus")
          .select("stok_porsi")
          .eq("id", item.menu_id)
          .single();

        if (menuRow) {
          const restored =
            Number(menuRow.stok_porsi ?? 0) + Number(item.jumlah || 0);

          await supabase
            .from("menus")
            .update({ stok_porsi: restored })
            .eq("id", item.menu_id);
        }
      }
    }
  }

  return supabase
    .from("pesanan")
    .update({ status: newStatus })
    .eq("id", orderId);
}

export async function createOrder(orderData) {
  try {
    const {
      pelanggan_id,
      items = [],
      metode_pembayaran = "Cash",
      catatan = "",
      total_bayar,
    } = orderData || {};

    if (!pelanggan_id) {
      throw new Error("Pengguna belum login.");
    }

    if (!items || items.length === 0) {
      throw new Error("Keranjang masih kosong.");
    }

    const details = items.map((item) => {
      const menu_id = item.menu_id ?? item.id;
      const jumlah = Number(item.jumlah ?? item.qty ?? 1);
      const harga_satuan = Number(
        item.harga_satuan ?? item.harga ?? item.price ?? 0
      );

      if (menu_id == null) {
        throw new Error("ID menu tidak ditemukan.");
      }

      if (!Number.isInteger(jumlah) || jumlah < 1) {
        throw new Error("Jumlah pesanan tidak valid.");
      }

      if (!Number.isFinite(harga_satuan) || harga_satuan < 0) {
        throw new Error("Harga menu tidak valid.");
      }

      return {
        menu_id,
        jumlah,
        harga_satuan,
        level_pedas: item.level_pedas ?? null,
        subtotal: jumlah * harga_satuan,
      };
    });

    // 0. Validasi ketersediaan stok_porsi pada masing-masing menu sebelum menyimpan pesanan
    for (const item of details) {
      const { data: menuCheck, error: menuCheckError } = await supabase
        .from("menus")
        .select("id, nama_menu, stok_porsi")
        .eq("id", item.menu_id)
        .single();

      if (menuCheckError || !menuCheck) {
        throw new Error(`Menu dengan ID ${item.menu_id} tidak ditemukan.`);
      }

      const tersedia = Number(menuCheck.stok_porsi ?? 0);
      if (tersedia <= 0) {
        throw new Error(
          `Maaf, stok porsi "${menuCheck.nama_menu}" sudah habis.`
        );
      }

      if (item.jumlah > tersedia) {
        throw new Error(
          `Stok porsi "${menuCheck.nama_menu}" hanya tersisa ${tersedia} porsi.`
        );
      }
    }

    const total_harga = details.reduce(
      (total, item) => total + item.subtotal,
      0
    );

    const nominalTotalBayar = Number(total_bayar ?? total_harga ?? 0);
    const kode_pesanan = `DS-${Date.now()}`;

    // 1. Simpan pesanan utama (status awal Menunggu untuk Cash maupun Midtrans QRIS)
    const { data: order, error: orderError } = await supabase
      .from("pesanan")
      .insert([
        {
          pelanggan_id,
          kode_pesanan,
          total_harga,
          status: "Menunggu",
          catatan,
        },
      ])
      .select()
      .single();

    if (orderError) throw orderError;

    const orderId = order.id;

    // 2. Simpan detail pesanan
    const detailItems = details.map((d) => ({
      pesanan_id: orderId,
      menu_id: d.menu_id,
      jumlah: d.jumlah,
      harga_satuan: d.harga_satuan,
    }));

    const { error: detailError } = await supabase
      .from("detail_pesanan")
      .insert(detailItems);

    if (detailError) throw detailError;

    // 3. Simpan data pembayaran awal (Menunggu & total_bayar wajib terisi)
    const { error: paymentError } = await supabase
      .from("pembayaran")
      .insert([
        {
          pesanan_id: orderId,
          metode_pembayaran,
          status_pembayaran: "Menunggu",
          total_bayar: nominalTotalBayar,
          dibayar_pada: null,
        },
      ]);

    if (paymentError) throw paymentError;

    // 4. Potong stok_porsi siap jual pada tabel menus (stok_bahan_baku tidak dipotong lagi)
    for (const item of details) {
      const { data: currentMenu } = await supabase
        .from("menus")
        .select("stok_porsi")
        .eq("id", item.menu_id)
        .single();

      if (currentMenu) {
        const porsiLama = Number(currentMenu.stok_porsi ?? 0);
        const porsiBaru = Math.max(0, porsiLama - item.jumlah);

        await supabase
          .from("menus")
          .update({ stok_porsi: porsiBaru })
          .eq("id", item.menu_id);
      }
    }

    return { data: order, error: null };
  } catch (error) {
    return {
      data: null,
      error,
    };
  }
}
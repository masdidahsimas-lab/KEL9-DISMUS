import { supabase } from "../lib/supabase";

// 1. Fetch Menu + Ambil Stok Porsi Siap Jual (bukan dihitung ulang dari sisa bahan mentah)
export async function getMenusWithPortions() {
  const { data: menus, error } = await supabase
    .from("menus")
    .select(`
      *,
      menu_bahan_baku (
        id,
        menu_id,
        bahan_id,
        jumlah_dibutuhkan,
        stok_bahan_baku (
          id,
          nama_bahan,
          jumlah_stok,
          satuan
        )
      )
    `)
    .order("created_at", { ascending: false });

  if (error) throw error;

  return (menus || []).map((menu) => {
    const resep = menu.menu_bahan_baku || [];
    const pcsAdonan = Number(menu.pcs_per_adonan);
    const pcsPorsi = Number(menu.pcs_per_porsi);
    const hasRecipe = resep.length > 0 && pcsAdonan > 0 && pcsPorsi > 0;
    const stokPorsi = Math.max(0, Number(menu.stok_porsi ?? 0));

    return {
      ...menu,
      estimasi_porsi: hasRecipe ? stokPorsi : 0,
      has_recipe: hasRecipe,
    };
  });
}

// 2. Simpan Resep, Potong Bahan Baku (sesuai satuan pc/kg/dll), & Kunci Stok Porsi Batch
export async function saveMenuRecipe(
  menuId,
  recipeItems,
  configData = {},
  potongStok = true
) {
  const pcsPerAdonan = Number(configData.pcs_per_adonan);
  const pcsPerPorsi = Number(configData.pcs_per_porsi);
  const porsiBatchBaru =
    pcsPerAdonan > 0 && pcsPerPorsi > 0
      ? Math.floor(pcsPerAdonan / pcsPerPorsi)
      : 0;

  // Jika opsi potong stok / produksi batch aktif:
  // 1) Kurangi stok_bahan_baku sesuai satuan (pc, kg, gram, dll)
  // 2) Set stok_porsi pada menu + catat jam diatur
  if (potongStok && recipeItems && recipeItems.length > 0) {
    for (const item of recipeItems) {
      const bahanId = Number(item.bahan_id);
      const butuh = Number(item.jumlah_dibutuhkan);

      const { data: bahanCurrent } = await supabase
        .from("stok_bahan_baku")
        .select("jumlah_stok")
        .eq("id", bahanId)
        .single();

      if (bahanCurrent) {
        const stokLama = Number(bahanCurrent.jumlah_stok || 0);
        // Pembulatan 4 desimal agar satuan kg/liter (misal 1.5 - 0.25) tidak error floating-point
        const stokBaru = Math.max(0, Number((stokLama - butuh).toFixed(4)));

        await supabase
          .from("stok_bahan_baku")
          .update({
            jumlah_stok: stokBaru,
            updated_at: new Date().toISOString(),
          })
          .eq("id", bahanId);
      }
    }

    const { error: menuError } = await supabase
      .from("menus")
      .update({
        pcs_per_adonan: pcsPerAdonan,
        pcs_per_porsi: pcsPerPorsi,
        stok_porsi: porsiBatchBaru,
        stok_diatur_pada: new Date().toISOString(),
      })
      .eq("id", menuId);

    if (menuError) throw menuError;
  } else {
    // Jika hanya ubah komposisi resep tanpa masak batch baru, pertahankan stok_porsi yang sedang berjalan
    const { error: menuError } = await supabase
      .from("menus")
      .update({
        pcs_per_adonan: pcsPerAdonan,
        pcs_per_porsi: pcsPerPorsi,
      })
      .eq("id", menuId);

    if (menuError) throw menuError;
  }

  // Hapus mapping resep lama
  const { error: deleteError } = await supabase
    .from("menu_bahan_baku")
    .delete()
    .eq("menu_id", menuId);

  if (deleteError) throw deleteError;

  if (!recipeItems || recipeItems.length === 0) return true;

  // Insert mapping resep baru
  const rowsToInsert = recipeItems.map((item) => ({
    menu_id: menuId,
    bahan_id: Number(item.bahan_id),
    jumlah_dibutuhkan: Number(item.jumlah_dibutuhkan),
  }));

  const { error: insertError } = await supabase
    .from("menu_bahan_baku")
    .insert(rowsToInsert);

  if (insertError) throw insertError;

  return true;
}

// 3. Kurangi Stok Porsi Menu Saat Pelanggan Membeli (dipanggil saat Checkout)
export async function deductMenuPortions(orderItems = []) {
  for (const item of orderItems) {
    const menuId = Number(item.menu_id || item.id);
    const qtyBeli = Number(item.jumlah || item.qty || item.quantity || 0);
    if (!menuId || qtyBeli <= 0) continue;

    const { data: currentMenu } = await supabase
      .from("menus")
      .select("stok_porsi")
      .eq("id", menuId)
      .single();

    if (currentMenu) {
      const porsiLama = Number(currentMenu.stok_porsi ?? 0);
      const porsiBaru = Math.max(0, porsiLama - qtyBeli);

      await supabase
        .from("menus")
        .update({ stok_porsi: porsiBaru })
        .eq("id", menuId);
    }
  }
}

// 4. Clear / Kosongkan Seluruh Resep & Reset Stok Porsi Menu
export async function clearMenuRecipe(menuId) {
  const { error: menuError } = await supabase
    .from("menus")
    .update({
      pcs_per_adonan: null,
      pcs_per_porsi: null,
      stok_porsi: 0,
      stok_diatur_pada: null,
    })
    .eq("id", menuId);

  if (menuError) throw menuError;

  const { error: deleteError } = await supabase
    .from("menu_bahan_baku")
    .delete()
    .eq("menu_id", menuId);

  if (deleteError) throw deleteError;

  return true;
}
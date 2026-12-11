import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, AlertCircle, CheckCircle2, X } from "lucide-react";
import Swal from "sweetalert2";
import { AuthProvider } from "./context/AuthContext";
import { supabase } from "./lib/supabase";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import AuthModal from "./components/AuthModal";
import CartDrawer from "./components/CartDrawer";
import ProfilePage from "./pages/ProfilePage";

import Dashboard from "./pages/Dashboard";
import MenuPage from "./pages/MenuPage";
import MenuManagement from "./pages/manajer/MenuManagement";
import KelolaKaryawan from "./pages/manajer/KelolaKaryawan";
import ManagerReports from "./pages/manajer/ManagerReports";
import OrdersPage from "./pages/OrdersPage";
import StockPage from "./pages/StockPage";

import DashboardCust from "./pages/pelanggan/DashboardCust";
import Checkout from "./pages/pelanggan/Checkout";
import CustomerHistory from "./pages/pelanggan/CustomerHistory";
import CustomerCatalog from "./pages/pelanggan/CustomerCatalog";

import { CartProvider, useCart } from "./context/CartContext";
import { getMenusWithPortions } from "./services/recipeService";
import { getOrders, updateOrderStatus } from "./services/orderService";
import {
  getStock,
  saveStock as saveStockService,
  deleteStock as deleteStockService,
} from "./services/stockService";
import { getCurrentUser, logoutUser } from "./services/authService";

const labels = {
  katalog: "Katalog Dimsum",
  dashboard: "Dashboard Utama",
  menus: "Kelola Menu",
  resep: "Resep Menu & Stok Porsi",
  pesanan: "Pesanan",
  stok: "Stok Bahan Baku",
  laporan: "Laporan Penjualan",
  checkout: "Checkout & Pembayaran",
  riwayat: "Riwayat Pembelian",
  kelola_karyawan: "Kelola Karyawan",
  tambah_karyawan: "Kelola Karyawan",
  profil: "Profil Saya",
};

const getUserRole = (user) => {
  if (!user) return "pelanggan";

  const rawRole =
    user?.profile?.role ||
    user?.user_metadata?.role ||
    user?.user_metadata?.akses ||
    user?.app_metadata?.role ||
    user?.app_metadata?.akses ||
    "";

  const roleFromMeta = String(rawRole).toLowerCase().trim();
  const validRoles = ["pelanggan", "karyawan", "manajer", "manager"];
  if (validRoles.includes(roleFromMeta)) return roleFromMeta;

  const savedUserId = localStorage.getItem("dimsum_user_id");
  const savedRole = String(localStorage.getItem("dimsum_user_role") || "")
    .toLowerCase()
    .trim();

  if (savedUserId === user.id && validRoles.includes(savedRole)) {
    return savedRole;
  }

  return "pelanggan";
};

function MainApp() {
  const [page, setPage] = useState("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [menus, setMenus] = useState([]);
  const [orders, setOrders] = useState([]);
  const [stock, setStock] = useState([]);
  const [user, setUser] = useState(null);
  const [role, setRole] = useState("pelanggan");

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutLoading] = useState(false);
  const { cart } = useCart();

  // Deklarasikan role helper sebelum useEffect agar tidak terkena ReferenceError
  const isManager = role === "manajer" || role === "manager";
  const isManagerOrStaff = isManager || role === "karyawan";

  const applyUser = useCallback((nextUser) => {
    const nextRole = getUserRole(nextUser);
    setUser(nextUser);
    setRole(nextRole);

    if (nextUser?.id) {
      localStorage.setItem("dimsum_user_id", nextUser.id);
      localStorage.setItem("dimsum_user_role", nextRole);
    } else {
      localStorage.removeItem("dimsum_user_id");
      localStorage.removeItem("dimsum_user_role");
    }
  }, []);

  const refresh = useCallback(
    async (showSpinner = false) => {
      if (!supabase) {
        setError("Konfigurasi Supabase belum ada.");
        setLoading(false);
        return;
      }

      if (showSpinner) setLoading(true);
      setError("");

      try {
        const [menuData, ordersRes, stockRes, userRes] = await Promise.all([
          getMenusWithPortions(),
          getOrders(),
          getStock(),
          getCurrentUser(),
        ]);

        setMenus(menuData || []);
        setOrders(ordersRes.data || []);
        setStock(stockRes.data || []);

        if (userRes?.data) {
          applyUser(userRes.data);
        } else if (!userRes?.error) {
          applyUser(null);
          setRole("pelanggan");
        }
      } catch (err) {
        setError(`Gagal mengambil data dari Supabase: ${err.message}`);
      } finally {
        setLoading(false);
      }
    },
    [applyUser]
  );

  useEffect(() => {
    refresh(true);

    if (!supabase) return;

    const { data: authListener } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === "SIGNED_OUT" || !session?.user) {
          applyUser(null);
          return;
        }

        const userRes = await getCurrentUser();
        if (userRes?.data) {
          applyUser(userRes.data);
        } else {
          applyUser(session.user);
        }
      }
    );

    const realtimeChannel = supabase
      .channel("dimsumku-global-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public" },
        () => {
          refresh(false);
        }
      )
      .subscribe();

    return () => {
      authListener.subscription.unsubscribe();
      supabase.removeChannel(realtimeChannel);
    };
  }, [applyUser, refresh]);

  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(""), 3500);
    return () => clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    if (loading || !isManagerOrStaff || !user?.id || page === "resep") return;

    const unconfiguredMenus = menus.filter((m) => !m.has_recipe);
    if (unconfiguredMenus.length === 0) return;

    const popupKey = `dimsum_unconfigured_stock_popup_${user.id}`;
    if (sessionStorage.getItem(popupKey)) return;
    sessionStorage.setItem(popupKey, "1");

    const listHtml = unconfiguredMenus
      .slice(0, 5)
      .map((m) => `• <strong>${m.nama_menu}</strong>`)
      .join("<br/>");

    Swal.fire({
      icon: "warning",
      title: "Update Stok Menu",
      html: `Terdapat <strong>${unconfiguredMenus.length} menu</strong> yang belum ditentukan stok/resepnya (belum muncul di pelanggan):<br/><div style="text-align:left;margin-top:8px;padding:8px 12px;background:#fffbeb;border-radius:10px;font-size:13px;">${listHtml}</div>`,
      showCancelButton: true,
      confirmButtonColor: "#d97706",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Update Stok Sekarang",
      cancelButtonText: "Nanti Saja",
    }).then((res) => {
      if (res.isConfirmed) {
        setPage("resep");
      }
    });
  }, [loading, isManagerOrStaff, user?.id, menus, page]);

  async function handleCheckoutProcess() {
    if (checkoutLoading) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (cart.length === 0) {
      setError("Keranjang belanja Anda masih kosong.");
      return;
    }
    setPage("checkout");
  }

  async function changeStatus(order, status) {
    const { error } = await updateOrderStatus(order.id, status);
    if (error) {
      setError(`Status pesanan gagal diubah: ${error.message}`);
      return;
    }
    setMessage("Status pesanan berhasil diperbarui.");
    refresh();
  }

  async function saveStock(data, id) {
    const { error } = await saveStockService(data, id);
    if (error) {
      setError(`Stok gagal disimpan: ${error.message}`);
      throw error;
    }
    setMessage("Data stok berhasil disimpan.");
    await refresh();
  }

  async function handleDeleteStock(id) {
    const { error } = await deleteStockService(id);
    if (error) {
      setError(`Stok gagal dihapus: ${error.message}`);
      return { error };
    }
    setStock((prevStock) => prevStock.filter((item) => item.id !== id));
    setMessage("Bahan baku berhasil dihapus.");
    return { error: null };
  }

  async function handleLogout() {
    const result = await Swal.fire({
      title: "Konfirmasi Keluar",
      text: "Apakah Anda yakin ingin keluar dari akun ini?",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#e11d48",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Ya, Keluar!",
      cancelButtonText: "Batal",
    });

    if (!result.isConfirmed) return;

    const res = await logoutUser();
    if (res?.error) {
      Swal.fire({
        icon: "error",
        title: "Gagal Keluar",
        text: res.error.message,
        confirmButtonColor: "#e11d48",
      });
      return;
    }

    applyUser(null);
    setPage("katalog");

    Swal.fire({
      icon: "success",
      title: "Berhasil Keluar",
      text: "Anda telah keluar dari akun.",
      timer: 1500,
      showConfirmButton: false,
    });
  }

  const renderManagerContent = () => {
    switch (page) {
      case "dashboard":
        return (
          <Dashboard
            userRole={role}
            menus={menus}
            orders={orders}
            stock={stock}
            user={user}
            onNavigate={setPage}
            onRefresh={refresh}
          />
        );
      case "profil":
        return <ProfilePage user={user} role={role} onRefresh={refresh} />;
      case "menus":
        return (
          <MenuPage
            menus={menus}
            onRefresh={refresh}
            onError={setError}
            onMessage={setMessage}
            onNavigate={setPage}
          />
        );
      case "resep":
        return <MenuManagement onRefresh={refresh} />;
      case "pesanan":
        return (
          <OrdersPage
            orders={orders}
            onStatus={changeStatus}
            onError={setError}
            onRefresh={refresh}
          />
        );
      case "stok":
        return (
          <StockPage
            stock={stock}
            onSave={saveStock}
            onDelete={handleDeleteStock}
            onRefresh={refresh}
            onError={setError}
          />
        );
      case "laporan":
        return <ManagerReports orders={orders} />;
      case "kelola_karyawan":
      case "tambah_karyawan":
        return isManager ? (
          <KelolaKaryawan />
        ) : (
          <Dashboard
            userRole={role}
            menus={menus}
            orders={orders}
            stock={stock}
            user={user}
            onNavigate={setPage}
            onRefresh={refresh}
          />
        );
      default:
        return (
          <Dashboard
            userRole={role}
            menus={menus}
            orders={orders}
            stock={stock}
            user={user}
            onNavigate={setPage}
            onRefresh={refresh}
          />
        );
    }
  };

  const renderCustomerContent = () => {
    switch (page) {
      case "dashboard":
        return (
          <DashboardCust
            menus={menus}
            orders={orders}
            stock={stock}
            user={user}
            onNavigate={setPage}
          />
        );
      case "profil":
        return <ProfilePage user={user} role={role} onRefresh={refresh} />;
      case "checkout":
        return (
          <Checkout
            onRefresh={refresh}
            onOpenAuth={() => setAuthModalOpen(true)}
            onNavigate={setPage}
            onOrderSuccess={() => {
              setMessage("Pesanan berhasil dibuat!");
              refresh();
              setPage("riwayat");
            }}
          />
        );
      case "riwayat":
        return <CustomerHistory onNavigate={setPage} />;
      case "katalog":
      default:
        return (
          <CustomerCatalog
            menus={menus}
            onCheckout={handleCheckoutProcess}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#faf8f7]">
      <Sidebar
        page={page}
        onNavigate={setPage}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        role={role}
      />

      <div className="min-h-screen lg:pl-[260px]">
        <Header
          title={labels[page] || "Dashboard"}
          onRefresh={() => refresh(true)}
          onOpen={() => setSidebarOpen(true)}
          user={user}
          role={role}
          onLoginClick={() => setAuthModalOpen(true)}
          onLogout={handleLogout}
        />

        <main className="mx-auto max-w-[1500px] p-4 sm:p-7 lg:p-9">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-800"
            >
              <AlertCircle className="mt-0.5 shrink-0" />
              <p className="flex-1 text-sm leading-6">{error}</p>
              <button onClick={() => setError("")} aria-label="Tutup pesan">
                <X size={18} />
              </button>
            </div>
          )}

          {message && (
            <div
              role="status"
              className="mb-5 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-800"
            >
              <CheckCircle2 size={20} />
              {message}
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[350px] flex-col items-center justify-center gap-4 text-stone-500">
              <LoaderCircle className="animate-spin text-amber-600" size={35} />
              <p>Memuat data Supabase...</p>
            </div>
          ) : isManagerOrStaff ? (
            renderManagerContent()
          ) : (
            renderCustomerContent()
          )}
        </main>
      </div>

      <CartDrawer onCheckout={handleCheckoutProcess} />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(u) => {
          const nextRole = getUserRole(u);
          applyUser(u);
          setMessage("Berhasil masuk! Selamat datang.");
          setAuthModalOpen(false);

          if (nextRole === "pelanggan") {
            setPage("katalog");
          } else {
            setPage("dashboard");
          }
        }}
        onError={setError}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <MainApp />
      </CartProvider>
    </AuthProvider>
  );
}
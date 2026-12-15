"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Plus, Search, Upload } from "lucide-react";
import { toast } from "sonner";

type Customer = Record<string, string | number | null>;
type ChatMessage = {
  role: "assistant" | "user";
  text: string;
};
type Activity = {
  id: number;
  created_at: string;
  telegram_user_id: number | null;
  telegram_name: string | null;
  telegram_username: string | null;
  action: string;
  command_preview: string | null;
  target_id: number | null;
  outcome: "started" | "success" | "failed" | "denied";
};
type DashboardCacheSection = "customers" | "limiter" | "tarif" | "history";
type DashboardCacheEntry = {
  savedAt: number;
  query: string;
  payload: unknown;
};
type AdminSearchResult = Record<string, unknown>;
export type PageId = "customers" | "limiter" | "tarif" | "admin_tools" | "history";
type ReferencePage = Exclude<PageId, "customers" | "admin_tools" | "history">;

const dashboardCacheTtlMs = 60_000;
const dashboardCacheMaxChars = 2_500_000;

function isDashboardCacheEntry(value: unknown): value is DashboardCacheEntry {
  return typeof value === "object" && value !== null &&
    "savedAt" in value && typeof value.savedAt === "number" &&
    "query" in value && typeof value.query === "string" &&
    "payload" in value;
}

function readDashboardCache<T>(key: string, query: string): T | null {
  try {
    const serialized = window.sessionStorage.getItem(key);
    if (!serialized) return null;

    let entry: unknown;
    try {
      entry = JSON.parse(serialized);
    } catch (caught) {
      console.warn("Ignoring malformed dashboard cache.", caught);
      window.sessionStorage.removeItem(key);
      return null;
    }

    if (!isDashboardCacheEntry(entry)) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    if (Date.now() - entry.savedAt > dashboardCacheTtlMs || entry.query !== query) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return entry.payload as T;
  } catch (caught) {
    console.warn("Dashboard cache is unavailable; loading fresh data.", caught);
    return null;
  }
}

function writeDashboardCache(key: string, query: string, payload: unknown) {
  try {
    const serialized = JSON.stringify({ savedAt: Date.now(), query, payload });
    if (serialized.length > dashboardCacheMaxChars) {
      console.warn("Dashboard cache skipped because the response exceeds its storage limit.");
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, serialized);
  } catch (caught) {
    console.warn("Dashboard cache could not be saved.", caught);
  }
}

const pageInfo: Record<PageId, { title: string; description: string }> = {
  customers: {
    title: "Data Pelanggan",
    description: "Kelola dan telusuri semua kolom data pelanggan",
  },
  limiter: {
    title: "Data Limiter",
    description: "Lihat data pemakaian dan status limiter",
  },
  tarif: {
    title: "Daftar Tarif",
    description: "Lihat referensi paket dan tarif layanan",
  },
  admin_tools: {
    title: "Fitur Admin",
    description: "Pencarian pelanggan, perbandingan tarif, dan laporan",
  },
  history: {
    title: "Riwayat Pelanggan",
    description: "Aktivitas dan perintah terbaru dari Telegram",
  },
};

const pageTabs: Array<{ id: PageId; label: string; icon: string }> = [
  { id: "customers", label: "Pelanggan", icon: "◎" },
  { id: "limiter", label: "Limiter", icon: "⌁" },
  { id: "tarif", label: "Tarif", icon: "Rp" },
  { id: "admin_tools", label: "Fitur Admin", icon: "✦" },
  { id: "history", label: "Riwayat", icon: "◷" },
];

const pageSlugs: Record<PageId, string> = {
  customers: "",
  limiter: "limiter",
  tarif: "tarif",
  admin_tools: "fitur-admin",
  history: "riwayat",
};

function pageFromPathname(pathname: string): PageId {
  const slug = pathname.replace(/^\/dashboard\/?/, "");
  if (slug === "limiter") return "limiter";
  if (slug === "tarif") return "tarif";
  if (slug === "fitur-admin") return "admin_tools";
  if (slug === "riwayat") return "history";
  return "customers";
}

const chatSuggestions = [
  { label: "Cari pelanggan", prompt: "CARI Budi" },
  { label: "Periksa tarif HSSP", prompt: "HSSP 295470000" },
  { label: "Laporan tunggakan", prompt: "Unduh laporan tunggakan" },
  { label: "Laporan selisih HSSP", prompt: "Unduh laporan selisih HSSP" },
];

function isReferencePage(page: PageId): page is ReferencePage {
  return page === "limiter" || page === "tarif";
}

const field = (row: Customer, name: string) => row[name] ?? "";
const displayValue = (value: unknown) =>
  value === null || value === undefined || value === "" ? "—" : String(value);
const formatMoney = (value: unknown) => {
  if (value === null || value === undefined || value === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `Rp ${new Intl.NumberFormat("id-ID").format(amount)}`
    : "—";
};

export default function Dashboard({
  initialAdminUsername,
  initialPage,
}: {
  initialAdminUsername: string;
  initialPage: PageId;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [activePage, setActivePage] = useState<PageId>(initialPage);
  const activePageRef = useRef(initialPage);
  const [rows, setRows] = useState<Customer[]>([]);
  const [customerColumns, setCustomerColumns] = useState<string[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [referenceRows, setReferenceRows] = useState<Customer[]>([]);
  const [referenceColumns, setReferenceColumns] = useState<string[]>([]);
  const [referenceTotal, setReferenceTotal] = useState(0);
  const [referencePage, setReferencePage] = useState(1);
  const [referencePageSize, setReferencePageSize] = useState(50);
  const [referenceSearch, setReferenceSearch] = useState("");
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [adminSearch, setAdminSearch] = useState("");
  const [adminSearchType, setAdminSearchType] = useState<"cari" | "hssp">("cari");
  const [adminSearchRows, setAdminSearchRows] = useState<AdminSearchResult[]>([]);
  const [adminSearchLoading, setAdminSearchLoading] = useState(false);
  const [adminSearchError, setAdminSearchError] = useState("");
  const [adminDownloadLoading, setAdminDownloadLoading] = useState("");
  const [workbookUploadFile, setWorkbookUploadFile] = useState<File | null>(null);
  const [workbookUploading, setWorkbookUploading] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | number | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([
    {
      role: "assistant",
        text: "Selamat datang, Admin!\n\nSaya siap membantu:\n1. Mencari data pelanggan (CARI) berdasarkan nama, nomor telepon, atau ND.\n2. Memeriksa tarif HSSP.\n3. Mengunduh laporan tunggakan atau selisih HSSP.\n\nContoh permintaan:\n- CARI Budi\n- HSSP 295470000\n- Unduh laporan tunggakan",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const adminUsername = initialAdminUsername;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [chatBusy, setChatBusy] = useState(false);
  const chatOutputRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const workbookInputRef = useRef<HTMLInputElement>(null);
  const referenceRequestId = useRef(0);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("admin-theme");
    const initialTheme = savedTheme === "dark" ? "dark" : "light";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileNavOpen(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileNavOpen]);

  useEffect(() => {
    const routePage = pageFromPathname(pathname);
    if (routePage === activePageRef.current) return;
    activePageRef.current = routePage;
    referenceRequestId.current += 1;
    setReferenceLoading(false);
    setActivePage(routePage);
    if (isReferencePage(routePage)) {
      setReferenceError("");
      setReferenceRows([]);
      setReferenceColumns([]);
      setReferenceTotal(0);
      setReferenceSearch("");
      setReferencePage(1);
    }
  }, [pathname]);

  function toggleTheme() {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("admin-theme", nextTheme);
    notify(`Mode ${nextTheme === "dark" ? "gelap" : "terang"} diaktifkan.`, "info");
  }

  async function api(
    action: string,
    options?: RequestInit & { search?: string; table?: ReferencePage; page?: number },
  ) {
    const { search: searchValue, table, page, ...requestOptions } = options || {};
    const url = new URL("/api/data", window.location.origin);
    url.searchParams.set("action", action);
    if (searchValue) url.searchParams.set("search", searchValue);
    if (table) url.searchParams.set("table", table);
    if (page !== undefined) url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      ...requestOptions,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Permintaan gagal.");
    return payload;
  }

  const dashboardCacheKey = (section: DashboardCacheSection) =>
    `telebot-dashboard-cache:v1:${encodeURIComponent(adminUsername)}:${section}`;

  function invalidateDashboardCache(...sections: DashboardCacheSection[]) {
    for (const section of sections) {
      try {
        window.sessionStorage.removeItem(dashboardCacheKey(section));
      } catch (caught) {
        console.warn("Dashboard cache could not be cleared.", caught);
      }
    }
  }

  async function cachedApi<T>(
    section: DashboardCacheSection,
    query: string,
    fetchData: () => Promise<T>,
    forceRefresh = false,
  ): Promise<T> {
    const key = dashboardCacheKey(section);
    if (!forceRefresh) {
      const cached = readDashboardCache<T>(key, query);
      if (cached !== null) return cached;
    }

    const result = await fetchData();
    writeDashboardCache(key, query, result);
    return result;
  }

  async function loadData(value = search) {
    const query = value.trim();
    setError("");
    if (!query) {
      const cached = readDashboardCache<{ data?: Customer[]; columns?: string[] }>(
        dashboardCacheKey("customers"),
        "",
      );
      if (cached !== null) {
        setRows(cached.data || []);
        setCustomerColumns(cached.columns || []);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    try {
      const result = query
        ? await api("data", { search: query })
        : await cachedApi("customers", "", () => api("data"));
      setRows(result.data || []);
      setCustomerColumns(result.columns || []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Data pelanggan belum dapat dimuat.";
      setError(message);
      notify(message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory(forceRefresh = false) {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await cachedApi(
        "history",
        "latest-100",
        () => api("logs"),
        forceRefresh,
      );
      setActivities(result.data || []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Riwayat aktivitas belum dapat dimuat.";
      setHistoryError(message);
      notify(message, "error");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function loadReference(
    table: ReferencePage,
    value = referenceSearch,
    page = referencePage,
    forceRefresh = false,
  ) {
    const requestId = ++referenceRequestId.current;
    setReferenceLoading(true);
    setReferenceError("");
    try {
      const query = JSON.stringify({ search: value, page });
      const result = await cachedApi(
        table,
        query,
        () => api("reference", { table, search: value, page }),
        forceRefresh,
      );
      if (requestId !== referenceRequestId.current) return;
      setReferenceRows(result.data || []);
      setReferenceColumns(result.columns || []);
      setReferenceTotal(Number(result.total || 0));
      setReferencePage(Number(result.page || 1));
      setReferencePageSize(Number(result.pageSize || 50));
    } catch (caught) {
      if (requestId !== referenceRequestId.current) return;
      const message = caught instanceof Error
        ? caught.message
        : "Data referensi belum dapat dimuat.";
      setReferenceError(message);
      notify(message, "error");
    } finally {
      if (requestId === referenceRequestId.current) setReferenceLoading(false);
    }
  }

  async function runAdminSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = adminSearch.trim();
    if (!query || adminSearchLoading) return;
    setAdminSearchLoading(true);
    setAdminSearchError("");
    try {
      const url = new URL("/api/data", window.location.origin);
      url.searchParams.set("action", "admin-search");
      url.searchParams.set("type", adminSearchType);
      url.searchParams.set("search", query);
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Pencarian admin belum berhasil.");
      setAdminSearchRows(payload.data || []);
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : "Pencarian admin belum berhasil.";
      setAdminSearchError(message);
      setAdminSearchRows([]);
      notify(message, "error");
    } finally {
      setAdminSearchLoading(false);
    }
  }

  async function downloadAdminReport(report: "tunggakan" | "hssp"): Promise<boolean> {
    if (adminDownloadLoading) return false;
    setAdminDownloadLoading(report);
    try {
      const url = new URL("/api/data", window.location.origin);
      url.searchParams.set("action", "admin-download");
      url.searchParams.set("report", report);
      const response = await fetch(url);
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "Unduhan laporan belum berhasil.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = report === "tunggakan" ? "data-tunggakan.csv" : "data-hssp-selisih.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      notify("Laporan berhasil diunduh.", "success");
      return true;
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : "Unduhan laporan belum berhasil.";
      notify(message, "error");
      return false;
    } finally {
      setAdminDownloadLoading("");
    }
  }

  useEffect(() => {
    if (activePage !== "history") return;
    loadHistory();
  }, [activePage]);

  useEffect(() => {
    if (!isReferencePage(activePage)) return;
    const timer = window.setTimeout(
      () => loadReference(activePage, referenceSearch, referencePage),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [activePage, referenceSearch, referencePage]);

  useEffect(() => {
    const output = chatOutputRef.current;
    if (output) output.scrollTop = output.scrollHeight;
  }, [chat, chatBusy]);

  useEffect(() => {
    if (!search.trim()) {
      const cached = readDashboardCache<{ data?: Customer[]; columns?: string[] }>(
        dashboardCacheKey("customers"),
        "",
      );
      if (cached !== null) {
        setRows(cached.data || []);
        setCustomerColumns(cached.columns || []);
        setError("");
        setLoading(false);
        return;
      }
    }

    const timer = window.setTimeout(() => loadData(search), search.trim() ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filteredCount = useMemo(() => rows.length, [rows]);

  function notify(message: string, type: "success" | "error" | "info" = "success") {
    if (type === "error") toast.error(message);
    else if (type === "info") toast.info(message);
    else toast.success(message);
  }

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    if (editing?.id !== undefined && editing.id !== null && editing.id !== "") {
      body.id = String(editing.id);
    }
    try {
      const result = await api("save", {
        method: "POST",
        body: JSON.stringify(body),
      });
      invalidateDashboardCache("customers", "history");
      setEditing(null);
      notify(result.message, "success");
      await loadData();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Gagal menyimpan.", "error");
    }
  }

  async function deleteCustomer(id: string | number | null) {
    setDeleteTarget(id);
  }

  async function confirmDeleteCustomer() {
    if (deleteTarget === null) return;
    try {
      const result = await api("delete", {
        method: "POST",
        body: JSON.stringify({ id: deleteTarget }),
      });
      invalidateDashboardCache("customers", "history");
      setDeleteTarget(null);
      notify(result.message, "success");
      await loadData();
    } catch (caught) {
      setDeleteTarget(null);
      notify(caught instanceof Error ? caught.message : "Gagal menghapus.", "error");
    }
  }

  async function uploadWorkbook() {
    if (!workbookUploadFile || workbookUploading) return;
    setWorkbookUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", workbookUploadFile);
      const response = await fetch("/api/data?action=import-excel", {
        method: "POST",
        body: formData,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Workbook belum dapat diimpor.");
      }

      invalidateDashboardCache("customers", "limiter", "tarif", "history");
      const summary = payload.data?.unchanged
        ? "Workbook ini sudah pernah diimpor; tidak ada perubahan."
        : `Impor selesai: ${payload.data?.customers ?? 0} pelanggan, ${payload.data?.limiter ?? 0} limiter, dan ${payload.data?.tarif ?? 0} tarif diproses.`;
      setWorkbookUploadFile(null);
      if (workbookInputRef.current) workbookInputRef.current.value = "";
      notify(payload.warning || summary, payload.warning ? "info" : "success");
      await loadData();
    } catch (caught) {
      notify(
        caught instanceof Error ? caught.message : "Workbook belum dapat diimpor.",
        "error",
      );
    } finally {
      setWorkbookUploading(false);
    }
  }

  async function logout() {
    setMobileNavOpen(false);
    const response = await fetch("/api/admin?action=logout", { method: "POST" });
    if (!response.ok) {
      notify("Keluar dari panel belum berhasil.", "error");
      return;
    }
    invalidateDashboardCache("customers", "limiter", "tarif", "history");
    notify("Anda telah keluar dari panel admin.", "info");
    router.replace("/login");
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    const query = chatInput.trim();
    if (!query || chatBusy) return;
    const submittedAt = Date.now();
    setChatBusy(true);
    setChat((current) => [...current, { role: "user", text: query }]);
    setChatInput("");

    const reportRequest = /\b(?:unduh|download|laporan|ekspor|export)\b/i.test(query);
    const reportType = /\b(?:hssp|selisih)\b/i.test(query)
      ? "hssp"
      : /\btunggakan?\b/i.test(query)
        ? "tunggakan"
        : null;
    const hsspRequest = /\bhssp\b/i.test(query);
    const searchType = hsspRequest ? "hssp" : "cari";
    const hsspMatch = query.match(/\bhssp\b\s*[:,-]?\s*(.+)$/i);
    const searchMatch = query.match(
      /^(?:(?:tolong|mohon|bisa)\s+)*(?:cari|carikan|temukan|search)\s*(?:data\s+)?(?:pelanggan\s+)?(?:dengan\s+)?(?:nama\s+)?[:,-]?\s*(.+)$/i,
    );
    let responseText = "";
    try {
      if (reportRequest && reportType) {
        const downloaded = await downloadAdminReport(reportType);
        responseText = downloaded
          ? `Baik, Admin. Laporan ${reportType === "hssp" ? "selisih HSSP" : "tunggakan"} berhasil diunduh.`
          : `Maaf, Admin. Laporan ${reportType === "hssp" ? "selisih HSSP" : "tunggakan"} belum berhasil diunduh.`;
      } else if (hsspRequest || searchMatch) {
        const searchTerm = hsspRequest
          ? hsspMatch?.[1].trim().replace(/[?!.]+$/, "").replace(/[ ()-]/g, "")
          : searchMatch?.[1]?.trim();
        if (!searchTerm) {
          responseText = hsspRequest
            ? "Admin, mohon kirim nomor ND atau telepon untuk pemeriksaan HSSP, misalnya: HSSP 295470000."
            : "Admin, mohon tuliskan nama, nomor telepon, atau ND setelah CARI.";
        } else {
          const url = new URL("/api/data", window.location.origin);
          url.searchParams.set("action", "admin-search");
          url.searchParams.set("type", searchType);
          url.searchParams.set("search", searchTerm.replace(/[?!.]+$/, "").trim());
          const response = await fetch(url, { headers: { Accept: "application/json" } });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || "Pencarian admin belum berhasil.");
          const results = payload.data as AdminSearchResult[];
          if (results.length === 0) {
            responseText = "Maaf, Admin. Data pelanggan yang cocok belum ditemukan.";
          } else {
            const summaries = results.map((result, index) => {
              const comparison = result.tariff_comparison && typeof result.tariff_comparison === "object"
                ? result.tariff_comparison as Record<string, unknown>
                : null;
              const details = [
                `- Nomor telepon: ${displayValue(result.NOTEL)} · ND: ${displayValue(result.ND_REFERENCE)}`,
                `- STO: ${displayValue(result.STO)} · Alamat: ${displayValue(result.ALAMAT)}`,
                `- Status layanan: ${displayValue(result.ASSET_STATUS)} · Bulan PS: ${displayValue(result.PERIODE_PS)}`,
                `- Paket: ${displayValue(result.CITEM)} · Jenis layanan: ${displayValue(result.IS_INDIHOME)}`,
                `- Tarif: ${formatMoney(result.ARPU)} (${formatMoney(result.TREMS_REV)} + ${formatMoney(result.TREMS_REV_REF)})`,
                `- Tarif dengan PPN: ${formatMoney(result.ARPU_PPN)}`,
                `- Pembayaran: ${displayValue(result.CEK_BAYAR)} · Tunggakan: ${displayValue(result.BLN_TGK)} bulan, ${formatMoney(result.TOT_TGK)}`,
                `- Unit: ${displayValue(result["UNIT (copy)"])} · Wilayah: ${displayValue(result.TELDA)} · Pengelola: ${displayValue(result.NAMA_AM)}`,
                `- Limiter: ${displayValue(result.usage_group)} · ${displayValue(result.conn_device_group)} · ${displayValue(result.bcp_jumlah_device)} perangkat · ${displayValue(result.radius_usage_tb)} TB · ${displayValue(result.ekosistem_group)}`,
              ];
              if (hsspRequest && comparison) {
                details.push(
                  `- Selisih HSSP: ${formatMoney(comparison.difference)} (dengan PPN ${formatMoney(comparison.differenceWithTax)})`,
                  `- Rekomendasi paket: ${displayValue(comparison.recommendedPackage)}`,
                );
                if (comparison.note) details.push(`- Catatan: ${String(comparison.note)}`);
              } else if (hsspRequest) {
                details.push("- Perbandingan tarif belum tersedia untuk data ini.");
              }
              return `${index + 1}. ${displayValue(result.NAMA)}\n${details.join("\n")}`;
            });
            responseText = `${summaries.length === 1
              ? "Berikut data yang saya temukan, Admin:"
              : `Admin, saya menemukan ${summaries.length} data yang cocok:`}\n\n${summaries.join("\n\n")}`;
          }
        }
      } else if (/^(hai|halo|helo|selamat pagi|selamat siang|selamat sore|selamat malam|terima kasih|makasih)\b/i.test(query)) {
        responseText = "Halo, Admin! Dengan senang hati, saya dapat membantu:\n1. Mencari data pelanggan (CARI).\n2. Memeriksa tarif HSSP.\n3. Mengunduh laporan tunggakan atau selisih HSSP.";
      } else {
        responseText = "Maaf, Admin. Saya dapat membantu:\n1. Mencari pelanggan berdasarkan nama, nomor telepon, atau ND.\n2. Memeriksa HSSP menggunakan nomor ND atau telepon.\n3. Mengunduh laporan tunggakan atau selisih HSSP.\n\nContoh permintaan:\n- CARI Budi\n- HSSP 295470000\n- Unduh laporan tunggakan";
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Asisten belum dapat menjawab.";
      notify(message, "error");
      responseText = `Maaf, Admin. ${message} Silakan coba kembali.`;
    } finally {
      const remainingDelay = Math.max(0, 650 - (Date.now() - submittedAt));
      if (remainingDelay > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remainingDelay));
      }
      setChat((current) => [...current, { role: "assistant", text: responseText }]);
      setChatBusy(false);
    }
  }

  function selectPage(page: PageId) {
    setMobileNavOpen(false);
    if (activePage === page) return;
    activePageRef.current = page;
    referenceRequestId.current += 1;
    setReferenceLoading(false);
    setActivePage(page);
    if (isReferencePage(page)) {
      setReferenceError("");
      setReferenceRows([]);
      setReferenceColumns([]);
      setReferenceTotal(0);
      setReferenceSearch("");
      setReferencePage(1);
    }
    const slug = pageSlugs[page];
    router.push(slug ? `/dashboard/${slug}` : "/dashboard");
  }

  return (
    <main className="appShell">
      {mobileNavOpen && (
        <button
          className="mobileNavBackdrop"
          type="button"
          aria-label="Tutup navigasi"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        className={`sideRail${mobileNavOpen ? " mobileOpen" : ""}`}
        id="mobile-navigation"
        aria-label="Navigasi utama"
      >
        <div className="sidebarBrand">
          <button className="brandMark" aria-label="Buka halaman Pelanggan" onClick={() => selectPage("customers")}>
            <span aria-hidden="true">✦</span>
          </button>
          <div className="brandName">
            <strong>Tele Bot</strong>
            <span>Dashboard Admin</span>
          </div>
        </div>
        <nav className="sideNav" aria-label="Navigasi halaman admin">
          <p className="sideNavHeading">Menu utama</p>
          {pageTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activePage === tab.id ? "sideNavButton active" : "sideNavButton"}
              aria-current={activePage === tab.id ? "page" : undefined}
              onClick={() => selectPage(tab.id)}
            >
              <span className="sideNavIcon" aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
        <button className="sideLogoutButton" type="button" onClick={logout}>
          <span className="sideNavIcon" aria-hidden="true">↪</span>
          <span>Keluar</span>
        </button>
      </aside>

      <div className="appContent">
        <header className="topbar">
          <div className="topbarTitle">
            <span className="mobileBrand" aria-hidden="true">✦</span>
            <div>
              <h1>{pageInfo[activePage].title}</h1>
              <p>{pageInfo[activePage].description}</p>
            </div>
          </div>
          <div className="topbarActions">
            <span className="liveStatus"><i />Layanan siap</span>
            <button
              className="themeToggle"
              type="button"
              onClick={toggleTheme}
              aria-label={`Aktifkan mode ${theme === "light" ? "gelap" : "terang"}`}
              title={`Aktifkan mode ${theme === "light" ? "gelap" : "terang"}`}
            >
              <span aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
            </button>
            <button
              className="mobileMenuToggle"
              type="button"
              aria-label={mobileNavOpen ? "Tutup navigasi" : "Buka navigasi"}
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <span aria-hidden="true">☰</span>
            </button>
          </div>
        </header>

        <nav className="pageTabs" aria-label="Halaman admin">
          {pageTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activePage === tab.id ? "pageTab active" : "pageTab"}
              aria-current={activePage === tab.id ? "page" : undefined}
              onClick={() => selectPage(tab.id)}
            >
              <span className="pageTabIcon" aria-hidden="true">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </nav>

        <div className={`layout ${activePage === "history" ? "historyLayout" : ""}`}>
          {activePage === "customers" ? (
          <section className="card tableCard">
            <div className="heroRow">
              <div>
                <h2>Apa yang ingin Anda kelola?</h2>
                <p>Kelola data pelanggan, status layanan, dan detailnya.</p>
              </div>
              <div className="heroActions">
                <input
                  ref={workbookInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  hidden
                  onChange={(event) => {
                    setWorkbookUploadFile(event.currentTarget.files?.[0] ?? null);
                  }}
                />
                <button
                  className="light withIcon"
                  type="button"
                  onClick={() => workbookInputRef.current?.click()}
                  disabled={workbookUploading}
                >
                  <Upload className="buttonIcon" size={18} strokeWidth={2.2} aria-hidden="true" />
                  Unggah Workbook
                </button>
                <button className="primary withIcon" type="button" onClick={() => {
                  setEditing({});
                  notify("Formulir pelanggan siap diisi.", "info");
                }}>
                  <Plus className="buttonIcon plusIcon" size={20} strokeWidth={2.5} aria-hidden="true" />
                  Tambah Data
                </button>
              </div>
            </div>

            <div className="statsGrid" aria-label="Ringkasan data pelanggan">
              <article className="statCard statBlue">
                <span className="statIcon">👥</span>
                <div><strong>{filteredCount}</strong><small>Total pelanggan</small></div>
              </article>
              <article className="statCard statCyan">
                <span className="statIcon">◉</span>
                <div><strong>Penyimpanan</strong><small>Layanan penyimpanan aktif</small></div>
              </article>
              <article className="statCard statViolet">
                <span className="statIcon">✦</span>
                <div><strong>Asisten</strong><small>Bantuan pengaturan</small></div>
              </article>
            </div>

            <div className="cardHeader">
              <div>
                <h2>Daftar Pelanggan</h2>
                <p>{filteredCount} data tersedia</p>
              </div>
              <div className="toolbar">
                <Search className="searchIcon" size={22} strokeWidth={2.2} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari di seluruh kolom pelanggan..."
                  aria-label="Cari di seluruh kolom pelanggan"
                />
              </div>
            </div>

          {error && <div className="notice error">{error}</div>}
          <div className="referenceTableWrap">
            <table className="referenceTable">
              <thead>
                <tr>
                  <th>Nomor Telepon</th>
                  <th>Pelanggan</th>
                  <th>Lokasi</th>
                  <th>Layanan</th>
                  <th>Status Pembayaran</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={6} className="empty">Memuat data...</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={6} className="empty">Tidak ada data.</td></tr>
                ) : rows.map((row) => (
                  <tr key={String(row.id)}>
                    <td data-label="Nomor Telepon"><strong>{field(row, "NOTEL") || "-"}</strong><br /><small>Kode wilayah {field(row, "KW_IH") || "-"}</small></td>
                    <td data-label="Pelanggan"><strong>{field(row, "NAMA") || "-"}</strong><br /><small>{field(row, "ALAMAT") || "-"}</small></td>
                    <td data-label="Lokasi">{field(row, "STO") || "-"}<br /><small>{field(row, "TELDA") || "-"}</small></td>
                    <td data-label="Layanan">{field(row, "CITEM") || "-"}<br /><small>{field(row, "ADDON") || "-"}</small></td>
                    <td data-label="Status Pembayaran">{field(row, "CEK_BAYAR") || "-"}<br /><small>{field(row, "TOT_TGK") || "-"}</small></td>
                    <td data-label="Aksi" className="actions">
                      <button className="light detailButton" onClick={() => setDetailCustomer(row)}>
                        Detail
                      </button>
                      <button className="primary editButton" onClick={() => {
                        setEditing(row);
                        notify("Formulir perubahan pelanggan dibuka.", "info");
                      }}>Ubah</button>
                      <button className="danger" onClick={() => {
                        deleteCustomer(row.id);
                        notify("Konfirmasi diperlukan sebelum data dihapus.", "info");
                      }}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </section>
          ) : activePage === "history" ? (
            <section className="card historyCard">
              <div className="heroRow sectionHeroRow">
                <div>
                  <h2>Apa yang ingin Anda kelola?</h2>
                  <p>Tinjau aktivitas dan perintah terbaru dari Telegram.</p>
                </div>
                <div className="heroActions">
                  <button className="light historyRefresh" type="button" onClick={() => loadHistory(true)} disabled={historyLoading}>
                    {historyLoading ? "Memuat..." : "↻ Perbarui"}
                  </button>
                </div>
              </div>
              {historyError && <div className="notice error">{historyError}</div>}
              <div className="historyTableWrap">
                <table className="historyTable">
                  <thead>
                    <tr>
                      <th>Waktu (WIB)</th>
                      <th>Pengguna Telegram</th>
                      <th>Perintah dikirim</th>
                      <th>Aktivitas</th>
                      <th>Hasil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyLoading && activities.length === 0 ? (
                      <tr><td colSpan={5} className="empty">Memuat riwayat...</td></tr>
                    ) : activities.length === 0 ? (
                      <tr><td colSpan={5} className="empty">Belum ada riwayat aktivitas.</td></tr>
                    ) : activities.map((activity) => (
                      <tr key={activity.id}>
                        <td data-label="Waktu (WIB)">{new Intl.DateTimeFormat("id-ID", {
                          dateStyle: "medium",
                          timeStyle: "medium",
                          timeZone: "Asia/Jakarta",
                        }).format(new Date(activity.created_at))}</td>
                        <td data-label="Pengguna Telegram">
                          <strong>Telegram ID {activity.telegram_user_id ?? "-"}</strong>
                          <small>{activity.telegram_name || "-"}{activity.telegram_username ? ` (@${activity.telegram_username})` : ""}</small>
                        </td>
                        <td data-label="Perintah dikirim" className="historyCommand">
                          {activity.command_preview || <span className="mutedCommand">— bukan pesan teks —</span>}
                        </td>
                        <td data-label="Aktivitas">
                          {activity.action === "message" ? "Pesan Telegram" :
                            activity.action === "start" ? "Mulai bot" :
                              activity.action === "reset" ? "Reset percakapan" :
                                activity.action === "import_excel" ? "Impor Excel" : activity.action}
                          {activity.target_id !== null && <small>Target ID {activity.target_id}</small>}
                        </td>
                        <td data-label="Hasil">
                          <span className={`activityOutcome ${activity.outcome}`}>
                            {activity.outcome === "success" ? "Berhasil" :
                              activity.outcome === "failed" ? "Gagal" :
                                activity.outcome === "denied" ? "Ditolak" : "Diproses"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="historyPrivacyNote">
                Cuplikan perintah dibatasi 500 karakter; nomor telepon, email, dan token disamarkan.
              </p>
            </section>
          ) : activePage === "admin_tools" ? (
            <section className="card adminToolsCard">
              <div className="heroRow sectionHeroRow">
                <div>
                  <h2>Apa yang ingin Anda kelola?</h2>
                  <p>Cari pelanggan, periksa tarif HSSP, atau unduh laporan admin.</p>
                </div>
              </div>
              <div className="adminReportActions">
                <button
                  className="light withIcon"
                  type="button"
                  onClick={() => downloadAdminReport("tunggakan")}
                  disabled={Boolean(adminDownloadLoading)}
                >
                  <span className="buttonIcon downloadIcon" aria-hidden="true">↓</span>
                  {adminDownloadLoading === "tunggakan" ? "Menyiapkan..." : "Unduh tunggakan"}
                </button>
                <button
                  className="light withIcon"
                  type="button"
                  onClick={() => downloadAdminReport("hssp")}
                  disabled={Boolean(adminDownloadLoading)}
                >
                  <span className="buttonIcon downloadIcon" aria-hidden="true">↓</span>
                  {adminDownloadLoading === "hssp" ? "Menyiapkan..." : "Unduh selisih HSSP"}
                </button>
              </div>
              <form className="adminSearchForm" onSubmit={runAdminSearch}>
                <label>
                  Jenis pencarian
                  <select
                    value={adminSearchType}
                    onChange={(event) => setAdminSearchType(event.target.value as "cari" | "hssp")}
                  >
                    <option value="cari">CARI — nama, nomor telepon, atau ND</option>
                    <option value="hssp">HSSP — nomor ND/telepon dan banding tarif</option>
                  </select>
                </label>
                <label>
                  Nama atau nomor pelanggan
                  <input
                    value={adminSearch}
                    onChange={(event) => setAdminSearch(event.target.value)}
                    placeholder={adminSearchType === "hssp" ? "Masukkan nomor ND atau telepon" : "Masukkan nama, telepon, atau ND"}
                    maxLength={255}
                  />
                </label>
                <button className="primary" type="submit" disabled={adminSearchLoading || !adminSearch.trim()}>
                  {adminSearchLoading ? "Mencari..." : "Cari"}
                </button>
              </form>
              <p className="historyPrivacyNote">
                Data limiter ditautkan memakai NCLI. Pemakaian radius ditampilkan dalam TB sesuai contoh workbook.
              </p>
              {adminSearchError && <div className="notice error">{adminSearchError}</div>}
              <div className="tableWrap">
                <table>
                  <thead>
                    <tr>
                      <th>Pelanggan</th>
                      <th>Layanan</th>
                      <th>Tarif</th>
                      <th>Pembayaran</th>
                      <th>Limiter</th>
                      {adminSearchType === "hssp" && <th>Perbandingan HSSP</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {adminSearchLoading && adminSearchRows.length === 0 ? (
                      <tr><td colSpan={adminSearchType === "hssp" ? 6 : 5} className="empty">Mencari data...</td></tr>
                    ) : adminSearchRows.length === 0 ? (
                      <tr><td colSpan={adminSearchType === "hssp" ? 6 : 5} className="empty">Masukkan pencarian untuk melihat hasil.</td></tr>
                    ) : adminSearchRows.map((result) => {
                      const comparison = result.tariff_comparison && typeof result.tariff_comparison === "object"
                        ? result.tariff_comparison as Record<string, unknown>
                        : null;
                      return (
                        <tr key={String(result.id)}>
                          <td data-label="Pelanggan">
                            <strong>{displayValue(result.NAMA)}</strong>
                            <small>{displayValue(result.NOTEL)} · ND {displayValue(result.ND_REFERENCE)}</small>
                            <small>{displayValue(result.STO)} · {displayValue(result.TELDA)}</small>
                            <small>{displayValue(result.ALAMAT)}</small>
                            <small>AM: {displayValue(result.NAMA_AM)}</small>
                          </td>
                          <td data-label="Layanan">
                            {displayValue(result.CITEM)} · {displayValue(result.IS_INDIHOME)}
                            <small>{displayValue(result.ASSET_STATUS)} · PS {displayValue(result.PERIODE_PS)}</small>
                            <small>Unit: {displayValue(result["UNIT (copy)"])}</small>
                          </td>
                          <td data-label="Tarif">
                            {formatMoney(result.ARPU)} ({formatMoney(result.TREMS_REV)} + {formatMoney(result.TREMS_REV_REF)})
                            <small>Dengan PPN: {formatMoney(result.ARPU_PPN)}</small>
                          </td>
                          <td data-label="Pembayaran">
                            {displayValue(result.CEK_BAYAR)}
                            <small>{displayValue(result.BLN_TGK)} bulan · tunggakan {formatMoney(result.TOT_TGK)}</small>
                          </td>
                          <td data-label="Limiter">
                            {displayValue(result.usage_group)}
                            <small>{displayValue(result.bcp_jumlah_device)} perangkat · {displayValue(result.conn_device_group)}</small>
                            <small>{displayValue(result.radius_usage_tb)} TB · {displayValue(result.ekosistem_group)}</small>
                          </td>
                          {adminSearchType === "hssp" && (
                            <td data-label="Perbandingan HSSP">
                              {comparison ? (
                                <>
                                  {displayValue(comparison.referencePackage)} · selisih Rp {displayValue(comparison.difference)}
                                  <small>Dengan PPN: Rp {displayValue(comparison.differenceWithTax)}</small>
                                  <small>Rekomendasi: {displayValue(comparison.recommendedPackage)}</small>
                                  {comparison.note && <small>{displayValue(comparison.note)}</small>}
                                </>
                              ) : "Tarif belum dapat dibandingkan"}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="card referenceCard">
              <div className="heroRow sectionHeroRow">
                <div>
                  <h2>Apa yang ingin Anda kelola?</h2>
                  <p>
                    {activePage === "limiter"
                      ? "Pantau pemakaian dan status limiter. Tabel hanya dapat dibaca."
                      : "Telusuri referensi paket dan tarif layanan. Tabel hanya dapat dibaca."}
                  </p>
                </div>
                <div className="heroActions">
                  <button
                    className="light historyRefresh"
                    type="button"
                    onClick={() => loadReference(activePage, referenceSearch, referencePage, true)}
                    disabled={referenceLoading}
                  >
                    {referenceLoading ? "Memuat..." : "↻ Perbarui"}
                  </button>
                </div>
              </div>
              <div className="referenceToolbar">
                <p>
                  {referenceTotal} baris · {referenceColumns.length} kolom
                  {referenceSearch ? " · hasil pencarian" : ""}
                </p>
                <div className="toolbar">
                  <Search className="searchIcon" size={22} strokeWidth={2.2} aria-hidden="true" />
                  <input
                    value={referenceSearch}
                    onChange={(event) => {
                      setReferenceSearch(event.target.value);
                      setReferencePage(1);
                    }}
                    placeholder={`Cari di tabel ${pageInfo[activePage].title.toLowerCase()}...`}
                    aria-label={`Cari ${pageInfo[activePage].title}`}
                  />
                </div>
              </div>
              {referenceError && <div className="notice error">{referenceError}</div>}
              <div className="referenceTableWrap">
                <table className="referenceTable">
                  <thead>
                    <tr>
                      {referenceColumns.map((column) => (
                        <th key={column}>{column.replaceAll("_", " ")}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {referenceLoading && referenceRows.length === 0 ? (
                      <tr><td colSpan={Math.max(referenceColumns.length, 1)} className="empty">Memuat data...</td></tr>
                    ) : referenceRows.length === 0 ? (
                      <tr><td colSpan={Math.max(referenceColumns.length, 1)} className="empty">Tidak ada data.</td></tr>
                    ) : referenceRows.map((row, index) => (
                      <tr key={String(row.id ?? index)}>
                        {referenceColumns.map((column) => (
                          <td key={column} title={displayValue(row[column])}>
                            {displayValue(row[column])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="referenceFooter">
                <span>
                  Halaman {referencePage} dari {Math.max(Math.ceil(referenceTotal / referencePageSize), 1)}
                </span>
                <div>
                  <button
                    className="light"
                    type="button"
                    disabled={referenceLoading || referencePage <= 1}
                    onClick={() => setReferencePage((page) => Math.max(page - 1, 1))}
                  >
                    Sebelumnya
                  </button>
                  <button
                    className="light"
                    type="button"
                    disabled={referenceLoading || referencePage >= Math.max(Math.ceil(referenceTotal / referencePageSize), 1)}
                    onClick={() => setReferencePage((page) => page + 1)}
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </section>
          )}
          <aside className="card chatCard">
            <div className="chatHeader">
              <div className="geminiMark">✦</div>
              <div><h2>Asisten Admin</h2><p>CARI, HSSP, dan laporan admin</p></div>
            </div>
            <div className="chatOutput" ref={chatOutputRef} role="log" aria-live="polite" aria-busy={chatBusy}>
              {chat.map((message, index) => (
                <div className={`chatMessage ${message.role}`} key={`${message.role}-${index}`}>
                  <div className="chatBubble">{message.text}</div>
                </div>
              ))}
              {chat.length === 1 && (
                <div className="chatSuggestions" aria-label="Saran pertanyaan untuk Admin">
                  <p>Saran untuk Admin</p>
                  <div className="chatSuggestionList">
                    {chatSuggestions.map((suggestion) => (
                      <button
                        key={suggestion.prompt}
                        className="chatSuggestion"
                        type="button"
                        onClick={() => {
                          setChatInput(suggestion.prompt);
                          chatInputRef.current?.focus();
                        }}
                      >
                        {suggestion.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {chatBusy && (
                <div className="typingRow" aria-label="Asisten sedang mengetik">
                  <div className="typingBubble">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )}
            </div>
            <form className="chatForm" onSubmit={sendChat}>
              <input
                ref={chatInputRef}
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                placeholder="CARI Budi, HSSP nomor ND/telepon, atau unduh tunggakan..."
                disabled={chatBusy}
              />
              <button className="sendButton" type="submit" aria-label={chatBusy ? "Sedang mengirim pesan" : "Kirim pesan"} disabled={chatBusy}>
                {chatBusy ? <span className="sendSpinner" /> : "➤"}
              </button>
            </form>
          </aside>
        </div>
        <footer className="appFooter">
          <span>Created by <strong>Ajidev</strong> and <strong>Yandev</strong></span>
          <div className="footerMeta">
            <span>© 2026</span>
            <span className="prototypeBadge">Prototype</span>
          </div>
        </footer>
      </div>

      {editing && (
        <div className="modalBack" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setEditing(null);
            notify("Perubahan dibatalkan.", "info");
          }
        }}>
          <form className="modal" onSubmit={saveCustomer}>
            <div className="modalHeader">
              <h2>{editing.id ? "Ubah Pelanggan" : "Tambah Pelanggan"}</h2>
              <button type="button" className="close" onClick={() => {
                setEditing(null);
                notify("Perubahan dibatalkan.", "info");
              }}>×</button>
            </div>
            <div className="formGrid">
              <label>Nama Pelanggan<input name="nama" placeholder="Contoh: Budi Santoso" defaultValue={field(editing, "NAMA")} minLength={2} maxLength={255} pattern="[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .,'&amp;()/-]{1,254}" title="Gunakan nama 2–255 karakter, tanpa simbol yang tidak sesuai." required /></label>
              <label>Nomor Telepon<input name="notel" type="tel" inputMode="tel" placeholder="Contoh: 081234567890 atau +62 812-3456-7890" defaultValue={field(editing, "NOTEL")} maxLength={24} title="Gunakan nomor Indonesia: 08 diikuti 8–11 digit, atau +62 diikuti 9–13 digit. Spasi, tanda hubung, dan tanda kurung boleh digunakan." required /></label>
              <label>Kode Wilayah<input name="kw_ih" type="number" inputMode="numeric" min="0" max="2147483647" step="1" placeholder="Contoh: 1" defaultValue={field(editing, "KW_IH")} /></label>
              <label>Status Layanan<select className="customerStatusSelect" name="asset_status" defaultValue={field(editing, "ASSET_STATUS") as string || "Active"}><option value="Active">Aktif</option><option value="Suspended">Ditangguhkan</option><option value="Inactive">Tidak Aktif</option></select></label>
              <label>Alamat<textarea name="alamat" maxLength={2000} placeholder="Masukkan alamat pelanggan (maks. 2.000 karakter)" defaultValue={field(editing, "ALAMAT")} /></label>
              <label>Pengelola Pelanggan<input name="nama_am" placeholder="Contoh: Ahmad Rizki" defaultValue={field(editing, "NAMA_AM")} maxLength={255} minLength={2} pattern="[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .,'&amp;()/-]{1,254}" title="Gunakan nama 2–255 karakter, tanpa simbol yang tidak sesuai." /></label>
              <label>Lokasi Layanan<input name="sto" placeholder="Contoh: A atau STO Jakarta" defaultValue={field(editing, "STO")} maxLength={255} pattern="[A-Za-z0-9][A-Za-z0-9 .,'()/&amp;_-]{0,254}" title="Gunakan huruf, angka, spasi, titik, garis miring, atau tanda hubung." /></label>
              <label>Wilayah<input name="telda" placeholder="Contoh: REMBANG" defaultValue={field(editing, "TELDA")} maxLength={255} pattern="[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 .,'()/&amp;-]{0,254}" title="Gunakan nama wilayah yang valid." /></label>
              <label>Paket Layanan<input name="citem" placeholder="Contoh: HSIE50M" defaultValue={field(editing, "CITEM")} maxLength={255} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,254}" title="Gunakan kode paket berupa huruf, angka, garis bawah, atau tanda hubung." /></label>
              <label>Layanan Tambahan (ADDON)<textarea name="addon" maxLength={16000} placeholder="Masukkan informasi layanan tambahan" defaultValue={field(editing, "ADDON")} /></label>
              <label>Status Pembayaran<select name="cek_bayar" defaultValue={String(field(editing, "CEK_BAYAR") || "")} required><option value="" disabled>Pilih status pembayaran</option><option value="BAYAR_OK">BAYAR_OK</option><option value="BAYAR NOK">BAYAR NOK</option></select></label>
              <label>Total Tagihan<input name="tot_tgk" type="number" inputMode="decimal" min="0" max="9999999999999999.99" step="0.01" placeholder="Contoh: 350000" defaultValue={field(editing, "TOT_TGK")} /></label>
              <label>ARPU<input name="arpu" type="number" inputMode="decimal" min="0" max="9999999999999999.99" step="0.01" placeholder="Contoh: 150000" defaultValue={field(editing, "ARPU")} /></label>
            </div>
            <div className="modalFooter">
              <button type="button" className="light" onClick={() => {
                setEditing(null);
                notify("Perubahan dibatalkan.", "info");
              }}>Batal</button>
              <button type="submit" className="primary">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {workbookUploadFile && (
        <div className="confirmBack" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !workbookUploading) {
            setWorkbookUploadFile(null);
            if (workbookInputRef.current) workbookInputRef.current.value = "";
          }
        }}>
          <div className="confirmModal" role="alertdialog" aria-modal="true" aria-labelledby="workbook-import-title">
            <div className="confirmIcon">↑</div>
            <h2 id="workbook-import-title">Impor workbook terbaru?</h2>
            <p><strong>{workbookUploadFile.name}</strong></p>
            <p>
              Sheet database, limiter, dan tarif akan digabung. Pelanggan dicocokkan
              berdasarkan NCLI; baris yang tidak ada dan nilai kosong tidak menghapus
              data lama. Maksimal 50 MB dan 50.000 baris per sheet.
            </p>
            <div className="confirmActions">
              <button
                type="button"
                className="light"
                disabled={workbookUploading}
                onClick={() => {
                  setWorkbookUploadFile(null);
                  if (workbookInputRef.current) workbookInputRef.current.value = "";
                }}
              >
                Batal
              </button>
              <button
                type="button"
                className="primary"
                disabled={workbookUploading}
                onClick={() => void uploadWorkbook()}
              >
                {workbookUploading ? "Mengimpor..." : "Impor data"}
              </button>
            </div>
          </div>
        </div>
      )}

      {detailCustomer && (
        <div
          className="modalBack"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetailCustomer(null);
          }}
        >
          <section
            className="customerDetailModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-detail-title"
          >
            <div className="modalHeader">
              <h2 id="customer-detail-title">Detail Pelanggan #{detailCustomer.id}</h2>
              <button
                type="button"
                className="close"
                aria-label="Tutup detail pelanggan"
                onClick={() => setDetailCustomer(null)}
              >
                ×
              </button>
            </div>
            <p className="customerDetailHint">
              Seluruh kolom workbook ditampilkan di sini. Formulir ubah tetap memakai field yang divalidasi.
            </p>
            <div className="customerDetailTableWrap">
              <table className="customerDetailTable">
                <tbody>
                  {(customerColumns.length ? customerColumns : Object.keys(detailCustomer)).map((column) => (
                    <tr key={column}>
                      <th scope="row">{column}</th>
                      <td>{displayValue(detailCustomer[column])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {deleteTarget !== null && (
        <div className="confirmBack" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDeleteTarget(null);
        }}>
          <div className="confirmModal" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
            <div className="confirmIcon">!</div>
            <h2 id="delete-title">Hapus pelanggan?</h2>
            <p>Data pelanggan dengan nomor <strong>{deleteTarget}</strong> akan dihapus secara permanen.</p>
            <div className="confirmActions">
              <button type="button" className="light" onClick={() => setDeleteTarget(null)}>Batal</button>
              <button type="button" className="danger" onClick={confirmDeleteCustomer}>Ya, Hapus</button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}

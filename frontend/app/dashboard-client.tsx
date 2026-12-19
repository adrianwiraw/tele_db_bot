"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Gauge,
  History,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Tags,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import {
  clearFriendlyValidationMessage,
  setFriendlyValidationMessage,
  userVisibleError,
  userVisibleErrorFromPayload,
  userVisibleErrorMessage,
} from "../lib/user-messages";

type Customer = Record<string, string | number | null>;
type PendingChatAction =
  | { kind: "create"; fields: Record<string, string>; summary: string }
  | { kind: "update"; id: number; fields: Record<string, string>; summary: string }
  | { kind: "delete"; id: number; summary: string }
  | {
      kind: "activityCleanup";
      fromDate: string;
      toDate: string;
      expectedCount: number;
      backupHash: string | null;
      backupDownloaded: boolean;
      summary: string;
    }
  | {
      kind: "telegramAccess";
      telegramUserId: string;
      status: "allowed" | "blocked" | "revoked";
      summary: string;
    };
type ChatMessage = {
  role: "assistant" | "user";
  text: string;
  pendingAction?: PendingChatAction;
  excludeFromGemini?: boolean;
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
type AdminHealthStatus = "checking" | "active" | "degraded";
type DashboardCacheEntry = {
  savedAt: number;
  query: string;
  payload: unknown;
};
type AdminSearchResult = Record<string, unknown>;
export type PageId = "customers" | "limiter" | "tarif" | "admin_tools" | "history";
type ReferencePage = Exclude<PageId, "customers" | "admin_tools" | "history">;
const activityDateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Jakarta",
});
const activityActionLabels: Record<string, string> = {
  message: "Pesan Telegram",
  start: "Mulai bot",
  reset: "Reset percakapan",
  import_excel: "Impor workbook",
  web_create: "Tambah pelanggan dari dashboard",
  web_update: "Ubah data pelanggan dari dashboard",
  web_delete: "Hapus pelanggan dari dashboard",
  web_delete_activity_range: "Hapus riwayat aktivitas berdasarkan tanggal",
  web_telegram_access_update: "Ubah akses bot Telegram",
  cari_data: "Cari data pelanggan",
  tambah_data: "Tambah data pelanggan",
  update_data: "Ubah data pelanggan",
  hapus_data: "Hapus data pelanggan",
  export_ke_excel: "Ekspor data ke Excel",
};
const activityOutcomeLabels: Record<Activity["outcome"], string> = {
  started: "Sedang diproses",
  success: "Berhasil",
  failed: "Gagal",
  denied: "Ditolak",
};

const dashboardCacheTtlMs = 60_000;
const dashboardCacheMaxChars = 2_500_000;
const defaultCustomerPageSize = 50;
const chatCustomerFieldLabels: Record<string, string> = {
  nama: "Nama",
  notel: "Nomor telepon",
  nd_reference: "ND",
  kw_ih: "Kode wilayah",
  asset_status: "Status layanan",
  periode_ps: "Periode PS",
  sto: "STO",
  telda: "Wilayah",
  citem: "Paket",
  is_indihome: "Jenis layanan",
  arpu: "ARPU",
  addon: "ADDON",
  addon_price: "Harga ADDON",
  alamat: "Alamat",
  bln_tgk: "Bulan tunggakan",
  cek_bayar: "Status pembayaran",
  cek_hssp_copy: "Status HSSP",
  loy_program: "Program loyalitas",
  nama_am: "Pengelola",
  tot_tgk: "Total tunggakan",
  trems_rev: "Pendapatan",
  trems_rev_ref: "Referensi pendapatan",
  unit_copy: "Unit",
};
const chatCustomerFieldKeys = new Set(Object.keys(chatCustomerFieldLabels));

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

const pageInfo: Record<PageId, { title: string; description: string; heroTitle: string }> = {
  customers: {
    title: "Data Pelanggan",
    description: "Kelola dan telusuri semua kolom data pelanggan",
    heroTitle: "Kelola Pelanggan",
  },
  limiter: {
    title: "Data Limiter",
    description: "Lihat data pemakaian dan status limiter",
    heroTitle: "Pantau Pemakaian, Jaga Layanan Tetap Prima",
  },
  tarif: {
    title: "Daftar Tarif",
    description: "Lihat referensi paket dan tarif layanan",
    heroTitle: "Temukan Tarif yang Tepat untuk Setiap Layanan",
  },
  admin_tools: {
    title: "Fitur Admin",
    description: "Pencarian pelanggan, perbandingan tarif, dan laporan",
    heroTitle: "Cari, Bandingkan, dan Ambil Tindakan",
  },
  history: {
    title: "Riwayat Aktivitas",
    description: "Aktivitas dan perintah terbaru dari Telegram",
    heroTitle: "Telusuri Jejak Aktivitas Terbaru",
  },
};

const pageTabs: Array<{ id: PageId; label: string; mobileLabel?: string; icon: LucideIcon }> = [
  { id: "customers", label: "Pelanggan", icon: Users },
  { id: "limiter", label: "Limiter", icon: Gauge },
  { id: "tarif", label: "Tarif", icon: Tags },
  { id: "admin_tools", label: "Fitur Admin", icon: SlidersHorizontal },
  { id: "history", label: "Riwayat", mobileLabel: "Riwayat Aktivitas", icon: History },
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
  { label: "Data limiter", prompt: "Tampilkan data limiter" },
  { label: "Daftar tarif", prompt: "Tampilkan daftar tarif" },
  { label: "Riwayat aktivitas", prompt: "Tampilkan riwayat aktivitas" },
  { label: "Akses bot Telegram", prompt: "Tampilkan daftar akses bot Telegram" },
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
const formatActivityDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Waktu tidak tersedia"
    : activityDateFormatter.format(date);
};

function formatChatCustomerResults(results: AdminSearchResult[], hsspRequest: boolean) {
  if (results.length === 0) return "Saya belum menemukan pelanggan yang cocok. Coba nama, nomor telepon, atau ND lain.";
  const summaries = results.slice(0, 5).map((result, index) => {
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
  const resultCount = results.length > summaries.length
    ? `\n\nMenampilkan ${summaries.length} dari ${results.length} hasil.`
    : "";
  return `${summaries.length === 1
    ? "Berikut data yang saya temukan:"
    : `Saya menemukan ${results.length} data yang cocok:`}\n\n${summaries.join("\n\n")}${resultCount}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readChatString(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 255) {
    throw userVisibleError(
      `Permintaan belum mencantumkan ${label} dengan jelas. Silakan coba lagi.`,
      "Permintaan belum cukup jelas. Silakan coba lagi.",
    );
  }
  return value.trim();
}

function isValidChatDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1000
    && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function readChatCustomerFields(value: unknown) {
  if (!isRecord(value)) return {};
  const fields: Record<string, string> = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    if (!chatCustomerFieldKeys.has(key)) continue;
    if (typeof fieldValue !== "string" && typeof fieldValue !== "number") continue;
    const text = String(fieldValue).trim();
    if (text) fields[key] = text;
  }
  return fields;
}

function formatChatCustomerFields(fields: Record<string, string>) {
  return Object.entries(fields)
    .map(([key, value]) => `- ${chatCustomerFieldLabels[key] || key}: ${value}`)
    .join("\n");
}

function TableSkeletonRows({ labels, rowCount = 5 }: { labels: string[]; rowCount?: number }) {
  return Array.from({ length: rowCount }, (_, rowIndex) => (
    <tr className="skeletonRow" key={`skeleton-${rowIndex}`} aria-hidden="true">
      {labels.map((label, columnIndex) => (
        <td key={`${columnIndex}-${label}`} data-label={label}>
          <span
            className="skeletonBar"
            style={{ width: `${55 + ((rowIndex + columnIndex) % 4) * 10}%` }}
          />
          <span
            className="skeletonBar skeletonBarShort"
            style={{ width: `${35 + ((rowIndex * 2 + columnIndex) % 4) * 8}%` }}
          />
        </td>
      ))}
    </tr>
  ));
}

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
  const [customerTotal, setCustomerTotal] = useState(0);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerPageSize, setCustomerPageSize] = useState(defaultCustomerPageSize);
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
  const [historySearch, setHistorySearch] = useState("");
  const [historySearchApplied, setHistorySearchApplied] = useState("");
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
  const [adminHealthStatus, setAdminHealthStatus] = useState<AdminHealthStatus>("checking");
  const [chatServiceError, setChatServiceError] = useState(false);
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | number | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Selamat datang, Admin! Silakan sampaikan kebutuhan dengan bahasa sehari-hari. Saya dapat mencari data, menjelaskan hasil, menyiapkan laporan, dan mengelola pelanggan. Setiap tambah, ubah, atau hapus akan meminta konfirmasi Anda sebelum dijalankan.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const adminUsername = initialAdminUsername;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [chatOpen, setChatOpen] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const chatOutputRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const chatLauncherRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const workbookInputRef = useRef<HTMLInputElement>(null);
  const customerRequestId = useRef(0);
  const referenceRequestId = useRef(0);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("admin-theme");
    const initialTheme = savedTheme === "dark" ? "dark" : "light";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  useEffect(() => {
    let active = true;

    async function checkAdminHealth() {
      try {
        const response = await fetch("/api/data?action=health", { cache: "no-store" });
        const payload: unknown = await response.json();
        const healthy = response.ok
          && isRecord(payload)
          && payload.ok === true
          && payload.database === "connected";
        if (active) setAdminHealthStatus(healthy ? "active" : "degraded");
      } catch {
        if (active) setAdminHealthStatus("degraded");
      }
    }

    void checkAdminHealth();
    const interval = window.setInterval(() => {
      void checkAdminHealth();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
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
    options?: RequestInit & {
      search?: string;
      table?: ReferencePage;
      page?: number;
      limit?: number;
      id?: number;
      telegramUserId?: string;
      type?: "cari" | "hssp";
    },
  ) {
    const {
      search: searchValue,
      table,
      page,
      limit,
      id,
      telegramUserId,
      type,
      ...requestOptions
    } = options || {};
    const url = new URL("/api/data", window.location.origin);
    url.searchParams.set("action", action);
    if (searchValue) url.searchParams.set("search", searchValue);
    if (table) url.searchParams.set("table", table);
    if (page !== undefined) url.searchParams.set("page", String(page));
    if (limit !== undefined) url.searchParams.set("limit", String(limit));
    if (id !== undefined) url.searchParams.set("id", String(id));
    if (telegramUserId !== undefined) {
      url.searchParams.set("telegram_user_id", telegramUserId);
    }
    if (type !== undefined) url.searchParams.set("type", type);
    const response = await fetch(url, {
      ...requestOptions,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    });
    const payload = await response.json();
    if (!response.ok) {
      throw userVisibleErrorFromPayload(
        payload,
        "Permintaan belum dapat diproses. Silakan coba lagi.",
      );
    }
    return payload;
  }

  const dashboardCacheKey = (section: DashboardCacheSection) =>
    `telebot-dashboard-cache:v2:${encodeURIComponent(adminUsername)}:${section}`;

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

  async function loadData(value = search, requestedPage = customerPage) {
    const query = value.trim();
    const page = Math.max(Math.trunc(requestedPage), 1);
    const requestId = ++customerRequestId.current;
    setError("");
    setLoading(true);
    try {
      const cacheQuery = JSON.stringify({ search: query, page, limit: customerPageSize });
      const result = await cachedApi<{
        data?: Customer[];
        columns?: string[];
        total?: number;
        page?: number;
        pageSize?: number;
      }>(
        "customers",
        cacheQuery,
        () => api("data", { search: query, page, limit: customerPageSize }),
      );
      if (requestId !== customerRequestId.current) return;
      setRows(result.data || []);
      setCustomerColumns(result.columns || []);
      setCustomerTotal(Number(result.total || 0));
      setCustomerPage(Number(result.page || page));
      setCustomerPageSize(Number(result.pageSize || defaultCustomerPageSize));
    } catch (caught) {
      if (requestId !== customerRequestId.current) return;
      const message = userVisibleErrorMessage(
        caught,
        "Data pelanggan belum dapat dimuat. Silakan coba lagi.",
      );
      setError(message);
      notify(message, "error");
    } finally {
      if (requestId === customerRequestId.current) setLoading(false);
    }
  }

  async function loadHistory(forceRefresh = false, searchValue = historySearchApplied) {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await cachedApi(
        "history",
        JSON.stringify({ limit: 100, search: searchValue }),
        () => api("logs", { limit: 100, search: searchValue }),
        forceRefresh,
      );
      setActivities(result.data || []);
    } catch (caught) {
      const message = userVisibleErrorMessage(
        caught,
        "Riwayat aktivitas belum dapat dimuat. Silakan coba lagi.",
      );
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
      const message = userVisibleErrorMessage(
        caught,
        "Data referensi belum dapat dimuat. Silakan coba lagi.",
      );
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
      if (!response.ok) {
        throw userVisibleErrorFromPayload(
          payload,
          "Pencarian belum berhasil. Silakan coba lagi.",
        );
      }
      setAdminSearchRows(payload.data || []);
    } catch (caught) {
      const message = userVisibleErrorMessage(
        caught,
        "Pencarian belum berhasil. Silakan coba lagi.",
      );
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
        throw userVisibleErrorFromPayload(
          payload,
          "Laporan belum berhasil diunduh. Silakan coba lagi.",
        );
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download =
        report === "tunggakan" ? "data-tunggakan.xlsx" : "data-hssp-selisih.xlsx";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      notify("Laporan berhasil diunduh.", "success");
      return true;
    } catch (caught) {
      const message = userVisibleErrorMessage(
        caught,
        "Laporan belum berhasil diunduh. Silakan coba lagi.",
      );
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
    if (!chatOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setChatOpen(false);
        window.setTimeout(() => chatLauncherRef.current?.focus(), 0);
      }
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [chatOpen]);

  useEffect(() => {
    if (!chatOpen) return;
    const mobileViewport = window.matchMedia("(max-width: 760px)");
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    const syncScrollLock = () => {
      const overflow = mobileViewport.matches ? "hidden" : previousOverflow;
      document.body.style.overflow = overflow;
      document.documentElement.style.overflow = mobileViewport.matches
        ? "hidden"
        : previousRootOverflow;
    };

    syncScrollLock();
    mobileViewport.addEventListener("change", syncScrollLock);
    return () => {
      mobileViewport.removeEventListener("change", syncScrollLock);
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
    };
  }, [chatOpen]);

  useEffect(() => {
    if (activePage !== "customers") return;
    const timer = window.setTimeout(
      () => loadData(search, customerPage),
      search.trim() ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      customerRequestId.current += 1;
    };
  }, [search, customerPage, activePage]);

  const filteredCount = customerTotal;
  const customerPageCount = Math.max(
    Math.ceil(customerTotal / customerPageSize),
    1,
  );
  const firstCustomerRow = customerTotal === 0
    ? 0
    : (customerPage - 1) * customerPageSize + 1;
  const lastCustomerRow = Math.min(customerPage * customerPageSize, customerTotal);
  const visibleReferenceColumns = activePage === "tarif"
    ? referenceColumns.filter((column) => column.trim().toLowerCase() !== "kondisi")
    : referenceColumns;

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
      notify(
        userVisibleErrorMessage(
          caught,
          "Data pelanggan belum berhasil disimpan. Silakan coba lagi.",
        ),
        "error",
      );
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
      notify(
        userVisibleErrorMessage(
          caught,
          "Data pelanggan belum berhasil dihapus. Silakan coba lagi.",
        ),
        "error",
      );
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
        throw userVisibleErrorFromPayload(
          payload,
          "Workbook belum dapat diimpor. Periksa file lalu coba lagi.",
        );
      }

      invalidateDashboardCache("customers", "limiter", "tarif", "history");
      const summary = payload.data?.unchanged
        ? "Workbook ini sudah pernah diimpor, tidak ada perubahan."
        : `Impor selesai: ${payload.data?.customers ?? 0} pelanggan, ${payload.data?.limiter ?? 0} limiter, dan ${payload.data?.tarif ?? 0} tarif diproses.`;
      setWorkbookUploadFile(null);
      if (workbookInputRef.current) workbookInputRef.current.value = "";
      notify(payload.warning || summary, payload.warning ? "info" : "success");
      await loadData();
    } catch (caught) {
      notify(
        userVisibleErrorMessage(
          caught,
          "Workbook belum dapat diimpor. Periksa format file lalu coba lagi.",
        ),
        "error",
      );
    } finally {
      setWorkbookUploading(false);
    }
  }

  async function logout() {
    setMobileNavOpen(false);
    try {
      const response = await fetch("/api/admin?action=logout", { method: "POST" });
      if (!response.ok) {
        notify("Belum berhasil keluar dari panel admin. Silakan coba lagi.", "error");
        return;
      }
      invalidateDashboardCache("customers", "limiter", "tarif", "history");
      notify("Anda telah keluar dari panel admin.", "info");
      router.replace("/login");
    } catch {
      notify("Koneksi terputus. Anda belum berhasil keluar dari panel admin.", "error");
    }
  }

  async function resolveChatMutationTarget(query: string) {
    const idMatch = query.match(/^(?:#|id\s*[:#]?\s*)(\d+)$/i);
    if (idMatch) {
      try {
        const result = await api("customer", { id: Number(idMatch[1]) });
        return [result.data as AdminSearchResult];
      } catch (caught) {
        if (caught instanceof Error && caught.message === "Pelanggan tidak ditemukan.") return [];
        throw caught;
      }
    }
    const result = await api("admin-search", { type: "cari", search: query });
    return Array.isArray(result.data) ? result.data as AdminSearchResult[] : [];
  }

  async function executeChatTool(action: unknown): Promise<{
    text: string;
    pendingAction?: PendingChatAction;
  }> {
    if (!isRecord(action) || typeof action.name !== "string" || !isRecord(action.args)) {
      throw new Error("Respons Gemini tidak memuat tindakan yang valid.");
    }
    const args = action.args;
    if (action.name === "search_customers" || action.name === "search_hssp") {
      const query = readChatString(args.query, "kata kunci pelanggan");
      const hssp = action.name === "search_hssp";
      const result = await api("admin-search", {
        type: hssp ? "hssp" : "cari",
        search: query,
      });
      const rows = Array.isArray(result.data) ? result.data as AdminSearchResult[] : [];
      return { text: formatChatCustomerResults(rows, hssp) };
    }

    if (action.name === "search_reference_data") {
      if (args.table !== "limiter" && args.table !== "tarif") {
        throw userVisibleError(
          "Data referensi yang diminta belum tersedia.",
          "Data referensi belum tersedia.",
        );
      }
      const table = args.table as ReferencePage;
      const query = typeof args.query === "string" ? args.query.trim() : "";
      const result = await api("reference", { table, search: query, page: 1 });
      const rows = Array.isArray(result.data)
        ? result.data as Array<Record<string, unknown>>
        : [];
      const columns = Array.isArray(result.columns) ? result.columns as string[] : [];
      if (rows.length === 0) {
        return { text: `Saya belum menemukan data ${table}${query ? ` untuk "${query}"` : ""}.` };
      }
      const summaries = rows.slice(0, 5).map((row, index) => {
        const values = columns.slice(0, 6).map(
          (column) => `${column.replaceAll("_", " ")}: ${displayValue(row[column])}`,
        );
        const remainingColumns = columns.length > 6
          ? ` · dan ${columns.length - 6} kolom lainnya`
          : "";
        return `${index + 1}. ${values.join(" · ")}${remainingColumns}`;
      });
      const total = Number(result.total || rows.length);
      return {
        text: `Data ${table}${query ? ` untuk "${query}"` : ""}: ${total} baris ditemukan. Menampilkan ${Math.min(rows.length, 5)} hasil teratas:\n\n${summaries.join("\n\n")}`,
      };
    }

    if (action.name === "read_telegram_access") {
      const rawTelegramUserId = args.telegram_user_id;
      const telegramUserId = typeof rawTelegramUserId === "string"
        ? rawTelegramUserId.trim()
        : typeof rawTelegramUserId === "number" && Number.isSafeInteger(rawTelegramUserId)
          ? String(rawTelegramUserId)
          : "";
      if (
        rawTelegramUserId !== undefined &&
        (!/^[1-9]\d{0,15}$/.test(telegramUserId) ||
          !Number.isSafeInteger(Number(telegramUserId)))
      ) {
        throw userVisibleError(
          "ID Telegram harus berupa angka yang valid.",
          "Mohon kirim ID Telegram berupa angka.",
        );
      }
      const result = await api(
        "telegram-access",
        telegramUserId ? { telegramUserId } : undefined,
      );
      const rows: Record<string, unknown>[] = Array.isArray(result.data)
        ? result.data.filter(
            (row: unknown): row is Record<string, unknown> => isRecord(row),
          )
        : [];
      const statusLabels: Record<string, string> = {
        allowed: "Diizinkan",
        blocked: "Diblokir",
        revoked: "Dicabut",
      };
      if (telegramUserId && rows.length === 0) {
        return {
          text: `ID Telegram ${telegramUserId} belum tercatat pada daftar akses, sehingga secara default tidak diizinkan.`,
        };
      }
      if (rows.length === 0) {
        return {
          text: "Belum ada ID Telegram pada daftar akses. Bot menolak akses untuk ID yang tidak terdaftar.",
        };
      }
      const summaries = rows.map((row, index) => {
        const id = typeof row.telegram_user_id === "string"
          ? row.telegram_user_id
          : String(row.telegram_user_id ?? "");
        const status = typeof row.status === "string"
          ? statusLabels[row.status] || "Tidak dikenal"
          : "Tidak dikenal";
        const source = row.source === "env" ? " · dari ALLOWED_USER_IDS" : "";
        return `${index + 1}. ${id} · ${status}${source}`;
      });
      const total = Number(result.total || rows.length);
      const more = total > rows.length
        ? `\n\nMenampilkan ${rows.length} dari ${total} ID. Sebutkan ID tertentu untuk memeriksa statusnya.`
        : "";
      return {
        text: `Daftar akses bot Telegram:\n\n${summaries.join("\n")}${more}\n\nPerubahan izin berlaku pada pesan berikutnya tanpa restart.`,
      };
    }

    if (action.name === "prepare_telegram_access_change") {
      const rawTelegramUserId = args.telegram_user_id;
      const telegramUserId = typeof rawTelegramUserId === "string"
        ? rawTelegramUserId.trim()
        : typeof rawTelegramUserId === "number" && Number.isSafeInteger(rawTelegramUserId)
          ? String(rawTelegramUserId)
          : "";
      const status = args.status;
      if (
        !/^[1-9]\d{0,15}$/.test(telegramUserId) ||
        !Number.isSafeInteger(Number(telegramUserId))
      ) {
        throw userVisibleError(
          "ID Telegram harus berupa angka yang valid.",
          "Mohon kirim ID Telegram yang ingin diubah aksesnya.",
        );
      }
      if (status !== "allowed" && status !== "blocked" && status !== "revoked") {
        throw userVisibleError(
          "Status akses Telegram belum tersedia.",
          "Pilih akses diizinkan, diblokir, atau dicabut.",
        );
      }
      const statusLabels = {
        allowed: "diizinkan menggunakan bot",
        blocked: "diblokir dari bot",
        revoked: "dicabut aksesnya dari daftar yang diizinkan",
      } as const;
      return {
        text: `Usulan: ID Telegram ${telegramUserId} akan ${statusLabels[status]}. Belum ada perubahan. Konfirmasi hanya jika ID dan tindakan sudah benar; perubahan berlaku pada pesan bot berikutnya tanpa restart.`,
        pendingAction: {
          kind: "telegramAccess",
          telegramUserId,
          status,
          summary: `ID Telegram: ${telegramUserId}\nTindakan: ${statusLabels[status]}\nBot akan menerapkan status ini pada pesan berikutnya tanpa restart.`,
        },
      };
    }

    if (action.name === "read_recent_history") {
      const requestedLimit = Number(args.limit);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 20)
        : 5;
      const result = await api("logs", { limit });
      const rows = Array.isArray(result.data) ? result.data as Activity[] : [];
      if (rows.length === 0) return { text: "Belum ada riwayat aktivitas yang tercatat." };
      const summaries = rows.map((activity, index) => {
        const time = formatActivityDate(activity.created_at);
        const preview = activity.command_preview ? `\n   ${activity.command_preview}` : "";
        return `${index + 1}. ${time} · ${activityActionLabels[activity.action] || "Aktivitas lainnya"} · ${activityOutcomeLabels[activity.outcome]}${preview}`;
      });
      return { text: `Berikut ${rows.length} aktivitas terbaru:\n\n${summaries.join("\n\n")}` };
    }

    if (action.name === "prepare_activity_cleanup") {
      const fromDate = typeof args.from_date === "string" ? args.from_date.trim() : "";
      const toDate = typeof args.to_date === "string" ? args.to_date.trim() : "";
      if (!isValidChatDate(fromDate) || !isValidChatDate(toDate) || fromDate > toDate) {
        return {
          text: "Saya perlu rentang tanggal yang valid dalam format tahun-bulan-tanggal (WIB). Untuk satu hari, gunakan tanggal yang sama sebagai tanggal awal dan akhir.",
        };
      }

      const preview = await api("activity-cleanup-preview", {
        method: "POST",
        body: JSON.stringify({ fromDate, toDate }),
      });
      const expectedCount = Number(preview.data?.count);
      if (!Number.isSafeInteger(expectedCount) || expectedCount < 0) {
        throw new Error("Jumlah riwayat untuk pratinjau tidak valid.");
      }
      if (expectedCount === 0) {
        return {
          text: `Tidak ada riwayat aktivitas pada ${fromDate}${fromDate === toDate ? "" : ` sampai ${toDate}`} WIB. Tidak ada data yang dihapus.`,
        };
      }
      const maxRows = Number(preview.data?.maxRows);
      if (!Number.isSafeInteger(maxRows) || maxRows < 1) {
        throw new Error("Batas backup riwayat tidak valid.");
      }
      if (expectedCount > maxRows) {
        return {
          text: `Ada ${expectedCount} aktivitas pada rentang tanggal tersebut, sedangkan satu backup dibatasi ${maxRows} baris. Persempit rentang tanggal sebelum mencoba lagi. Tidak ada data yang dihapus.`,
        };
      }

      const dateSummary = fromDate === toDate
        ? `${fromDate} WIB`
        : `${fromDate} sampai ${toDate} WIB`;
      return {
        text: `Saya menemukan ${expectedCount} aktivitas pada ${dateSummary}. Belum ada data yang dihapus. Unduh backup Excel terlebih dahulu, lalu konfirmasi penghapusan jika jumlah dan tanggalnya sudah benar. Catatan penghapusan akan tetap tersimpan di Riwayat untuk keperluan audit.`,
        pendingAction: {
          kind: "activityCleanup",
          fromDate,
          toDate,
          expectedCount,
          backupHash: null,
          backupDownloaded: false,
          summary: `Hapus ${expectedCount} aktivitas dari ${dateSummary}. Backup Excel wajib diunduh sebelum konfirmasi. Catatan penghapusan tetap disimpan untuk audit.`,
        },
      };
    }

    if (action.name === "read_user_activity") {
      const rawTelegramUserId = args.telegram_user_id;
      const telegramUserId = typeof rawTelegramUserId === "number"
        && Number.isSafeInteger(rawTelegramUserId)
        ? String(rawTelegramUserId)
        : typeof rawTelegramUserId === "string"
          ? rawTelegramUserId.trim()
          : "";
      if (!/^[1-9]\d{0,15}$/.test(telegramUserId) || !Number.isSafeInteger(Number(telegramUserId))) {
        throw userVisibleError(
          "ID Telegram harus berupa angka yang valid.",
          "Mohon kirim ID Telegram berupa angka.",
        );
      }

      const requestedLimit = Number(args.limit);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 20)
        : 10;
      const result = await api("logs", { limit, telegramUserId });
      const rows = Array.isArray(result.data) ? result.data as Activity[] : [];
      if (rows.length === 0) {
        return {
          text: `Belum ada aktivitas yang tercatat untuk ID Telegram ${telegramUserId}. Saya hanya dapat melihat riwayat yang tercatat, bukan status online pengguna.`,
        };
      }

      const userName = rows[0].telegram_name?.trim();
      const username = rows[0].telegram_username?.trim();
      const identity = [
        userName || null,
        username ? `@${username}` : null,
      ].filter(Boolean).join(" · ");
      const summaries = rows.map((activity, index) => {
        const time = formatActivityDate(activity.created_at);
        const preview = activity.command_preview
          ? `\n   ${activity.command_preview}`
          : "";
        return `${index + 1}. ${time} · ${activityActionLabels[activity.action] || "Aktivitas lainnya"} · ${activityOutcomeLabels[activity.outcome]}${preview}`;
      });
      const identitySummary = identity ? ` (${identity})` : "";
      return {
        text: `Berikut ${rows.length} aktivitas terbaru yang tercatat untuk ID Telegram ${telegramUserId}${identitySummary}. Ini bukan status online atau aktivitas langsung pengguna:\n\n${summaries.join("\n\n")}`,
      };
    }

    if (action.name === "download_admin_report") {
      if (args.report !== "tunggakan" && args.report !== "hssp") {
        throw userVisibleError(
          "Jenis laporan yang diminta belum tersedia.",
          "Laporan belum tersedia.",
        );
      }
      const downloaded = await downloadAdminReport(args.report);
      return {
        text: downloaded
          ? `Laporan ${args.report === "hssp" ? "selisih HSSP" : "tunggakan"} berhasil diunduh.`
          : `Laporan ${args.report === "hssp" ? "selisih HSSP" : "tunggakan"} belum berhasil diunduh.`,
      };
    }

    if (action.name === "get_admin_features") {
      return {
        text: "Dashboard ini memiliki halaman Pelanggan untuk mencari dan mengelola data; Limiter untuk melihat pemakaian dan status; Tarif untuk referensi paket; Fitur Admin untuk pencarian, perbandingan HSSP, dan laporan; serta Riwayat untuk aktivitas terbaru. Data Limiter terhubung ke pelanggan lewat NCLI dan mencakup kelompok pemakaian/koneksi, jumlah perangkat, penggunaan RADIUS dalam TB, dan kelompok ekosistem. Chatbot dapat membantu menjelaskan aplikasi, mencari data, melihat daftar izin bot Telegram, serta menyiapkan usulan untuk mengizinkan, memblokir, atau mencabut akses ID Telegram. Perubahan izin bot berlaku tanpa restart setelah Admin menekan Konfirmasi. Tambah, ubah, atau hapus pelanggan juga hanya dijalankan setelah Admin mengonfirmasi.",
      };
    }

    if (action.name === "create_customer") {
      const fields = readChatCustomerFields(args);
      if (!fields.nama || !fields.notel) {
        return { text: "Untuk menambahkan pelanggan, saya perlu nama dan nomor telepon. Silakan kirim kedua data tersebut." };
      }
      return {
        text: "Saya siapkan data pelanggan berikut. Periksa dulu sebelum menyimpan:",
        pendingAction: {
          kind: "create",
          fields,
          summary: formatChatCustomerFields(fields),
        },
      };
    }

    if (action.name === "update_customer" || action.name === "delete_customer") {
      const query = readChatString(args.query, "nama, ID, nomor telepon, atau ND pelanggan");
      const matches = await resolveChatMutationTarget(query);
      if (matches.length === 0) {
        return { text: `Saya tidak menemukan pelanggan "${query}". Coba nama, nomor telepon, ND, atau ID baris yang lebih tepat.` };
      }
      if (matches.length > 1) {
        const choices = matches.slice(0, 5).map(
          (customer) => `- ${displayValue(customer.NAMA)} · Telepon ${displayValue(customer.NOTEL)} · ND ${displayValue(customer.ND_REFERENCE)}`,
        );
        return {
          text: `Saya menemukan beberapa pelanggan yang cocok. Agar tidak mengubah data yang keliru, mohon kirim nomor telepon, ND, atau ID yang lebih spesifik:\n\n${choices.join("\n")}`,
        };
      }
      const customer = matches[0];
      const id = Number(customer.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error("ID pelanggan tidak valid; perubahan belum disiapkan.");
      }
      const customerLabel =
        `${displayValue(customer.NAMA)} · Telepon ${displayValue(customer.NOTEL)} · ND ${displayValue(customer.ND_REFERENCE)}`;

      if (action.name === "delete_customer") {
        return {
          text: `Saya menemukan pelanggan: ${customerLabel}. Penghapusan belum dilakukan.`,
          pendingAction: {
            kind: "delete",
            id,
            summary: `Hapus pelanggan berikut?\n${customerLabel}`,
          },
        };
      }

      const fields = readChatCustomerFields(args.fields);
      if (Object.keys(fields).length === 0) {
        return { text: "Saya belum menerima field yang perlu diubah. Sebutkan perubahan yang diinginkan, misalnya status layanan atau nomor telepon." };
      }
      return {
        text: `Saya menemukan pelanggan: ${customerLabel}. Berikut perubahan yang disiapkan:`,
        pendingAction: {
          kind: "update",
          id,
          fields,
          summary: formatChatCustomerFields(fields),
        },
      };
    }

    throw new Error("Gemini memilih fitur yang tidak tersedia untuk chatbot admin.");
  }

  async function confirmChatAction(messageIndex: number) {
    const pendingAction = chat[messageIndex]?.pendingAction;
    if (!pendingAction || chatBusy) return;
    if (
      pendingAction.kind === "activityCleanup" &&
      (!pendingAction.backupDownloaded || !pendingAction.backupHash)
    ) {
      notify("Unduh backup Excel terlebih dahulu sebelum menghapus riwayat.", "info");
      return;
    }
    setChatBusy(true);
    try {
      const result = pendingAction.kind === "delete"
        ? await api("delete", {
            method: "POST",
            body: JSON.stringify({ id: pendingAction.id }),
          })
        : pendingAction.kind === "activityCleanup"
          ? await api("activity-cleanup-delete", {
              method: "POST",
              body: JSON.stringify({
                fromDate: pendingAction.fromDate,
                toDate: pendingAction.toDate,
                expectedCount: pendingAction.expectedCount,
                backupHash: pendingAction.backupHash,
                confirm: true,
              }),
            })
          : pendingAction.kind === "telegramAccess"
            ? await api("telegram-access", {
                method: "POST",
                body: JSON.stringify({
                  telegramUserId: pendingAction.telegramUserId,
                  status: pendingAction.status,
                  confirm: true,
                }),
              })
          : await api("save", {
              method: "POST",
              body: JSON.stringify({
                ...(pendingAction.kind === "update" ? { id: pendingAction.id } : {}),
                ...pendingAction.fields,
              }),
            });
      invalidateDashboardCache("customers", "history");
      setChat((current) => current.map((message, index) =>
        index === messageIndex
          ? {
              ...message,
              text: `${message.text}\n\n${result.message}${result.id ? ` ID: ${result.id}.` : ""}`,
              pendingAction: undefined,
            }
          : message,
      ));
      notify(result.message, "success");
      if (activePageRef.current === "customers") await loadData();
      if (activePageRef.current === "history") await loadHistory(true);
    } catch (caught) {
      const message = userVisibleErrorMessage(
        caught,
        pendingAction.kind === "activityCleanup"
          ? "Penghapusan riwayat belum dapat dipastikan. Periksa halaman Riwayat sebelum mencoba kembali."
          : pendingAction.kind === "telegramAccess"
            ? "Perubahan akses bot belum dapat dipastikan. Periksa kembali status ID sebelum mencoba lagi."
            : "Perubahan pelanggan belum dapat dipastikan. Periksa data pelanggan sebelum mencoba kembali.",
      );
      setChat((current) => current.map((chatMessage, index) =>
        index === messageIndex
          ? {
              ...chatMessage,
              text: `${chatMessage.text}\n\n${message}`,
              pendingAction: undefined,
            }
          : chatMessage,
      ));
      notify(message, "error");
    } finally {
      setChatBusy(false);
    }
  }

  async function downloadActivityCleanupBackup(messageIndex: number) {
    const pendingAction = chat[messageIndex]?.pendingAction;
    if (!pendingAction || pendingAction.kind !== "activityCleanup" || chatBusy) return;
    setChatBusy(true);
    try {
      const response = await fetch("/api/data?action=activity-cleanup-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
        body: JSON.stringify({
          fromDate: pendingAction.fromDate,
          toDate: pendingAction.toDate,
          expectedCount: pendingAction.expectedCount,
        }),
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json();
        throw userVisibleErrorFromPayload(
          payload,
          "Backup riwayat belum dapat diunduh. Data belum dihapus.",
        );
      }

      const backup = await response.blob();
      if (backup.size === 0) {
        throw new Error("File backup kosong; riwayat belum dihapus.");
      }
      const backupHash = response.headers.get("x-activity-backup-hash");
      if (!backupHash || !/^[a-f0-9]{64}$/.test(backupHash)) {
        throw new Error("File backup belum dapat diverifikasi; riwayat belum dihapus.");
      }
      const objectUrl = window.URL.createObjectURL(backup);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `backup-riwayat-${pendingAction.fromDate}-${pendingAction.toDate}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);

      setChat((current) => current.map((message, index) =>
        index === messageIndex && message.pendingAction?.kind === "activityCleanup"
          ? {
              ...message,
              pendingAction: {
                ...message.pendingAction,
                backupHash,
                backupDownloaded: true,
              },
            }
          : message,
      ));
      notify("Backup Excel berhasil diunduh. Periksa file sebelum mengonfirmasi penghapusan.", "success");
    } catch (caught) {
      const message = userVisibleErrorMessage(
        caught,
        "Backup riwayat belum dapat diunduh. Data belum dihapus.",
      );
      notify(message, "error");
    } finally {
      setChatBusy(false);
    }
  }

  function cancelChatAction(messageIndex: number) {
    setChat((current) => current.map((message, index) =>
      index === messageIndex && message.pendingAction
        ? {
            ...message,
            text: `${message.text}\n\nOperasi dibatalkan; data belum diubah.`,
            pendingAction: undefined,
          }
        : message,
    ));
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    const query = chatInput.trim();
    if (!query || chatBusy || chat.some((message) => message.pendingAction)) return;
    setChatBusy(true);
    setChat((current) => [...current, { role: "user", text: query }]);
    setChatInput("");
    let responseText = "";
    let pendingAction: PendingChatAction | undefined;
    let payloadActionUsed = false;
    let toolFailed = false;
    try {
      const response = await fetch("/api/admin-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          message: query,
          history: chat
            .filter((message) => !message.excludeFromGemini)
            .slice(-8)
            .map(({ role, text }) => ({ role, text })),
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw userVisibleErrorFromPayload(
          payload,
          "Asisten Admin belum dapat menjawab. Silakan coba lagi.",
        );
      }

      const modelText = typeof payload.text === "string" ? payload.text.trim() : "";
      const proposedActions: unknown[] = Array.isArray(payload.actions)
        ? payload.actions
        : payload.action
          ? [payload.action]
          : [];
      if (proposedActions.length > 0) {
        payloadActionUsed = true;
        const actionTexts: string[] = [];
        for (const action of proposedActions.slice(0, 3)) {
          try {
            const actionResult = await executeChatTool(action);
            actionTexts.push(actionResult.text);
            if (actionResult.pendingAction) pendingAction = actionResult.pendingAction;
          } catch (caught) {
            toolFailed = true;
            actionTexts.push(`Saya belum dapat menyelesaikan bagian itu: ${
              userVisibleErrorMessage(
                caught,
                "terjadi kendala saat mengambil data. Silakan coba lagi.",
              )
            }`);
          }
        }
        responseText = [modelText, ...actionTexts].filter(Boolean).join("\n\n");
      } else {
        responseText = modelText || "Maaf, saya belum dapat memahami permintaan itu. Bisa dijelaskan sedikit lagi?";
      }
      setChatServiceError(toolFailed);
    } catch (caught) {
      setChatServiceError(true);
      const message = userVisibleErrorMessage(
        caught,
        "Asisten Admin sedang mengalami kendala. Silakan coba lagi beberapa saat.",
      );
      notify(message, "error");
      responseText = `Maaf, Admin. ${message} Silakan coba kembali.`;
    } finally {
      setChat((current) => [
        ...current,
        {
          role: "assistant",
          text: responseText,
          pendingAction,
          excludeFromGemini: Boolean(payloadActionUsed),
        },
      ]);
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

  const hasDashboardError = Boolean(
    error || historyError || referenceError || adminSearchError || chatServiceError,
  );
  const isAdminDegraded = adminHealthStatus === "degraded" || hasDashboardError;
  const adminStatusLabel = isAdminDegraded
    ? "Panel admin sedang gangguan"
    : adminHealthStatus === "checking"
      ? "Memeriksa status panel"
      : "Panel admin aktif";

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
            <span className="geminiSymbol" aria-hidden="true">✦</span>
          </button>
          <div className="brandName">
            <strong>Tele Bot</strong>
            <span>Dashboard Admin</span>
          </div>
          <button
            className="mobileSidebarClose"
            type="button"
            aria-label="Tutup navigasi"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <nav className="sideNav" aria-label="Navigasi halaman admin">
          <p className="sideNavHeading">Menu utama</p>
          {pageTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                className={activePage === tab.id ? "sideNavButton active" : "sideNavButton"}
                aria-current={activePage === tab.id ? "page" : undefined}
                onClick={() => selectPage(tab.id)}
              >
                <span className="sideNavIcon" aria-hidden="true"><Icon size={18} /></span>
                <span>
                  {tab.mobileLabel ? (
                    <>
                      <span className="desktopNavLabel">{tab.label}</span>
                      <span className="mobileNavLabel">{tab.mobileLabel}</span>
                    </>
                  ) : tab.label}
                </span>
              </button>
            );
          })}
        </nav>
        <button className="sideLogoutButton" type="button" onClick={logout}>
          <span className="sideNavIcon" aria-hidden="true"><LogOut size={18} /></span>
          <span>Keluar</span>
        </button>
      </aside>

      <div className="appContent">
        <header className="topbar">
          <div className="topbarTitle">
            <span className="mobileBrand" aria-hidden="true"><span className="geminiSymbol">✦</span></span>
            <div>
              <h1>{pageInfo[activePage].title}</h1>
              <p>{pageInfo[activePage].description}</p>
            </div>
          </div>
          <div className="topbarActions">
            <span
              className={`liveStatus${isAdminDegraded ? " isDegraded" : adminHealthStatus === "checking" ? " isChecking" : ""}`}
              role="status"
              aria-live="polite"
              title={
                isAdminDegraded
                  ? "Ada kendala pada koneksi atau layanan yang sedang digunakan."
                  : adminHealthStatus === "checking"
                    ? "Sedang memeriksa koneksi dashboard dan database."
                    : "Dashboard dan koneksi database tersedia."
              }
            >
              <i aria-hidden="true" />
              {adminStatusLabel}
            </span>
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
          {pageTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                className={activePage === tab.id ? "pageTab active" : "pageTab"}
                aria-current={activePage === tab.id ? "page" : undefined}
                onClick={() => selectPage(tab.id)}
              >
                <span className="pageTabIcon" aria-hidden="true"><Icon size={16} /></span>
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className={`layout${chatOpen ? " chatOpenLayout" : ""}${activePage === "history" ? " historyLayout" : ""}`}>
          {activePage === "customers" ? (
          <section className="card tableCard">
            <div className="heroRow">
              <div>
                <h2>{pageInfo[activePage].heroTitle}</h2>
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
                <div><strong>Database</strong><small>Data pelanggan dan referensi</small></div>
              </article>
              <article className="statCard statViolet">
                <span className="statIcon">✦</span>
                <div><strong>Asisten</strong><small>Bantuan kelola data</small></div>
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
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setCustomerPage(1);
                  }}
                  placeholder="Cari di seluruh kolom pelanggan..."
                  aria-label="Cari di seluruh kolom pelanggan"
                />
              </div>
            </div>

          {error && <div className="notice error">{error}</div>}
          <div className="referenceTableWrap">
            <table className="referenceTable" aria-busy={loading}>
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
                  <TableSkeletonRows
                    labels={["Nomor Telepon", "Pelanggan", "Lokasi", "Layanan", "Status Pembayaran", "Aksi"]}
                  />
                ) : rows.length === 0 ? (
                  !error && (
                    <tr className="referenceEmptyRow">
                      <td className="empty" colSpan={6}>
                        {search.trim()
                          ? "Tidak ada pelanggan yang cocok. Coba kata kunci lain."
                          : "Belum ada data pelanggan. Tambahkan pelanggan atau impor workbook untuk memulai."}
                      </td>
                    </tr>
                  )
                ) : rows.map((row) => (
                  <tr key={String(row.id)}>
                    <td data-label="Nomor Telepon"><strong>{field(row, "NOTEL") || "-"}</strong><br /><small>Kode wilayah {field(row, "KW_IH") || "-"}</small></td>
                    <td data-label="Pelanggan"><strong>{field(row, "NAMA") || "-"}</strong><br /><small>{field(row, "ALAMAT") || "-"}</small></td>
                    <td data-label="Lokasi">{field(row, "STO") || "-"}<br /><small>{field(row, "TELDA") || "-"}</small></td>
                    <td data-label="Layanan">{field(row, "CITEM") || "-"}<br /><small>{field(row, "ADDON") || "-"}</small></td>
                    <td data-label="Status Pembayaran">{field(row, "CEK_BAYAR") || "-"}<br /><small>{field(row, "TOT_TGK") || "-"}</small></td>
                    <td data-label="Aksi" className="actions">
                      <button className="light detailButton withIcon" onClick={() => setDetailCustomer(row)}>
                        <Eye className="buttonIcon" size={16} aria-hidden="true" />
                        Detail
                      </button>
                      <button className="primary editButton withIcon" onClick={() => {
                        setEditing(row);
                        notify("Formulir perubahan pelanggan dibuka.", "info");
                      }}>
                        <Pencil className="buttonIcon" size={16} aria-hidden="true" />
                        Ubah
                      </button>
                      <button className="danger withIcon" onClick={() => {
                        deleteCustomer(row.id);
                        notify("Konfirmasi diperlukan sebelum data dihapus.", "info");
                      }}>
                        <Trash2 className="buttonIcon" size={16} aria-hidden="true" />
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="referenceFooter">
            <span>
              Menampilkan {firstCustomerRow}–{lastCustomerRow} dari {customerTotal} pelanggan
            </span>
            <div>
              <button
                className="light withIcon"
                type="button"
                disabled={loading || customerPage <= 1}
                onClick={() => setCustomerPage((page) => Math.max(page - 1, 1))}
              >
                <ChevronLeft className="buttonIcon" size={16} aria-hidden="true" />
                Sebelumnya
              </button>
              <button
                className="light withIcon"
                type="button"
                disabled={loading || customerPage >= customerPageCount}
                onClick={() => setCustomerPage((page) => Math.min(page + 1, customerPageCount))}
              >
                Berikutnya
                <ChevronRight className="buttonIcon" size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
          </section>
          ) : activePage === "history" ? (
            <section className="card historyCard">
              <div className="heroRow sectionHeroRow">
                <div>
                  <h2>{pageInfo[activePage].heroTitle}</h2>
                  <p>Tinjau dan cari aktivitas yang tercatat dari Telegram.</p>
                </div>
                <div className="heroActions">
                  <button className="light historyRefresh withIcon" type="button" onClick={() => loadHistory(true)} disabled={historyLoading}>
                    <RefreshCw className="buttonIcon" size={16} aria-hidden="true" />
                    {historyLoading ? "Memuat..." : "Perbarui"}
                  </button>
                </div>
              </div>
              <form
                className="historySearchForm"
                onSubmit={(event) => {
                  event.preventDefault();
                  const query = historySearch.trim();
                  setHistorySearchApplied(query);
                  void loadHistory(true, query);
                }}
              >
                <div className="toolbar historySearchField">
                  <Search className="searchIcon" aria-hidden="true" />
                  <input
                    value={historySearch}
                    onChange={(event) => setHistorySearch(event.target.value)}
                    placeholder="Cari ID, nama, username, atau aktivitas..."
                    aria-label="Cari riwayat aktivitas"
                    maxLength={255}
                  />
                </div>
                <button className="primary withIcon" type="submit" disabled={historyLoading}>
                  <Search className="buttonIcon" size={16} aria-hidden="true" />
                  Cari
                </button>
                {historySearchApplied && (
                  <button
                    className="light"
                    type="button"
                    disabled={historyLoading}
                    onClick={() => {
                      setHistorySearch("");
                      setHistorySearchApplied("");
                      void loadHistory(true, "");
                    }}
                  >
                    Hapus pencarian
                  </button>
                )}
              </form>
              {historyError && <div className="notice error historyError">{historyError}</div>}
              <div className="historyTableWrap">
                <table className="historyTable" aria-busy={historyLoading}>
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
                      <TableSkeletonRows
                        labels={["Waktu (WIB)", "Pengguna Telegram", "Perintah dikirim", "Aktivitas", "Hasil"]}
                      />
                    ) : activities.length === 0 ? (
                      !historyError && (
                        <tr className="historyEmptyRow">
                          <td className="empty" colSpan={5}>
                            {historySearchApplied
                              ? "Tidak ada aktivitas yang cocok dengan pencarian."
                              : "Belum ada aktivitas yang tercatat."}
                          </td>
                        </tr>
                      )
                    ) : activities.map((activity) => (
                      <tr key={activity.id}>
                        <td data-label="Waktu (WIB)">{formatActivityDate(activity.created_at)}</td>
                        <td data-label="Pengguna Telegram">
                          <strong>ID Telegram {activity.telegram_user_id ?? "-"}</strong>
                          <small>{activity.telegram_name || "-"}{activity.telegram_username ? ` (@${activity.telegram_username})` : ""}</small>
                        </td>
                        <td data-label="Perintah dikirim" className="historyCommand">
                          {activity.command_preview || <span className="mutedCommand">— bukan pesan teks —</span>}
                        </td>
                        <td data-label="Aktivitas">
                          {activityActionLabels[activity.action] || "Aktivitas lainnya"}
                          {activity.target_id !== null && <small>ID pelanggan {activity.target_id}</small>}
                        </td>
                        <td data-label="Hasil">
                          <span className={`activityOutcome ${activity.outcome}`}>
                            {activityOutcomeLabels[activity.outcome]}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="historyPrivacyNote">
                Pencarian mencocokkan ID Telegram, nama, username, jenis aktivitas, dan cuplikan. Maksimal 100 hasil terbaru ditampilkan. Cuplikan perintah dibatasi 500 karakter; nomor telepon, email, dan token disamarkan.
              </p>
            </section>
          ) : activePage === "admin_tools" ? (
            <section className="card adminToolsCard">
              <div className="heroRow sectionHeroRow">
                <div>
                  <h2>{pageInfo[activePage].heroTitle}</h2>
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
                  <Download className="buttonIcon" size={18} aria-hidden="true" />
                  {adminDownloadLoading === "tunggakan" ? "Menyiapkan..." : "Unduh tunggakan"}
                </button>
                <button
                  className="light withIcon"
                  type="button"
                  onClick={() => downloadAdminReport("hssp")}
                  disabled={Boolean(adminDownloadLoading)}
                >
                  <Download className="buttonIcon" size={18} aria-hidden="true" />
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
                <button className="primary withIcon" type="submit" disabled={adminSearchLoading || !adminSearch.trim()}>
                  <Search className="buttonIcon" size={16} aria-hidden="true" />
                  {adminSearchLoading ? "Mencari..." : "Cari"}
                </button>
              </form>
              <p className="historyPrivacyNote">
                Data limiter ditautkan memakai NCLI. Pemakaian radius ditampilkan dalam TB sesuai contoh workbook.
              </p>
              {adminSearchError && <div className="notice error">{adminSearchError}</div>}
              <div className="tableWrap">
                <table aria-busy={adminSearchLoading}>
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
                      <TableSkeletonRows
                        labels={adminSearchType === "hssp"
                          ? ["Pelanggan", "Layanan", "Tarif", "Pembayaran", "Limiter", "Perbandingan HSSP"]
                          : ["Pelanggan", "Layanan", "Tarif", "Pembayaran", "Limiter"]}
                      />
                    ) : adminSearchRows.length === 0 ? (
                      !adminSearchError && (
                        <tr>
                          <td className="empty" colSpan={adminSearchType === "hssp" ? 6 : 5}>
                            {adminSearch.trim()
                              ? "Belum ada hasil yang cocok. Periksa kembali kata kunci, lalu coba lagi."
                              : "Masukkan nama, nomor telepon, atau ND untuk melihat hasil pencarian."}
                          </td>
                        </tr>
                      )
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
                  <h2>{pageInfo[activePage].heroTitle}</h2>
                  <p>
                    {activePage === "limiter"
                      ? "Pantau pemakaian dan status limiter. Tabel hanya dapat dibaca."
                      : "Telusuri referensi paket dan tarif layanan. Tabel hanya dapat dibaca."}
                  </p>
                </div>
                <div className="heroActions">
                  <button
                    className="light historyRefresh withIcon"
                    type="button"
                    onClick={() => loadReference(activePage, referenceSearch, referencePage, true)}
                    disabled={referenceLoading}
                  >
                    <RefreshCw className="buttonIcon" size={16} aria-hidden="true" />
                    {referenceLoading ? "Memuat..." : "Perbarui"}
                  </button>
                </div>
              </div>
              <div className="referenceToolbar">
                <p>
                  {referenceTotal} baris · {visibleReferenceColumns.length} kolom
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
                <table className="referenceTable" aria-busy={referenceLoading}>
                  <thead>
                    <tr>
                      {visibleReferenceColumns.length > 0
                        ? visibleReferenceColumns.map((column) => (
                          <th key={column}>{column.replaceAll("_", " ")}</th>
                        ))
                        : referenceLoading && Array.from({ length: 4 }, (_, index) => (
                          <th key={`skeleton-heading-${index}`} aria-hidden="true">
                            <span className="skeletonBar" />
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {referenceLoading && referenceRows.length === 0 ? (
                      <TableSkeletonRows
                        labels={visibleReferenceColumns.length > 0
                          ? visibleReferenceColumns.map((column) => column.replaceAll("_", " "))
                          : ["", "", "", ""]}
                      />
                    ) : referenceRows.length === 0 ? (
                      !referenceError && (
                        <tr className="referenceEmptyRow">
                          <td className="empty" colSpan={Math.max(visibleReferenceColumns.length, 1)}>
                            {referenceSearch.trim()
                              ? "Data tidak ditemukan. Coba kata kunci lain."
                              : "Data referensi belum tersedia."}
                          </td>
                        </tr>
                      )
                    ) : referenceRows.map((row, index) => (
                      <tr key={String(row.id ?? index)}>
                        {visibleReferenceColumns.map((column) => (
                          <td key={column} data-label={column.replaceAll("_", " ")} title={displayValue(row[column])}>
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
                    className="light withIcon"
                    type="button"
                    disabled={referenceLoading || referencePage <= 1}
                    onClick={() => setReferencePage((page) => Math.max(page - 1, 1))}
                  >
                    <ChevronLeft className="buttonIcon" size={16} aria-hidden="true" />
                    Sebelumnya
                  </button>
                  <button
                    className="light withIcon"
                    type="button"
                    disabled={referenceLoading || referencePage >= Math.max(Math.ceil(referenceTotal / referencePageSize), 1)}
                    onClick={() => setReferencePage((page) => page + 1)}
                  >
                    <ChevronRight className="buttonIcon" size={16} aria-hidden="true" />
                    Berikutnya
                  </button>
                </div>
              </div>
            </section>
          )}
          {chatOpen && <div className="chatBackdrop" aria-hidden="true" />}
          {chatOpen && (
          <aside
            id="admin-chat-panel"
            className="card chatCard"
            role="dialog"
            aria-modal="false"
            aria-labelledby="admin-chat-title"
          >
            <div className="chatHeader">
              <div className="geminiMark"><span className="geminiSymbol">✦</span></div>
              <div><h2 id="admin-chat-title">Asisten Admin</h2><p>Pelanggan, Limiter, Tarif, akses Telegram, Fitur Admin, dan Riwayat</p></div>
              <button
                className="chatCloseButton"
                type="button"
                aria-label="Tutup Asisten Admin"
                onClick={() => setChatOpen(false)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="chatOutput" ref={chatOutputRef} role="log" aria-live="polite" aria-busy={chatBusy}>
              {chat.map((message, index) => (
                <div
                  className={`chatMessage ${message.role}${message.pendingAction ? " hasChatConfirmation" : ""}`}
                  key={`${message.role}-${index}`}
                >
                  <div className="chatBubble">{message.text}</div>
                  {message.pendingAction && (
                    <div className="chatConfirmPanel">
                      <strong>
                        {message.pendingAction.kind === "create"
                          ? "Konfirmasi tambah pelanggan"
                          : message.pendingAction.kind === "update"
                            ? "Konfirmasi perubahan pelanggan"
                            : message.pendingAction.kind === "activityCleanup"
                              ? "Hapus riwayat aktivitas"
                              : message.pendingAction.kind === "telegramAccess"
                                ? "Konfirmasi perubahan akses Telegram"
                                : "Konfirmasi hapus pelanggan"}
                      </strong>
                      <pre>{message.pendingAction.summary}</pre>
                      <div className="chatConfirmActions">
                        {message.pendingAction.kind === "activityCleanup" && (
                          <button
                            className="light withIcon"
                            type="button"
                            disabled={chatBusy}
                            onClick={() => void downloadActivityCleanupBackup(index)}
                          >
                            <Download className="buttonIcon" size={16} aria-hidden="true" />
                            {message.pendingAction.backupDownloaded
                              ? "Unduh ulang backup Excel"
                              : "Unduh backup Excel"}
                          </button>
                        )}
                        <button
                          className="primary withIcon"
                          type="button"
                          disabled={
                            chatBusy ||
                            (message.pendingAction.kind === "activityCleanup" &&
                              (!message.pendingAction.backupDownloaded || !message.pendingAction.backupHash))
                          }
                          onClick={() => confirmChatAction(index)}
                        >
                          <Check className="buttonIcon" size={16} aria-hidden="true" />
                          Konfirmasi
                        </button>
                        <button
                          className="light withIcon"
                          type="button"
                          disabled={chatBusy}
                          onClick={() => cancelChatAction(index)}
                        >
                          <X className="buttonIcon" size={16} aria-hidden="true" />
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {chat.length === 1 && (
                <div className="chatSuggestions" aria-label="Saran pertanyaan untuk Admin">
                  <p>Saran untuk Admin</p>
                  <div className="chatSuggestionList">
                    {chatSuggestions.map((suggestion) => (
                      <button
                        key={suggestion.prompt}
                        className="chatSuggestion withIcon"
                        type="button"
                        onClick={() => {
                          setChatInput(suggestion.prompt);
                          chatInputRef.current?.focus();
                        }}
                      >
                        <MessageSquare className="buttonIcon" size={14} aria-hidden="true" />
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
                placeholder="Tanya, diskusikan, atau minta bantuan admin..."
                aria-label="Pesan untuk Asisten Admin"
                maxLength={4000}
                disabled={chatBusy || chat.some((message) => message.pendingAction)}
              />
              <button className="sendButton" type="submit" aria-label={chatBusy ? "Sedang mengirim pesan" : "Kirim pesan"} disabled={chatBusy || chat.some((message) => message.pendingAction)}>
                {chatBusy ? <span className="sendSpinner" /> : (
                  <span className="sendGlyph" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" focusable="false">
                      <path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z" />
                    </svg>
                  </span>
                )}
              </button>
            </form>
          </aside>
          )}
        </div>
        {!chatOpen && (
          <button
            ref={chatLauncherRef}
            className="chatLauncher"
            type="button"
            aria-label="Buka Asisten Admin"
            aria-expanded={false}
            aria-controls="admin-chat-panel"
            aria-haspopup="dialog"
            title="Buka Asisten Admin"
            onClick={() => setChatOpen(true)}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M20 2H4C2.9 2 2 2.9 2 4v12c0 1.1.9 2 2 2h3v4l5-4h8c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2Z" />
            </svg>
          </button>
        )}
        <footer className={`appFooter${chatOpen ? " chatOpenFooter" : ""}`}>
          <span>Dibuat oleh <strong>Ajidev</strong> dan <strong>Yandev</strong></span>
          <div className="footerMeta">
            <span>© 2026</span>
            <span className="prototypeBadge">Versi uji coba</span>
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
          <form
            className="modal"
            onSubmit={saveCustomer}
            onInvalidCapture={setFriendlyValidationMessage}
            onInputCapture={clearFriendlyValidationMessage}
          >
            <div className="modalHeader">
              <h2>{editing.id ? "Ubah Pelanggan" : "Tambah Pelanggan"}</h2>
              <button type="button" className="close" onClick={() => {
                setEditing(null);
                notify("Perubahan dibatalkan.", "info");
              }}><span className="closeGlyph" aria-hidden="true">×</span></button>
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
              <button type="button" className="light withIcon" onClick={() => {
                setEditing(null);
                notify("Perubahan dibatalkan.", "info");
              }}>
                <X className="buttonIcon" size={16} aria-hidden="true" />
                Batal
              </button>
              <button type="submit" className="primary withIcon">
                <Save className="buttonIcon" size={16} aria-hidden="true" />
                Simpan
              </button>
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
            <div className="confirmIcon importConfirmIcon">
              <FileSpreadsheet size={22} strokeWidth={2} aria-hidden="true" />
            </div>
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
                className="light withIcon"
                disabled={workbookUploading}
                onClick={() => {
                  setWorkbookUploadFile(null);
                  if (workbookInputRef.current) workbookInputRef.current.value = "";
                }}
              >
                <X className="buttonIcon" size={16} aria-hidden="true" />
                Batal
              </button>
              <button
                type="button"
                className="primary withIcon"
                disabled={workbookUploading}
                onClick={() => void uploadWorkbook()}
              >
                <Upload className="buttonIcon" size={16} aria-hidden="true" />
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
                <span className="closeGlyph" aria-hidden="true">×</span>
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
              <button type="button" className="light withIcon" onClick={() => setDeleteTarget(null)}>
                <X className="buttonIcon" size={16} aria-hidden="true" />
                Batal
              </button>
              <button type="button" className="danger withIcon" onClick={confirmDeleteCustomer}>
                <Trash2 className="buttonIcon" size={16} aria-hidden="true" />
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}

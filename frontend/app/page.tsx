"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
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
const field = (row: Customer, name: string) => row[name] ?? "";

export default function Dashboard() {
  const [activePage, setActivePage] = useState<"customers" | "history">("customers");
  const [rows, setRows] = useState<Customer[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<string | number | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Selamat datang, Admin! Dari panel ini, Anda dapat:\n\n1. Melihat dan mencari data pelanggan.\n2. Menambah, memperbarui, atau menghapus data pelanggan.\n3. Melihat pengaturan aplikasi yang tersedia.\n4. Mengubah pengaturan yang diizinkan, seperti model asisten, daftar pengguna Telegram, dan koneksi penyimpanan.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [adminUsername, setAdminUsername] = useState("admin");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const chatOutputRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("admin-theme");
    const initialTheme = savedTheme === "dark" ? "dark" : "light";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;

    fetch("/api/admin?action=me", { cache: "no-store" })
      .then((response) => response.json())
      .then((response) => {
        if (!response.ok) throw new Error("Status masuk admin belum dapat diperiksa.");
        return response.json();
      })
      .then((payload) => {
        setAuthenticated(Boolean(payload.ok));
        if (payload.ok && typeof payload.username === "string") setAdminUsername(payload.username);
      })
      .catch(() => {
        setAuthenticated(false);
        notify("Status login belum dapat diperiksa. Silakan coba masuk kembali.", "error");
      });
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    function dismissProfileMenu(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        setProfileMenuOpen(false);
      }
      if (event instanceof MouseEvent && !profileMenuRef.current?.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", dismissProfileMenu);
    document.addEventListener("keydown", dismissProfileMenu);
    return () => {
      document.removeEventListener("mousedown", dismissProfileMenu);
      document.removeEventListener("keydown", dismissProfileMenu);
    };
  }, [profileMenuOpen]);

  function toggleTheme() {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("admin-theme", nextTheme);
    notify(`Mode ${nextTheme === "dark" ? "gelap" : "terang"} diaktifkan.`, "info");
  }

  async function api(action: string, options?: RequestInit & { search?: string }) {
    const url = new URL("/api/data", window.location.origin);
    url.searchParams.set("action", action);
    if (options?.search) url.searchParams.set("search", options.search);
    const response = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Permintaan gagal.");
    return payload;
  }

  async function loadData(value = search) {
    setLoading(true);
    setError("");
    try {
      const result = await api("data", { search: value });
      setRows(result.data || []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Data pelanggan belum dapat dimuat.";
      setError(message);
      notify(message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory() {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await api("logs");
      setActivities(result.data || []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Riwayat aktivitas belum dapat dimuat.";
      setHistoryError(message);
      notify(message, "error");
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    if (!authenticated) return;
    loadData("");
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated || activePage !== "history") return;
    loadHistory();
  }, [authenticated, activePage]);

  useEffect(() => {
    const output = chatOutputRef.current;
    if (output) output.scrollTop = output.scrollHeight;
  }, [chat, chatBusy]);

  useEffect(() => {
    if (!authenticated) return;
    const timer = window.setTimeout(() => loadData(search), 250);
    return () => window.clearTimeout(timer);
  }, [search, authenticated]);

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
    if (editing) body.id = String(editing.id);
    try {
      const result = await api("save", {
        method: "POST",
        body: JSON.stringify(body),
      });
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
      setDeleteTarget(null);
      notify(result.message, "success");
      await loadData();
    } catch (caught) {
      setDeleteTarget(null);
      notify(caught instanceof Error ? caught.message : "Gagal menghapus.", "error");
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    try {
      const response = await fetch("/api/admin?action=login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Masuk belum berhasil.");
      setAuthenticated(true);
      setLoginPassword("");
      notify("Anda berhasil masuk ke panel admin.", "success");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Masuk belum berhasil.";
      notify(message, "error");
    }
  }

  async function logout() {
    const response = await fetch("/api/admin?action=logout", { method: "POST" });
    if (!response.ok) {
      notify("Keluar dari panel belum berhasil.", "error");
      return;
    }
    setAuthenticated(false);
    setProfileMenuOpen(false);
    notify("Anda telah keluar dari panel admin.", "info");
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    const query = chatInput.trim();
    if (!query || chatBusy) return;
    setChatBusy(true);
    setChat((current) => [...current, { role: "user", text: query }]);
    setChatInput("");

    const envCommand = query.match(/^(?:ubah|ganti)\s+([A-Z][A-Z0-9_]*)\s+(?:jadi|menjadi|=)\s+(.+)$/i);
    if (envCommand) {
      const [, key, value] = envCommand;
      try {
        const response = await fetch("/api/admin?action=env", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: key.toUpperCase(), value }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Pengaturan belum berhasil diperbarui.");
        setChat((current) => [...current, { role: "assistant", text: `${payload.message}${payload.restartNote ? `\n${payload.restartNote}` : ""}` }]);
        notify(payload.message || "Pengaturan berhasil diperbarui.", "success");
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Pengaturan belum berhasil diperbarui.";
        setChat((current) => [...current, { role: "assistant", text: message }]);
        notify(message, "error");
      } finally {
        setChatBusy(false);
      }
      return;
    }

    if (/^(list|daftar|lihat|tampilkan)\s*(pengaturan|konfigurasi|lingkungan)?$/i.test(query)) {
      try {
        const response = await fetch("/api/admin?action=env");
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Pengaturan belum dapat dibaca.");
        const answer = payload.data.map((item: { key: string; label?: string; value: string }) =>
          `${item.label || item.key}: ${item.value || "(belum diisi)"}`,
        ).join("\n");
        setChat((current) => [...current, { role: "assistant", text: answer }]);
        notify("Daftar pengaturan berhasil dimuat.", "success");
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Pengaturan belum dapat dibaca.";
        setChat((current) => [...current, { role: "assistant", text: message }]);
        notify(message, "error");
      } finally {
        setChatBusy(false);
      }
      return;
    }

    try {
      const response = await fetch("/api/admin?action=chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: query }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Asisten belum dapat menjawab.");

      let answer = payload.message || "";
      if (payload.data) {
        answer = payload.data.map((item: { key: string; label?: string; value: string }) =>
          `${item.label || item.key}: ${item.value || "(belum diisi)"}`,
        ).join("\n");
      }
      if (payload.restartNote) answer += `\n${payload.restartNote}`;
      setChat((current) => [...current, { role: "assistant", text: answer || "Asisten belum memberikan jawaban." }]);
      notify("Jawaban asisten berhasil diterima.", "success");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Asisten belum dapat menjawab.";
      setChat((current) => [...current, { role: "assistant", text: message }]);
      notify(message, "error");
    } finally {
      setChatBusy(false);
    }
  }

  if (authenticated === null) {
    return <main className="loginShell"><div className="loginCard"><div className="geminiMark loginMark">✦</div><h1>Panel Admin</h1><p>Memeriksa akses admin...</p></div></main>;
  }

  if (!authenticated) {
    return (
      <main className="loginShell">
        <form className="loginCard" onSubmit={login}>
          <div className="geminiMark loginMark">✦</div>
          <span className="eyebrow">Akses terbatas</span>
          <h1>Masuk ke Panel Admin</h1>
          <p>Kelola data pelanggan dan pengaturan aplikasi.</p>
          <label>Nama pengguna<input value={loginUsername} onChange={(event) => setLoginUsername(event.target.value)} autoComplete="username" placeholder="Masukkan nama pengguna admin" required /></label>
          <label>Kata sandi<input type="password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} autoComplete="current-password" placeholder="Masukkan kata sandi admin" required /></label>
          <button className="primary loginButton" type="submit">Masuk Admin</button>
        </form>
      </main>
    );
  }

  return (
    <main className="appShell">
      <aside className="sideRail" aria-label="Navigasi utama">
        <button className="brandMark" aria-label="Beranda" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>DB</button>
        <div className="profileMenuAnchor" ref={profileMenuRef}>
          {profileMenuOpen && (
            <section className="profilePopover" aria-label="Profil admin">
              <div className="profilePopoverHeader">
                <span className="profileAvatarLarge" aria-hidden="true">{adminUsername.charAt(0).toUpperCase()}</span>
                <div className="profileIdentity">
                  <strong title={adminUsername}>{adminUsername}</strong>
                  <span>Administrator</span>
                </div>
              </div>
              <button className="profileLogout" type="button" onClick={logout}>
                <span aria-hidden="true">↪</span> Keluar dari akun
              </button>
            </section>
          )}
          <button
            className="railAvatar"
            type="button"
            aria-label="Buka profil admin"
            aria-expanded={profileMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setProfileMenuOpen((open) => !open)}
          >
            {adminUsername.charAt(0).toUpperCase()}
          </button>
        </div>
      </aside>

      <div className="appContent">
        <header className="topbar">
          <div className="topbarTitle">
            <span className="mobileBrand">DB</span>
            <div>
              <h1>{activePage === "customers" ? "Data Pelanggan" : "Riwayat Pelanggan"}</h1>
              <p>{activePage === "customers" ? "Kelola pelanggan dan pengaturan aplikasi" : "Aktivitas dan perintah terbaru dari Telegram"}</p>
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
            <button className="danger logoutButton" type="button" onClick={logout}>Keluar</button>
          </div>
        </header>

        <nav className="pageTabs" aria-label="Halaman admin">
          <button
            type="button"
            className={activePage === "customers" ? "pageTab active" : "pageTab"}
            aria-current={activePage === "customers" ? "page" : undefined}
            onClick={() => setActivePage("customers")}
          >
            Data Pelanggan
          </button>
          <button
            type="button"
            className={activePage === "history" ? "pageTab active" : "pageTab"}
            aria-current={activePage === "history" ? "page" : undefined}
            onClick={() => setActivePage("history")}
          >
            Riwayat Pelanggan
          </button>
        </nav>

        <div className={`layout ${activePage === "history" ? "historyLayout" : ""}`}>
          {activePage === "customers" ? (
          <section className="card tableCard">
            <div className="heroRow">
              <div>
                <h2>Apa yang ingin Anda kelola?</h2>
              </div>
              <button className="primary" onClick={() => {
                setEditing({});
                notify("Formulir pelanggan siap diisi.", "info");
              }}>
                <span>＋</span> Tambah Data
              </button>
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
                <span className="searchIcon">⌕</span>
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari pelanggan..."
                  aria-label="Cari pelanggan"
                />
              </div>
            </div>

          {error && <div className="notice error">{error}</div>}
          <div className="tableWrap">
            <table>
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
          ) : (
            <section className="card historyCard">
              <div className="historyHeader">
                <div>
                  <h2>Riwayat Aktivitas Telegram</h2>
                  <p>100 aktivitas terbaru, termasuk cuplikan perintah yang sudah disamarkan.</p>
                </div>
                <button className="light historyRefresh" type="button" onClick={loadHistory} disabled={historyLoading}>
                  {historyLoading ? "Memuat..." : "↻ Perbarui"}
                </button>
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
          )}
          <aside className="card chatCard">
            <div className="chatHeader">
              <div className="geminiMark">✦</div>
              <div><h2>Asisten Admin</h2><p>Kelola pengaturan aplikasi</p></div>
            </div>
            <div className="chatOutput" ref={chatOutputRef} role="log" aria-live="polite" aria-busy={chatBusy}>
              {chat.map((message, index) => (
                <div className={`chatMessage ${message.role}`} key={`${message.role}-${index}`}>
                  <div className="chatBubble">{message.text}</div>
                </div>
              ))}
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
                placeholder="Tanyakan kepada Gemini..."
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
              <label>Nomor Telepon<input name="notel" type="tel" inputMode="tel" placeholder="Contoh: 081234567890 atau +6281234567890" defaultValue={field(editing, "NOTEL")} maxLength={16} pattern={/^14\d{9}$/.test(String(field(editing, "NOTEL"))) ? "(?:08[0-9]{8,11}|[+]62[0-9]{9,13}|14[0-9]{9})" : "(?:08[0-9]{8,11}|[+]62[0-9]{9,13})"} title="Gunakan nomor Indonesia: 08 diikuti 8–11 digit, atau +62 diikuti 9–13 digit." required /></label>
              <label>Kode Wilayah<input name="kw_ih" type="number" inputMode="numeric" min="0" max="2147483647" step="1" placeholder="Contoh: 1" defaultValue={field(editing, "KW_IH")} /></label>
              <label>Status Layanan<select className="customerStatusSelect" name="asset_status" defaultValue={field(editing, "ASSET_STATUS") as string || "Active"}><option value="Active">Aktif</option><option value="Suspended">Ditangguhkan</option><option value="Inactive">Tidak Aktif</option></select></label>
              <label>Alamat<textarea name="alamat" maxLength={2000} placeholder="Masukkan alamat pelanggan (maks. 2.000 karakter)" defaultValue={field(editing, "ALAMAT")} /></label>
              <label>Pengelola Pelanggan<input name="nama_am" placeholder="Contoh: Ahmad Rizki" defaultValue={field(editing, "NAMA_AM")} maxLength={255} minLength={2} pattern="[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .,'&amp;()/-]{1,254}" title="Gunakan nama 2–255 karakter, tanpa simbol yang tidak sesuai." /></label>
              <label>Lokasi Layanan<input name="sto" placeholder="Contoh: A atau STO Jakarta" defaultValue={field(editing, "STO")} maxLength={255} pattern="[A-Za-z0-9][A-Za-z0-9 .,'()/&amp;_-]{0,254}" title="Gunakan huruf, angka, spasi, titik, garis miring, atau tanda hubung." /></label>
              <label>Wilayah<input name="telda" placeholder="Contoh: REMBANG" defaultValue={field(editing, "TELDA")} maxLength={255} pattern="[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 .,'()/&amp;-]{0,254}" title="Gunakan nama wilayah yang valid." /></label>
              <label>Paket Layanan<input name="citem" placeholder="Contoh: HSIE50M" defaultValue={field(editing, "CITEM")} maxLength={255} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,254}" title="Gunakan kode paket berupa huruf, angka, garis bawah, atau tanda hubung." /></label>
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

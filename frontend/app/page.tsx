"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Customer = Record<string, string | number | null>;

const field = (row: Customer, name: string) => row[name] ?? "";

export default function Dashboard() {
  const [rows, setRows] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [chat, setChat] = useState("Selamat datang! Cari pelanggan dengan nama, NOTEL, alamat, STO, atau status billing.");
  const [chatInput, setChatInput] = useState("");
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [chatBusy, setChatBusy] = useState(false);

  useEffect(() => {
    fetch("/api/admin?action=me", { cache: "no-store" })
      .then((response) => response.json())
      .then((payload) => setAuthenticated(Boolean(payload.ok)))
      .catch(() => setAuthenticated(false));
  }, []);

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
      setError(caught instanceof Error ? caught.message : "Database tidak tersedia.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authenticated) return;
    loadData("");
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) return;
    const timer = window.setTimeout(() => loadData(search), 250);
    return () => window.clearTimeout(timer);
  }, [search, authenticated]);

  const filteredCount = useMemo(() => rows.length, [rows]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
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
      notify(result.message);
      await loadData();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Gagal menyimpan.");
    }
  }

  async function deleteCustomer(id: string | number | null) {
    if (!window.confirm(`Hapus data ID ${id}?`)) return;
    try {
      const result = await api("delete", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      notify(result.message);
      await loadData();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Gagal menghapus.");
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    setLoginError("");
    try {
      const response = await fetch("/api/admin?action=login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Login gagal.");
      setAuthenticated(true);
      setLoginPassword("");
    } catch (caught) {
      setLoginError(caught instanceof Error ? caught.message : "Login gagal.");
    }
  }

  async function logout() {
    await fetch("/api/admin?action=logout", { method: "POST" });
    setAuthenticated(false);
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    const query = chatInput.trim();
    if (!query || chatBusy) return;
    setChatBusy(true);

    const envCommand = query.match(/^(?:ubah|ganti|set)\s+([A-Z][A-Z0-9_]*)\s+(?:jadi|menjadi|=)\s+(.+)$/i);
    if (envCommand) {
      const [, key, value] = envCommand;
      try {
        const response = await fetch("/api/admin?action=env", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: key.toUpperCase(), value }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Konfigurasi gagal diperbarui.");
        setChat((current) => `${current}\n\nAnda: ${query}\nBot: ${payload.message}${payload.restartNote ? `\n${payload.restartNote}` : ""}`);
      } catch (caught) {
        setChat((current) => `${current}\n\nAnda: ${query}\nBot: ${caught instanceof Error ? caught.message : "Konfigurasi gagal diperbarui."}`);
      } finally {
        setChatInput("");
        setChatBusy(false);
      }
      return;
    }

    if (/^(list|daftar|tampilkan)\s*(env|environment|konfigurasi)?$/i.test(query)) {
      try {
        const response = await fetch("/api/admin?action=env");
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Konfigurasi gagal dibaca.");
        const answer = payload.data.map((item: { key: string; value: string }) =>
          `${item.key}=${item.value || "(kosong)"}`,
        ).join("\n");
        setChat((current) => `${current}\n\nAnda: ${query}\nBot:\n${answer}`);
      } catch (caught) {
        setChat((current) => `${current}\n\nAnda: ${query}\nBot: ${caught instanceof Error ? caught.message : "Konfigurasi gagal dibaca."}`);
      } finally {
        setChatInput("");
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
      if (!response.ok) throw new Error(payload.error || "Gemini tidak dapat menjawab.");

      let answer = payload.message || "";
      if (payload.data) {
        answer = payload.data.map((item: { key: string; value: string }) =>
          `${item.key}=${item.value || "(kosong)"}`,
        ).join("\n");
      }
      if (payload.restartNote) answer += `\n${payload.restartNote}`;
      setChat((current) => `${current}\n\nAnda: ${query}\nBot: ${answer || "Tidak ada respons."}`);
    } catch (caught) {
      setChat((current) => `${current}\n\nAnda: ${query}\nBot: ${caught instanceof Error ? caught.message : "Gemini tidak dapat menjawab."}`);
    } finally {
      setChatInput("");
      setChatBusy(false);
    }
  }

  if (authenticated === null) {
    return <main className="loginShell"><div className="loginCard"><div className="geminiMark loginMark">✦</div><h1>Admin Dashboard</h1><p>Memeriksa sesi admin...</p></div></main>;
  }

  if (!authenticated) {
    return (
      <main className="loginShell">
        <form className="loginCard" onSubmit={login}>
          <div className="geminiMark loginMark">✦</div>
          <span className="eyebrow">Akses terbatas</span>
          <h1>Masuk ke Admin Dashboard</h1>
          <p>Kelola data pelanggan dan konfigurasi environment.</p>
          {loginError && <div className="notice error">{loginError}</div>}
          <label>Username<input value={loginUsername} onChange={(event) => setLoginUsername(event.target.value)} autoComplete="username" required /></label>
          <label>Password<input type="password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} autoComplete="current-password" required /></label>
          <button className="primary loginButton" type="submit">Masuk Admin</button>
        </form>
      </main>
    );
  }

  return (
    <main className="appShell">
      <aside className="sideRail" aria-label="Navigasi utama">
        <button className="brandMark" aria-label="Beranda">DB</button>
        <nav>
          <button className="railButton active" title="Dashboard" aria-label="Dashboard">
            <span>⌂</span>
          </button>
          <button className="railButton" title="Pencarian" aria-label="Pencarian">
            <span>⌕</span>
          </button>
          <button className="railButton" title="Riwayat" aria-label="Riwayat">
            <span>◷</span>
          </button>
        </nav>
        <div className="railAvatar">A</div>
      </aside>

      <div className="appContent">
        <header className="topbar">
          <div className="topbarTitle">
            <span className="mobileBrand">DB</span>
            <div>
              <h1>Database Pelanggan</h1>
              <p>Workspace layanan pelanggan</p>
            </div>
          </div>
          <div className="topbarActions">
            <span className="liveStatus"><i />Database aktif</span>
            <button className="iconButton" aria-label="Pengaturan">⚙</button>
            <button className="light logoutButton" type="button" onClick={logout}>Keluar</button>
          </div>
        </header>

        <div className="layout">
          <section className="card tableCard">
            <div className="heroRow">
              <div>
                <span className="eyebrow">Portal pelanggan</span>
                <h2>Apa yang ingin Anda kelola?</h2>
              </div>
              <button className="primary" onClick={() => setEditing({})}>
                <span>＋</span> Tambah Data
              </button>
            </div>

            <div className="statsGrid" aria-label="Ringkasan database">
              <article className="statCard statBlue">
                <span className="statIcon">👥</span>
                <div><strong>{filteredCount}</strong><small>Total pelanggan</small></div>
              </article>
              <article className="statCard statCyan">
                <span className="statIcon">◉</span>
                <div><strong>MySQL</strong><small>Sumber data aktif</small></div>
              </article>
              <article className="statCard statViolet">
                <span className="statIcon">✦</span>
                <div><strong>AI</strong><small>Simulator chatbot</small></div>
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
                  <th>NOTEL</th>
                  <th>Pelanggan</th>
                  <th>Lokasi</th>
                  <th>Layanan</th>
                  <th>Billing</th>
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
                    <td><strong>{field(row, "NOTEL") || "-"}</strong><br /><small>KW {field(row, "KW_IH") || "-"}</small></td>
                    <td><strong>{field(row, "NAMA") || "-"}</strong><br /><small>{field(row, "ALAMAT") || "-"}</small></td>
                    <td>{field(row, "STO") || "-"}<br /><small>{field(row, "TELDA") || "-"}</small></td>
                    <td>{field(row, "CITEM") || "-"}<br /><small>{field(row, "ADDON") || "-"}</small></td>
                    <td>{field(row, "CEK_BAYAR") || "-"}<br /><small>{field(row, "TOT_TGK") || "-"}</small></td>
                    <td className="actions">
                      <button className="light" onClick={() => setEditing(row)}>Ubah</button>
                      <button className="danger" onClick={() => deleteCustomer(row.id)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </section>

          <aside className="card chatCard">
            <div className="chatHeader">
              <div className="geminiMark">✦</div>
              <div><h2>Gemini Assistant</h2><p>Pencarian berbasis data lokal</p></div>
            </div>
            <pre className="chatOutput">{chat}</pre>
            <form className="chatForm" onSubmit={sendChat}>
              <input
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                placeholder="Cari data atau ketik: daftar env"
              />
              <button className="sendButton" type="submit" aria-label="Kirim pesan">➤</button>
            </form>
          </aside>
        </div>
      </div>

      {editing && (
        <div className="modalBack" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setEditing(null);
        }}>
          <form className="modal" onSubmit={saveCustomer}>
            <div className="modalHeader">
              <h2>{editing.id ? "Ubah Pelanggan" : "Tambah Pelanggan"}</h2>
              <button type="button" className="close" onClick={() => setEditing(null)}>×</button>
            </div>
            <div className="formGrid">
              <label>Nama Pelanggan<input name="nama" defaultValue={field(editing, "NAMA")} required /></label>
              <label>NOTEL<input name="notel" defaultValue={field(editing, "NOTEL")} required /></label>
              <label>KW_IH<input name="kw_ih" defaultValue={field(editing, "KW_IH")} /></label>
              <label>Asset Status<select name="asset_status" defaultValue={field(editing, "ASSET_STATUS") as string || "Active"}><option>Active</option><option>Suspended</option><option>Inactive</option></select></label>
              <label>Alamat<textarea name="alamat" defaultValue={field(editing, "ALAMAT")} /></label>
              <label>Account Manager<input name="nama_am" defaultValue={field(editing, "NAMA_AM")} /></label>
              <label>STO<input name="sto" defaultValue={field(editing, "STO")} /></label>
              <label>Telda<input name="telda" defaultValue={field(editing, "TELDA")} /></label>
              <label>CITEM<input name="citem" defaultValue={field(editing, "CITEM")} /></label>
              <label>Billing<input name="cek_bayar" defaultValue={field(editing, "CEK_BAYAR")} /></label>
              <label>Total Tagihan<input name="tot_tgk" type="number" step="0.01" defaultValue={field(editing, "TOT_TGK")} /></label>
              <label>ARPU<input name="arpu" type="number" step="0.01" defaultValue={field(editing, "ARPU")} /></label>
            </div>
            <div className="modalFooter">
              <button type="button" className="light" onClick={() => setEditing(null)}>Batal</button>
              <button type="submit" className="primary">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

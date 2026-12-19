"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { toast } from "sonner";
import {
  clearFriendlyValidationMessage,
  setFriendlyValidationMessage,
  userVisibleErrorFromPayload,
  userVisibleErrorMessage,
} from "../../lib/user-messages";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const response = await fetch("/api/admin?action=login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw userVisibleErrorFromPayload(
          payload,
          "Belum berhasil masuk. Silakan coba lagi.",
        );
      }
      toast.success("Anda berhasil masuk ke panel admin.");
      router.replace("/dashboard");
    } catch (caught) {
      toast.error(
        userVisibleErrorMessage(
          caught,
          "Koneksi ke layanan masuk bermasalah. Periksa koneksi lalu coba lagi.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="loginShell">
      <div className="loginLayout">
        <form
          className="loginCard"
          onSubmit={login}
          onInvalidCapture={setFriendlyValidationMessage}
          onInputCapture={clearFriendlyValidationMessage}
        >
          <div className="geminiMark loginMark"><span className="geminiSymbol">✦</span></div>
          <span className="eyebrow">Akses terbatas</span>
          <h1>Masuk ke Panel Admin</h1>
          <p>Kelola data pelanggan dan pengaturan aplikasi.</p>
          <label>
            Nama pengguna
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              placeholder="Masukkan nama pengguna admin"
              required
            />
          </label>
          <label>
            Kata sandi
            <div className="passwordInputWrap">
              <input
                type={passwordVisible ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                placeholder="Masukkan kata sandi admin"
                required
              />
              <button
                className="passwordToggle"
                type="button"
                aria-label={passwordVisible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible((visible) => !visible)}
              >
                {passwordVisible
                  ? <EyeOff size={20} strokeWidth={2} aria-hidden="true" />
                  : <Eye size={20} strokeWidth={2} aria-hidden="true" />}
              </button>
            </div>
          </label>
          <button className="primary loginButton withIcon" type="submit" disabled={submitting}>
            <LogIn className="buttonIcon" size={16} aria-hidden="true" />
            {submitting ? "Memeriksa..." : "Masuk Admin"}
          </button>
        </form>
        <div className="loginVisual">
          <div
            className="loginArtFrame"
            role="img"
            aria-label="Ilustrasi dashboard analisis data pelanggan"
          />
        </div>
      </div>
    </main>
  );
}

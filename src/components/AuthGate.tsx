"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Eye, EyeOff, LogIn, Mail, UserPlus, ArrowRight, Check } from "lucide-react";
import type { AuthUser } from "@/lib/types";

const ACCOUNTS_KEY = "featmusic_accounts_v1";
const SESSION_KEY = "featmusic_session_v1";
const SESSION_TMP_KEY = "featmusic_session_tmp_v1";

interface StoredAccount {
  id: string;
  email: string;
  name: string;
  salt: string;
  passwordHash: string;
  picture?: string;
  authMethod: "google-oauth" | "local-gmail";
  createdAt: number;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: {
              theme?: "outline" | "filled_black" | "filled_blue";
              size?: "large" | "medium" | "small";
              text?: string;
              shape?: "rectangular" | "pill";
              width?: number;
            }
          ) => void;
        };
      };
    };
  }
}

function isValidGmail(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@(?:gmail\.com|googlemail\.com)$/i.test(email);
}

function randomSalt(): string {
  const arr = new Uint8Array(12);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Pure-JS fallback only if crypto.subtle is unavailable on a non-secure origin. */
function fnvFallbackHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fb_${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const payload = `${salt}::featmusic::${password}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return fnvFallbackHash(payload);
}

function loadAccounts(): StoredAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(list: StoredAccount[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadActiveAuthUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_TMP_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as Partial<AuthUser>;
    if (u && typeof u.id === "string" && typeof u.email === "string" && u.email.includes("@")) {
      return {
        id: u.id,
        email: u.email,
        name: u.name || u.email.split("@")[0],
        picture: u.picture || "",
        authMethod: u.authMethod === "google-oauth" ? "google-oauth" : "local-gmail",
        createdAt: typeof u.createdAt === "number" ? u.createdAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function persistAuthSession(user: AuthUser, remember: boolean): void {
  if (typeof window === "undefined") return;
  try {
    const json = JSON.stringify(user);
    if (remember) {
      localStorage.setItem(SESSION_KEY, json);
      sessionStorage.removeItem(SESSION_TMP_KEY);
    } else {
      sessionStorage.setItem(SESSION_TMP_KEY, json);
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_TMP_KEY);
  } catch {
    // ignore
  }
}

interface AuthGateProps {
  onAuthenticated: (user: AuthUser, remember: boolean) => void;
}

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || "";
  const [savedAccounts, setSavedAccounts] = useState<StoredAccount[]>([]);
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const gsiBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = loadAccounts();
    setSavedAccounts(list);
    if (list.length > 0) setMode("login");
  }, []);

  // Load real Google Identity Services only when NEXT_PUBLIC_GOOGLE_CLIENT_ID is configured
  useEffect(() => {
    if (!googleClientId || !gsiBtnRef.current) return;
    let cancelled = false;

    const initGsi = () => {
      if (cancelled || !window.google?.accounts?.id || !gsiBtnRef.current) return;
      gsiBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (!response.credential) {
            setError("Google не вернул токен входа");
            return;
          }
          setBusy(true);
          setError("");
          try {
            const res = await fetch("/api/auth/google", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ credential: response.credential }),
            });
            const data = (await res.json()) as {
              ok?: boolean;
              user?: Omit<AuthUser, "createdAt">;
              error?: string;
            };
            if (!res.ok || !data.ok || !data.user) {
              setError(data.error || "Ошибка проверки Google аккаунта");
              return;
            }
            const user: AuthUser = {
              ...data.user,
              authMethod: "google-oauth",
              createdAt: Date.now(),
            };
            persistAuthSession(user, remember);
            onAuthenticated(user, remember);
          } catch {
            setError("Не удалось связаться с сервером проверки Google");
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(gsiBtnRef.current, {
        theme: "filled_black",
        size: "large",
        text: mode === "register" ? "signup_with" : "signin_with",
        shape: "rectangular",
        width: 340,
      });
    };

    const existing = document.getElementById("google-gsi-sdk");
    if (existing) {
      initGsi();
    } else {
      const s = document.createElement("script");
      s.id = "google-gsi-sdk";
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = initGsi;
      document.head.appendChild(s);
    }

    return () => {
      cancelled = true;
    };
  }, [googleClientId, mode, onAuthenticated, remember]);

  const appendGmailSuffix = () => {
    const clean = email.trim();
    if (!clean) {
      setEmail("@gmail.com");
      return;
    }
    if (clean.includes("@")) {
      setEmail(`${clean.split("@")[0]}@gmail.com`);
    } else {
      setEmail(`${clean}@gmail.com`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidGmail(normalizedEmail)) {
      setError("Введи корректный адрес @gmail.com");
      return;
    }
    if (password.length < 6) {
      setError("Пароль должен быть не короче 6 символов");
      return;
    }

    setBusy(true);
    try {
      const accounts = loadAccounts();
      const existing = accounts.find((a) => a.email === normalizedEmail);

      if (mode === "register") {
        const displayName = name.trim() || normalizedEmail.split("@")[0];
        if (existing) {
          setError("Этот Gmail уже зарегистрирован — переключись на «Вход»");
          setMode("login");
          return;
        }
        const salt = randomSalt();
        const passwordHash = await hashPassword(password, salt);
        const created: StoredAccount = {
          id: `gmail_${Date.now().toString(36)}_${randomSalt().slice(0, 6)}`,
          email: normalizedEmail,
          name: displayName.slice(0, 40),
          salt,
          passwordHash,
          authMethod: "local-gmail",
          createdAt: Date.now(),
        };
        const updated = [created, ...accounts].slice(0, 12);
        saveAccounts(updated);
        setSavedAccounts(updated);
        const user: AuthUser = {
          id: created.id,
          email: created.email,
          name: created.name,
          authMethod: "local-gmail",
          createdAt: created.createdAt,
        };
        persistAuthSession(user, remember);
        onAuthenticated(user, remember);
      } else {
        if (!existing) {
          setError("Аккаунт не найден — нажми «Регистрация» чтобы создать");
          return;
        }
        const checkHash = await hashPassword(password, existing.salt);
        if (checkHash !== existing.passwordHash) {
          setError("Неверный пароль для этого Gmail");
          return;
        }
        const user: AuthUser = {
          id: existing.id,
          email: existing.email,
          name: existing.name,
          picture: existing.picture,
          authMethod: existing.authMethod,
          createdAt: existing.createdAt,
        };
        persistAuthSession(user, remember);
        onAuthenticated(user, remember);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center bg-bg px-4 py-10 text-ink overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            "radial-gradient(50% 42% at 50% 10%, rgba(var(--tint-rgb),0.12) 0%, transparent 72%), radial-gradient(38% 32% at 15% 88%, rgba(var(--tint-rgb),0.06) 0%, transparent 70%)",
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-[420px] rounded-xl bg-[#161614] p-6 sm:p-7 hairline-box shadow-[0_28px_64px_-32px_rgba(0,0,0,0.9)]"
      >
        {/* Brand header */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-3 w-3 rounded-full bg-accent shadow-[0_0_0_4px_rgba(var(--tint-rgb),0.18)]" />
            <span className="text-[20px] font-semibold tracking-[-0.03em] text-ink">
              featMusic
            </span>
          </div>
          <span className="rounded-sm bg-surface px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-muted hairline-box">
            v1.0.0
          </span>
        </div>

        <div className="mb-5 space-y-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">
            {mode === "register" ? "Регистрация через Gmail" : "Вход в аккаунт"}
          </h1>
          <p className="text-[12.5px] text-ink-muted">
            Твои лайки, плейлисты и личные рекомендации сохраняются за профилем.
          </p>
        </div>

        {/* Mode tabs */}
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-md bg-bg p-1 hairline-box">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-sm text-[13px] font-medium transition-colors ${
              mode === "login"
                ? "bg-surface-elevated text-ink hairline-box"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Вход
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-sm text-[13px] font-medium transition-colors ${
              mode === "register"
                ? "bg-surface-elevated text-ink hairline-box"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Регистрация
          </button>
        </div>

        {/* Real Google OAuth button when NEXT_PUBLIC_GOOGLE_CLIENT_ID is set */}
        {googleClientId && (
          <div className="mb-5 space-y-3">
            <div ref={gsiBtnRef} className="flex min-h-[42px] items-center justify-center" />
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-ink/[0.08]" />
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                или почта Gmail
              </span>
              <div className="h-px flex-1 bg-ink/[0.08]" />
            </div>
          </div>
        )}

        {/* Saved local accounts quick select */}
        {mode === "login" && savedAccounts.length > 0 && (
          <div className="mb-4 space-y-1.5">
            <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-muted">
              Сохранённые аккаунты
            </div>
            <div className="flex flex-wrap gap-1.5">
              {savedAccounts.slice(0, 4).map((acc) => {
                const selected = email.trim().toLowerCase() === acc.email;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setError("");
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-[11.5px] hairline-box transition-colors ${
                      selected
                        ? "bg-accent/[0.14] border-accent/50 text-ink"
                        : "bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent/20 font-mono text-[9px] font-bold text-accent">
                      {(acc.name || acc.email).slice(0, 1).toUpperCase()}
                    </span>
                    <span className="max-w-[160px] truncate">{acc.email}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "register" && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-name"
                className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted"
              >
                Имя / ник
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например, Алекс"
                className="h-10 w-full rounded-md bg-surface px-3 text-[13.5px] text-ink placeholder:text-ink-muted/60 hairline-box focus:border-accent focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="auth-email"
                className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted"
              >
                Почта Gmail
              </label>
              <button
                type="button"
                onClick={appendGmailSuffix}
                className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-[9.5px] text-accent hairline-box hover:border-accent/50"
              >
                +@gmail.com
              </button>
            </div>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                placeholder="name@gmail.com"
                className="h-10 w-full rounded-md bg-surface pl-9 pr-3 text-[13.5px] text-ink placeholder:text-ink-muted/60 hairline-box focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="auth-password"
              className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted"
            >
              Пароль (мин. 6 символов)
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
                placeholder="••••••••"
                className="h-10 w-full rounded-md bg-surface pl-3 pr-10 text-[13.5px] text-ink placeholder:text-ink-muted/60 hairline-box focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                aria-label={showPass ? "Скрыть пароль" : "Показать пароль"}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRemember((v) => !v)}
            className="flex items-center gap-2 pt-0.5 text-[12px] text-ink-muted hover:text-ink"
          >
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-[3px] border transition-colors ${
                remember
                  ? "border-accent bg-accent text-[#121210]"
                  : "border-ink/20 bg-surface"
              }`}
            >
              {remember && <Check className="h-3 w-3 stroke-[3]" />}
            </span>
            <span>Запомнить вход на этом устройстве</span>
          </button>

          {error && (
            <div className="rounded-md border border-[#FF5A5F]/40 bg-[#FF5A5F]/10 px-3 py-2 text-[12px] text-[#FF8A8E]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent text-[13.5px] font-semibold text-[#121210] transition-opacity hover:opacity-95 disabled:opacity-60"
          >
            <span>
              {busy
                ? "Проверка…"
                : mode === "register"
                ? "Создать аккаунт и войти"
                : "Войти в featMusic"}
            </span>
            {!busy && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        <p className="mt-5 border-t border-ink/[0.08] pt-3.5 text-[11px] leading-relaxed text-ink-muted">
          {googleClientId
            ? "Доступны как Google OAuth, так и локальный профиль Gmail (пароль хранится только в виде SHA-256 хеша с солью)."
            : "Локальный профиль Gmail: пароль хешируется SHA-256 с солью и хранится только на этом устройстве. Для облачного Google OAuth укажи NEXT_PUBLIC_GOOGLE_CLIENT_ID."}
        </p>
      </motion.div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { registerDevice } from "@/lib/api";
import { clearExperienceSession } from "@/lib/experienceSession";
import "../home.css";

export default function RegisterPage() {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get("token");
    if (token !== null) {
      if (field.current) field.current.value = token;
      // The fragment is not sent to the server and is cleared before registration.
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const token = field.current?.value.trim() ?? "";
    if (!token) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await registerDevice(token);
      if (field.current) field.current.value = "";
      clearExperienceSession(sessionStorage);
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "端末を登録できませんでした");
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="top-page">
      <h1 className="top-title">展示端末の登録</h1>
      <p>スタッフから受け取った端末専用のトークンを使用してください。</p>
      <form className="device-actions" onSubmit={submit}>
        <label htmlFor="registration-token">登録トークン</label>
        <input id="registration-token" ref={field} type="password" required maxLength={43}
          autoComplete="off" spellCheck={false} disabled={busy} />
        <button type="submit" disabled={busy}>{busy ? "登録中…" : "端末を登録する"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

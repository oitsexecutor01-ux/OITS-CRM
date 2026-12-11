"use client";

import { PasswordInput } from "@/components/PasswordInput";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
export function AccountLink({ invite = false }: { invite?: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const token = new URLSearchParams(window.location.search).get("token");
      const r = await fetch(invite ? "/api/auth/accept-invite" : "/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...(invite ? { password } : {}) }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Unable to use this link."); setMessage(d.message);
      window.history.replaceState({}, "", window.location.pathname);
      setPassword("");
      if (d.signedIn) { router.replace("/"); router.refresh(); }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to use this link."); } finally { setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center bg-background p-5"><section className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-7"><h1 className="text-2xl font-bold">{invite ? "Set your staff password" : "Verify your email"}</h1>{message ? <p role="status">{message}</p> : <form className="space-y-4" onSubmit={submit}>{invite && <label className="grid gap-2 text-sm">Create password<PasswordInput required minLength={8} maxLength={128} type="password" autoComplete="new-password" className="rounded-lg border border-border bg-background px-3 py-2" value={password} onChange={e => setPassword(e.target.value)} /></label>}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">{busy ? "Please wait…" : invite ? "Save password & sign in" : "Verify email"}</button></form>}<Link href="/login" className="inline-block text-sm underline">Go to sign in</Link></section></main>;
}

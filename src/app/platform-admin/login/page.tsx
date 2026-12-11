"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { PasswordInput } from "@/components/PasswordInput";

export default function PlatformLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/platform-admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to sign in.");
      router.replace("/platform-admin"); router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to sign in."); setBusy(false); }
  }
  const field = "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm";
  return <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-secondary to-background p-5">
    <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-xl">
      <ShieldCheck className="mb-5 h-12 w-12 text-primary" />
      <h1 className="text-2xl font-bold">Platform Admin</h1><p className="mt-2 text-sm text-muted-foreground">Manage company accounts, teams and storage across OITS CRM.</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <label className="grid gap-2 text-sm">Email<input required type="email" autoComplete="username" className={field} value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="grid gap-2 text-sm">Password<PasswordInput required autoComplete="current-password" className={field} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Signing in…" : "Sign in to Platform Admin"}</button>
      </form><Link href="/login" className="mt-6 block text-center text-sm text-muted-foreground underline">Company staff login</Link>
    </div>
  </main>;
}

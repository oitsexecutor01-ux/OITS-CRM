"use client";

import { PasswordInput } from "@/components/PasswordInput";

import Link from "next/link";
import { useState } from "react";
import { Lock, Mail, ArrowRight } from "lucide-react";
import { InstallApp } from "@/components/Pwa";
import { BrandLogo } from "@/components/BrandLogo";
import { LoginBirdsBackground } from "@/components/LoginBirdsBackground";
import { LogoLoader } from "@/components/LogoLoader";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Unable to sign in.");
        setLoading(false);
        return;
      }
      // Full document navigation restarts ReloadAnimation so the intro logo
      // flies cleanly into the navbar brand mark after first-time login.
      window.location.assign("/");
    } catch {
      setError("Unable to reach server. Please try again.");
      setLoading(false);
    }
  };

  if (loading) return <LogoLoader fullScreen label="Signing in…" />;

  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-background via-secondary to-accent p-4">
      <LoginBirdsBackground />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <BrandLogo size={64} />
          <div>
            <h1 className="text-xl font-bold text-slate-900">OITS CRM</h1>
            <p className="text-xs text-slate-500">Sales Workflow & Client Foundation</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              Email Address
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@oits.in"
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-3 z-10 h-4 w-4 text-slate-400" />
              <PasswordInput
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-12 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition"
          >
            {loading ? "Signing in..." : "Sign In"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-muted-foreground">New company? <Link href="/signup" className="font-semibold underline">Create account</Link></p>
        <p className="mt-3 text-center text-xs text-muted-foreground"><Link href="/platform-admin/login" className="underline">Platform Admin login</Link></p>
        <InstallApp />
      </div>
    </div>
  );
}

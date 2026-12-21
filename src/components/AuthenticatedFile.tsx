"use client";
import { useEffect, useState, type AnchorHTMLAttributes } from "react";

// API files must use fetch in the split deployment to carry the session bearer.
export function useAuthenticatedFile(path: string | null | undefined): { url?: string; error?: string } {
  const [state, setState] = useState<{ path: string; url?: string; error?: string }>();
  useEffect(() => {
    if (!path || !path.startsWith("/api/")) return;
    const controller = new AbortController();
    let url: string | undefined;
    void fetch(path, { signal: controller.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("Unable to load file.");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setState({ path, url });
    }).catch(() => { if (!controller.signal.aborted) setState({ path, error: "Unable to load file." }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [path]);
  if (!path) return {};
  if (!path.startsWith("/api/")) return { url: path };
  return state?.path === path ? state : {};
}

export function AuthenticatedFileLink({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const [error, setError] = useState("");
  return <><a {...props} href={href} onClick={async event => {
    props.onClick?.(event);
    if (event.defaultPrevented || !href.startsWith("/api/")) return;
    event.preventDefault();
    setError("");
    try {
      const response = await fetch(href, { cache: "no-store" });
      if (!response.ok) throw new Error("File unavailable.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      const filename = /filename="?([^";]+)"?/i.exec(response.headers.get("Content-Disposition") || "")?.[1];
      link.download = filename || href.split("/").at(-1) || "download";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { setError("Unable to download file."); }
  }}>{children}</a>{error && <span role="alert" className="text-xs text-red-600">{error}</span>}</>;
}

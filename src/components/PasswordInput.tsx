"use client";

import { useId, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

export function PasswordInput({ id, className = "", disabled, type = "password", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);

  return <div className="relative min-w-0">
    <input {...props} id={inputId} disabled={disabled} type={visible ? "text" : type} className={cn("w-full", className, "pr-12")} />
    <button
      type="button"
      disabled={disabled}
      onClick={() => setVisible(value => !value)}
      aria-label={visible ? "Hide password" : "Show password"}
      aria-controls={inputId}
      aria-pressed={visible}
      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
    >
      {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
    </button>
  </div>;
}

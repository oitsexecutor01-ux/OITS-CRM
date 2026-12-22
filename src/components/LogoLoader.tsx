import { CrmMark } from "./CrmMark";
import "./LogoLoader.css";

export function LogoLoader({
  fullScreen = false,
  label = "Loading…",
}: {
  fullScreen?: boolean;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`oits-logo-loader ${fullScreen ? "oits-logo-fullScreen" : ""}`}
      style={{
        display: "grid",
        placeItems: "center",
        minHeight: fullScreen ? "100dvh" : 128,
        overflow: "hidden",
        ...(fullScreen ? { position: "fixed", inset: 0, zIndex: 100 } : {}),
      }}
    >
      <span className="sr-only">{label}</span>
      <CrmMark size={96} loading />
    </div>
  );
}

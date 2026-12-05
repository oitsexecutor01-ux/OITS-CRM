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
      <svg
        className="oits-logo-logo"
        width="96"
        height="98"
        style={{ display: "block", width: 96, height: 98, maxWidth: 96, flexShrink: 0 }}
        viewBox="100 0 1054 1080"
        aria-hidden="true"
        focusable="false"
      >
        <g className="oits-logo-animation">
          <path
            className="oits-logo-hexagon"
            fill="currentColor"
            fillRule="evenodd"
            d="M627 78 1018 313 1018 772 627 1003 237 773 237 316Z M627 158 308 352 308 730 627 920 945 729 945 352Z"
          />
          <path className="oits-logo-connection" fill="none" stroke="currentColor" strokeWidth="43" strokeLinecap="round" d="M427 679 624 553" />
          <path className="oits-logo-connection oits-logo-secondConnection" fill="none" stroke="currentColor" strokeWidth="43" strokeLinecap="round" d="M624 553 825 425" />
          <circle className="oits-logo-dot oits-logo-firstDot" fill="currentColor" cx="427" cy="679" r="75" />
          <circle className="oits-logo-dot oits-logo-secondDot" fill="currentColor" cx="624" cy="553" r="75" />
          <circle className="oits-logo-dot oits-logo-thirdDot" fill="currentColor" cx="825" cy="425" r="75" />
        </g>
      </svg>
    </div>
  );
}

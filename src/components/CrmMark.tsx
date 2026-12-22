export function CrmMark({ size = 48, loading = false }: { size?: number; loading?: boolean }) {
  return (
    <svg
      data-brand-logo={loading ? undefined : ""}
      className={loading ? "oits-logo-logo" : "block shrink-0 text-foreground"}
      width={size}
      height={loading ? 98 : size}
      viewBox="100 0 1054 1080"
      role={loading ? undefined : "img"}
      aria-label={loading ? undefined : "OITS CRM logo"}
      aria-hidden={loading || undefined}
      focusable="false"
    >
      <g className={loading ? "oits-logo-animation" : undefined}>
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
  );
}

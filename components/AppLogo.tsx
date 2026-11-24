export default function AppLogo() {
  return (
    <span className="app-logo">
      <svg
        width="36"
        height="36"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="27" height="29" rx="6" fill="#384B8F" />
        <rect x="10" y="9" width="27" height="29" rx="6" fill="#087F72" />
        <path
          d="M18 15v16h6a5 5 0 0 0 0-10h-6"
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="app-logo__name">
        batch<span>wise</span>
      </span>
    </span>
  );
}

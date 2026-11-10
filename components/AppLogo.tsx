export default function AppLogo() {
  return (
    <span className="app-logo">
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <rect x="5" y="3" width="22" height="26" rx="5" fill="currentColor" />
        <path
          d="M11 10h10M11 15h6m-6 7 3 3 7-7"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Flyers</span>
    </span>
  );
}

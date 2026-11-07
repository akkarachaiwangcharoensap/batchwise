export default function CartIcon({
  state = "cart",
}: {
  state?: "cart" | "add" | "added";
}) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3h2l2.5 12h11l2-8H7" />
      <circle cx="9" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
      {state === "add" ? (
        <path d="M14 2v6m-3-3h6" />
      ) : state === "added" ? (
        <path d="m11 4 2 2 4-4" />
      ) : null}
    </svg>
  );
}

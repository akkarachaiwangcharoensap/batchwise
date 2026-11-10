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
      <path d="M6 3h12v18l-6-4-6 4V3Z" />
      {state === "add" ? (
        <path d="M12 7v6m-3-3h6" />
      ) : state === "added" ? (
        <path d="m9 10 2 2 4-4" />
      ) : null}
    </svg>
  );
}

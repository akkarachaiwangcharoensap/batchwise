import Icon from "./ui/Icon";

export default function CartIcon({
  state = "cart",
}: {
  state?: "cart" | "add" | "added";
}) {
  return (
    <Icon
      name={
        state === "add"
          ? "bookmarkAdd"
          : state === "added"
            ? "bookmarkAdded"
            : "bookmark"
      }
      size="lg"
    />
  );
}

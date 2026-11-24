import Icon from "./ui/Icon";

/** Native summary supplies expanded state; the visible hint is decorative. */
export default function DisclosureTitle({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <span className="disclosure-title">{children}</span>
      <span className="disclosure-state" aria-hidden="true">
        <span className="disclosure-show">Show</span>
        <span className="disclosure-hide">Hide</span>
        <Icon name="chevronDown" size="sm" />
      </span>
    </>
  );
}

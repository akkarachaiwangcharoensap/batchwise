import Icon from "./ui/Icon";
import Link from "next/link";
import { utilityHref } from "@/lib/navigation";

export default function PersonalDataNavigation({
  active,
  from,
}: {
  active: "overview" | "references";
  from?: string;
}) {
  return (
    <nav className="section-navigation" aria-label="Your data">
      <Link
        href={utilityHref("/personal-data", from)}
        aria-current={active === "overview" ? "page" : undefined}
      >
        <Icon name="download" />
        Overview &amp; backup
      </Link>
      <Link
        href={utilityHref("/references", from)}
        aria-current={active === "references" ? "page" : undefined}
      >
        <Icon name="bookmark" />
        Custom references
      </Link>
    </nav>
  );
}

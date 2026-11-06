import { Suspense } from "react";
import FlyerBrowser from "@/components/FlyerBrowser";

export default function Page() {
  return (
    <Suspense fallback={<p className="boot">Loading flyer items…</p>}>
      <FlyerBrowser />
    </Suspense>
  );
}

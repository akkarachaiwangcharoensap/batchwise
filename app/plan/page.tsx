import type { Metadata } from "next";
import ShoppingPlanner from "@/components/ShoppingPlanner";
export const metadata: Metadata = { title: "Deal watchlist" };
export default function PlanPage() {
  return <ShoppingPlanner />;
}

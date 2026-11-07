import type { Metadata } from "next";
import ShoppingPlanner from "@/components/ShoppingPlanner";
export const metadata: Metadata = { title: "Shopping cart" };
export default function PlanPage() {
  return <ShoppingPlanner />;
}

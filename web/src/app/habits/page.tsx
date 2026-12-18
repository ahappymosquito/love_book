// Redirect saved habit links to the couple's character page without mounting the old dashboard.
import { redirect } from "next/navigation";

export default function RetiredHabitsPage() {
  redirect("/us");
}

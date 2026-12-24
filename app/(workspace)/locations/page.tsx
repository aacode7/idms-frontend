import { redirect } from "next/navigation";

/** The Location master moved under Master data. */
export default function LocationsPage() {
  redirect("/master-data/locations");
}

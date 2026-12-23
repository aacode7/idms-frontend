import { Suspense } from "react";
import { DocumentList } from "../../../components/dashboard/document-list";

export const metadata = { title: "Documents · IDMS" };

export default function DocumentsPage() {
  // The list reads its filters from the URL, which needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <DocumentList />
    </Suspense>
  );
}

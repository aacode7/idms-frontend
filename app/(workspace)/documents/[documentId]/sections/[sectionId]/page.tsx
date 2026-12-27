import { redirect } from "next/navigation";

/** Links from before sections opened inside the document page. */
export default async function SectionRoute({
  params,
}: {
  params: Promise<{ documentId: string; sectionId: string }>;
}) {
  const { documentId, sectionId } = await params;
  redirect(`/documents/${documentId}?section=${sectionId}`);
}

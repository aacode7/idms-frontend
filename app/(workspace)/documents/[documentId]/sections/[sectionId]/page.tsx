import { SectionEditor } from "../../../../../../components/documents/section-editor";

export const metadata = { title: "Edit section · IDMS" };

export default async function SectionRoute({
  params,
}: {
  params: Promise<{ documentId: string; sectionId: string }>;
}) {
  const { documentId, sectionId } = await params;
  return <SectionEditor documentId={documentId} sectionId={sectionId} />;
}

import { DocumentPage } from "../../../../components/documents/document-page";

export const metadata = { title: "Document · IDMS" };

export default async function DocumentRoute({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  return <DocumentPage documentId={documentId} />;
}

import { DocumentWorkspace } from "../../../../components/documents/document-workspace";

export const metadata = { title: "Document · IDMS" };

export default async function DocumentRoute({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  return <DocumentWorkspace documentId={documentId} />;
}

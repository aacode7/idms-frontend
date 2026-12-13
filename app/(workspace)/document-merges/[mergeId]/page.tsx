"use client";

import { useParams } from "next/navigation";
import { DocumentMergeWorkspace } from "../../../../components/document-merge-workspace";

export default function DocumentMergePage() {
  const { mergeId } = useParams<{ mergeId: string }>();
  return <DocumentMergeWorkspace key={mergeId} initialMergeId={mergeId} />;
}

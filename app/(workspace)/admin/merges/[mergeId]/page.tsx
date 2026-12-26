import { MergeDetailPage } from "../../../../../components/library/merge-detail";

export const metadata = { title: "Merge · IDMS" };

export default async function MergePage({ params }: { params: Promise<{ mergeId: string }> }) {
  const { mergeId } = await params;
  return <MergeDetailPage mergeId={mergeId} />;
}

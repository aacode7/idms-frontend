import { MergeWorkspace } from "../../../../../components/library/template-merges";

export const metadata = { title: "Template merge · IDMS" };

export default async function TemplateMergePage({ params }: { params: Promise<{ mergeId: string }> }) {
  const { mergeId } = await params;
  return <MergeWorkspace mergeId={mergeId} />;
}

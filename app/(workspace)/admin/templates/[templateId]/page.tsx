import { TemplateDetail } from "../../../../../components/library/template-detail";

export const metadata = { title: "Template · IDMS" };

export default async function TemplatePage({ params }: { params: Promise<{ templateId: string }> }) {
  const { templateId } = await params;
  return <TemplateDetail templateId={templateId} />;
}

import { ProjectPage } from "../../../../components/projects/project-page";

export const metadata = { title: "Project · IDMS" };

export default async function ProjectWorkspacePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return <ProjectPage projectId={projectId} />;
}

import { MappingBuilder } from "../../../../../components/library/mapping-builder";

export const metadata = { title: "Mapping · IDMS" };

/** `/admin/mappings/new` starts an empty mapping. */
export default async function MappingPage({ params }: { params: Promise<{ mappingId: string }> }) {
  const { mappingId } = await params;
  return <MappingBuilder mappingId={mappingId === "new" ? null : mappingId} />;
}

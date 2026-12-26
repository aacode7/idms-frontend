import { MergeBuilder } from "../../../../../components/library/merge-builder";

export const metadata = { title: "New merge · IDMS" };

/** `?from=` reopens the choices of a draft. */
export default async function NewMergePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <MergeBuilder fromId={from ?? null} />;
}

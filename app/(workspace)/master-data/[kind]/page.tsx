import { notFound } from "next/navigation";
import { MasterDataAdmin } from "../../../../components/admin/master-data-admin";
import { masterKinds, type MasterKind } from "../../../../lib/api/master-data";

export default async function MasterDataPage({
  params,
}: {
  params: Promise<{ kind: string }>;
}) {
  const { kind } = await params;
  if (!(kind in masterKinds)) notFound();
  return <MasterDataAdmin kind={kind as MasterKind} />;
}

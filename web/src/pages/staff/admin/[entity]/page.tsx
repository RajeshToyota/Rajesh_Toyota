import { notFound } from "next/navigation";
import { findEntity } from "@/lib/entities";
import { EntityManager } from "@/components/entity-manager";
import { getCurrentEmployee, isMasterDataAdmin } from "@/lib/auth";

export default async function EntityPage({
  params,
}: {
  params: Promise<{ entity: string }>;
}) {
  const { entity } = await params;
  const config = findEntity(entity);
  if (!config) notFound();

  const employee = await getCurrentEmployee();
  const canWrite = isMasterDataAdmin(employee);

  return (
    <div>
      {!canWrite && (
        <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          You have read-only access to master data. Only Admin and Business Head roles can make
          changes here.
        </p>
      )}
      <EntityManager config={config} canWrite={canWrite} />
    </div>
  );
}

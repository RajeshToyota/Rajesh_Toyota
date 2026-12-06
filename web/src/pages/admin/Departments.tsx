import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, Loaded, PageHeader, Select, Table, Td, num, rpc, str } from "@/ui";

type Department = { code: string; name: string; sort_order: number; is_active: boolean };
type Role = { id: string; name: string; rank: number; department_code: string | null; is_system: boolean };

// Departments and which department each role belongs to (Techwheels' RBAC departments). A module's
// "limited" visibility scope in the Access Studio picks departments from this list.
export default function Departments() {
  const canEdit = useRightGate("departments", "edit");
  const data = useQuery(async () => {
    const [d, r] = await Promise.all([
      supabase.from("departments").select("code, name, sort_order, is_active").order("sort_order"),
      supabase.from("roles").select("id, name, rank, department_code, is_system").order("rank").order("name"),
    ]);
    return { departments: must(d) as Department[], roles: must(r) as Role[] };
  }, []);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div>
      <PageHeader title="Departments" note="Staff and roles belong to a department." />
      <Loaded q={data}>
        {({ departments, roles }) => (
          <>
            <Card title="Departments">
              <Table head={["Code", "Name", "Order", "Status", ""]}>
                {departments.length === 0 ? (
                  <EmptyRow cols={5} text="No departments." />
                ) : (
                  departments.map((d) => (
                    <tr key={d.code}>
                      <Td muted>{d.code}</Td>
                      <Td>{d.name}</Td>
                      <Td muted>{d.sort_order}</Td>
                      <Td>{d.is_active ? <Chip tone="emerald">Active</Chip> : <Chip>Off</Chip>}</Td>
                      <Td>
                        {canEdit && (
                          <ActionForm
                            tone="light"
                            label={d.is_active ? "Switch off" : "Switch on"}
                            hidden={{}}
                            action={async () => {
                              await rpc("save_department", { p_code: d.code, p_name: d.name, p_sort: d.sort_order, p_is_active: !d.is_active });
                            }}
                          />
                        )}
                      </Td>
                    </tr>
                  ))
                )}
              </Table>
              {canEdit && (
                <div className="border-t border-slate-100 px-3 py-2">
                  <ActionForm
                    label="Add / rename"
                    hidden={{}}
                    fields={[
                      { name: "code", placeholder: "code (e.g. marketing)", required: true, width: "w-44" },
                      { name: "name", placeholder: "Name", required: true, width: "w-44" },
                      { name: "sort", placeholder: "Order", type: "number", width: "w-20" },
                    ]}
                    action={async (fd) => {
                      await rpc("save_department", { p_code: str(fd, "code"), p_name: str(fd, "name"), p_sort: num(fd, "sort"), p_is_active: true });
                    }}
                  />
                </div>
              )}
            </Card>
            <Card title="Roles">
              <Table head={["Role", "Rank", "Department", ""]}>
                {roles.map((r) => {
                  const deptOptions = departments.map((d) => ({ id: d.code, name: d.name }));
                  if (editing === r.id) {
                    return (
                      <tr key={r.id}>
                        <Td colSpan={4}>
                          <div className="flex flex-wrap items-start gap-2">
                            <ActionForm
                              label="Save"
                              hidden={{}}
                              fields={[
                                { name: "name", placeholder: "Role name", required: true, width: "w-56", initial: r.name },
                                { name: "rank", placeholder: "Rank", type: "number", required: true, width: "w-20", initial: String(r.rank) },
                                { name: "dept", placeholder: "— department —", options: deptOptions, width: "w-44", initial: r.department_code ?? "" },
                              ]}
                              action={async (fd) => {
                                await rpc("save_role", { p_id: r.id, p_name: str(fd, "name"), p_rank: num(fd, "rank"), p_department: str(fd, "dept") });
                                setEditing(null);
                              }}
                            />
                            <button type="button" onClick={() => setEditing(null)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">
                              Cancel
                            </button>
                          </div>
                          {r.is_system && <p className="mt-1 text-xs text-slate-400">Built-in role — the name is used by the system and can't be changed; rank and department can.</p>}
                        </Td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={r.id}>
                      <Td>
                        {r.name} {!r.is_system && <Chip tone="emerald">Custom</Chip>}
                      </Td>
                      <Td muted>{r.rank}</Td>
                      <Td>
                        <Select
                          value={r.department_code ?? ""}
                          placeholder="—"
                          onChange={(v) => {
                            if (!canEdit) return;
                            rpc("set_role_department", { p_role_id: r.id, p_department: v || null }).catch((e) => alert(e.message));
                          }}
                          options={deptOptions}
                        />
                      </Td>
                      <Td>
                        {canEdit && r.rank > 0 && (
                          <button type="button" onClick={() => setEditing(r.id)} className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100">
                            Edit
                          </button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </Table>
              {canEdit && (
                <div className="border-t border-slate-100 px-3 py-2">
                  <ActionForm
                    label="Add role"
                    hidden={{}}
                    fields={[
                      { name: "name", placeholder: "Role name", required: true, width: "w-56" },
                      { name: "rank", placeholder: "Rank (1 = senior)", type: "number", required: true, width: "w-36" },
                      { name: "dept", placeholder: "— department —", options: departments.map((d) => ({ id: d.code, name: d.name })), width: "w-44" },
                    ]}
                    action={async (fd) => {
                      await rpc("save_role", { p_id: null, p_name: str(fd, "name"), p_rank: num(fd, "rank"), p_department: str(fd, "dept") });
                    }}
                  />
                  <p className="mt-1 text-xs text-slate-400">Lower rank = more senior. New roles start with no module rights — grant them in the Access Studio.</p>
                </div>
              )}
            </Card>
          </>
        )}
      </Loaded>
    </div>
  );
}

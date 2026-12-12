import { useNavigate } from "react-router-dom";
import { useCurrentEmployee } from "@/lib/auth";
import { Loaded } from "@/ui";
import { SALARY_INPUTS, canManageHr, employeeInputs } from "./hr";
import { RecordForm, saveEmployee, saveSalary, useStaffOptions } from "./shared";

// Add employee: the record, then the salary when it was filled in. The onboarding checklist starts
// straight away; the CRM login is sent from their page once the work email is in.
export default function NewEmployee() {
  const me = useCurrentEmployee();
  const opts = useStaffOptions(me);
  const nav = useNavigate();
  if (!canManageHr(me)) return <p className="text-sm text-slate-600">Only HR or the Business Head can add employees.</p>;
  return (
    <div className="max-w-3xl">
      <h1 className="text-lg font-semibold text-slate-900">Add employee</h1>
      <p className="mb-4 text-sm text-slate-500">The onboarding checklist starts straight away. Salary, ESI and PF are visible only to HR, the Business Head and the employee.</p>
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <Loaded q={opts}>
          {({ roles, outlets, managers }) => (
            <RecordForm
              inputs={[...employeeInputs(roles, outlets, managers), ...SALARY_INPUTS]}
              initial={{}}
              submitLabel="Add employee"
              onSave={async (v) => {
                const id = await saveEmployee(null, v);
                if (v.salary_type || v.monthly_salary) await saveSalary(id, v);
                nav(`/people/${id}?tab=onboarding`);
              }}
            />
          )}
        </Loaded>
      </section>
    </div>
  );
}

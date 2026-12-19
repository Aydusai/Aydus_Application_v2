import Link from "next/link";
import { CopyButton } from "../people-table";

export type ExternalRow = { id: string; name: string; email: string; exited: boolean };

const KEY_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></svg>;
const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>;

/** Accounts that aren't staff (no canvas of their own): a plain card in the same style as Employees. */
export function ExternalLogins({ people, canOpen }: { people: ExternalRow[]; canOpen: boolean }) {
  return (
    <section className="pg-card" aria-labelledby="ext-h">
      <div className="pg-card-head">
        <span className="pg-ico">{KEY_ICON}</span>
        <div className="pg-card-titles">
          <h2 id="ext-h" className="pg-card-title">External logins</h2>
          <div className="pg-card-sub">{people.length} {people.length === 1 ? "login" : "logins"}</div>
        </div>
      </div>
      <div className="sb-scroll">
        <table className="sb-t adm2-t is-ext">
          <thead>
            <tr>
              <th scope="col" style={{ width: "34%" }}>Name</th>
              <th scope="col" style={{ width: "44%" }}>Email</th>
              <th scope="col" style={{ width: "16%" }}>Status</th>
              <th scope="col" style={{ width: "6%" }}><span className="sr-only">Options</span></th>
            </tr>
          </thead>
          <tbody>
            {people.map((u) => (
              <tr key={u.id}>
                <td><span className="adm2-who-name">{u.name}</span></td>
                <td><span className="adm2-mails"><span>{u.email}<CopyButton text={u.email} /></span></span></td>
                <td>{u.exited ? "Exited" : "Active"}</td>
                <td>
                  {canOpen && (
                    <Link href={`/admin/employees/${u.id}`} className="adm2-more" aria-label={`Open ${u.name}`} title="Open">{DOTS}</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

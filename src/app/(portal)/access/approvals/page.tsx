import { redirect } from "next/navigation";
import { carryQuery } from "../redirect-query";

/** Tool access moved into Administration. Old links land on /admin/approvals. */
export default async function OldAccessRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(`/admin/approvals${carryQuery(await searchParams)}`);
}

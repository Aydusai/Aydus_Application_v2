import { redirect } from "next/navigation";
import { carryQuery } from "./redirect-query";

/** Tool access moved into Administration. Old links land on /admin/employees. */
export default async function OldAccessRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(`/admin/employees${carryQuery(await searchParams)}`);
}

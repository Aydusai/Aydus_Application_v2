import { redirect } from "next/navigation";
import { carryQuery } from "../../redirect-query";

/** A person's tool access is on their Administration page now. */
export default async function OldPersonAccessRedirect({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  redirect(`/admin/employees/${encodeURIComponent(id)}${carryQuery(await searchParams)}#access`);
}

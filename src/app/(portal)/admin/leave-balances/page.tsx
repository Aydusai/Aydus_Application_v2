import { redirect } from "next/navigation";

/** Everyone's leave balances moved onto the Leaves & WFH screen's Team balances tab (admins only). Old links land there. */
export default function AdminLeaveBalancesRedirect() {
  redirect("/attendance?tab=team&view=balances");
}

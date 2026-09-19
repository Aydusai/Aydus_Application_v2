import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";
import { fetchEscalationChannels } from "@/lib/slack-relay";
import { EscalationClient } from "./escalation-client";

/**
 * The Slack escalation ladder — who each channel's unanswered-message chain
 * emails, and when. This screen owns none of that data: it's a live window
 * onto the Mention Relay bot's own SQLite file, read and written over two
 * endpoints. Nothing here is cached — the relay polls Slack for channel
 * membership every ten minutes, and this page is meant to show whatever it
 * currently knows, not a snapshot from the last deploy.
 *
 * Its own sidebar link rather than a tab under Administration — the people
 * who manage this aren't necessarily the people who manage employees or
 * permissions.
 */
export default async function EscalationPage() {
  const user = await requireUser();
  if (!can(user, "escalation.manage")) redirect("/?denied=1");

  const initial = await fetchEscalationChannels();

  return (
    <div>
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Slack escalation.</h1>

      <EscalationClient initial={initial} />
    </div>
  );
}

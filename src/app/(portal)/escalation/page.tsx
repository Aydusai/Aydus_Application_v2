import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";
import { fetchEscalationChannels } from "@/lib/slack-relay";
import { EscalationClient, LadderInfoButton } from "./escalation-client";

/**
 * The Slack escalation ladder - who each channel's unanswered-message chain
 * emails, and when. This screen owns none of that data: it's a live window
 * onto the Mention Relay bot's own SQLite file, read and written over two
 * endpoints. Nothing here is cached - the relay polls Slack for channel
 * membership every ten minutes, and this page is meant to show whatever it
 * currently knows, not a snapshot from the last deploy.
 *
 * Its own sidebar link rather than a tab under Administration - the people
 * who manage this aren't necessarily the people who manage employees or
 * permissions.
 */
export default async function EscalationPage() {
  const user = await requireUser();
  if (!can(user, "escalation.manage")) redirect("/?denied=1");

  const initial = await fetchEscalationChannels();

  return (
    <div className="studio-page fl-page" style={{ maxWidth: 960, gap: 32 }}>
      <header className="fl-head" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <h1 className="fl-title">Slack escalation</h1>
          <p style={{ margin: 0, maxWidth: 640, color: "var(--kf-6B6862)" }}>
            When a client message goes unanswered in Slack, these people are emailed, one escalation at a time, until someone replies.
          </p>
          <p style={{ margin: 0, fontSize: 12.5, color: "var(--kf-8A867F)" }}>
            Add the bot into the Slack channels you need: <code className="ops-code">/invite @Mention Relay</code>
          </p>
        </div>
        <LadderInfoButton />
      </header>
      <EscalationClient initial={initial} />
    </div>
  );
}

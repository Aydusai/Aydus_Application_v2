import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";
import { fetchEscalationChannels } from "@/lib/slack-relay";
import { EscalationClient, LadderInfoButton, CopyInvite } from "./escalation-client";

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
    <div className="pg">
      <header className="pg-head" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
          <h1 className="pg-title">Slack escalation</h1>
          <p className="esc-sub">
            When a client message goes unanswered in Slack, these people are emailed, one escalation at a time, until someone replies.
            <br />
            Add the bot into the Slack channels you need: <code className="esc-code">/invite @Mention Relay</code>
            <CopyInvite />
          </p>
        </div>
        <LadderInfoButton />
      </header>
      <div className="pg-body">
        <EscalationClient initial={initial} />
      </div>
    </div>
  );
}

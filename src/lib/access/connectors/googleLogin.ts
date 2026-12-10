// For tools with "Continue with Google" but no provisioning API at all
// (confirmed by checking their actual login pages and API docs - Apollo,
// spyglass.so, Tally Forms, railway.com, CLAY, Apify, Framer, Papermark,
// app.inboxkit.com, Wispr Flow). There is no account to create or remove by
// API: the account exists the moment the person signs in with their Google
// Workspace identity, and dies the moment that identity is suspended.
//
// So "grant" is never a real API call - it's a no-op that always succeeds;
// the engine sends them the sign-in link (see sendToolAccessEmail in core.ts,
// triggered for this connector key, mirroring how the Google Workspace
// identity grant triggers its own credentials email). "Revoke" is also a
// no-op: offboarding already suspends Google first, which is what actually
// cuts this off - there is nothing left to do.
//
// Still gated behind ACCESS_LIVE_CONNECTORS so the sandbox never emails real
// people by accident: the outbound side effect belongs to the engine/mail
// layer, not this file, but the gate is checked here too for a clear message.
import type { Connector } from "../types";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";

export const googleLoginConnector: Connector = {
  key: "google_login",
  live: false,
  async grant(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would email ${ctx.person.email} their ${ctx.app.name} sign-in link.` };
    if (!liveConnectorsEnabled()) return { outcome: "failed", message: LIVE_OFF_MESSAGE };
    return { outcome: "done", message: `Self-serve: they sign in with their work Google account ("Continue with Google"). No account to create by API.` };
  },
  async revoke(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Nothing to do - ${ctx.app.name} access already ends when Google Workspace is suspended.` };
    return { outcome: "done", message: "No action needed: access ends automatically when their Google Workspace account was suspended, earlier in this run." };
  },
};

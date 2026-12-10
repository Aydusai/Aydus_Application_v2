import type { Connector, ConnectorContext } from "../types";

const owner = (ctx: ConnectorContext) => ctx.app.ownerEmail ?? "the tool's admin";

/** Tier C: no API, so the run hands a tracked task to the tool's owner. */
export const manualConnector: Connector = {
  key: "manual",
  live: false,
  async grant(ctx) {
    const what = `give ${ctx.person.email} ${ctx.level} access in ${ctx.app.name}`;
    return ctx.dryRun
      ? { outcome: "done", message: `Would ask ${owner(ctx)} to ${what}.` }
      : { outcome: "manual", message: `Waiting on ${owner(ctx)} to ${what}.` };
  },
  async revoke(ctx) {
    const what = `remove ${ctx.person.email} from ${ctx.app.name}`;
    return ctx.dryRun
      ? { outcome: "done", message: `Would ask ${owner(ctx)} to ${what}.` }
      : { outcome: "manual", message: `Waiting on ${owner(ctx)} to ${what}.` };
  },
};

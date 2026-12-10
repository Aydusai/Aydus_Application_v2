import { randomBytes } from "crypto";
import { RetryableError, type Connector, type ConnectorContext, type ConnectorResult } from "../types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const opt = (ctx: ConnectorContext, k: string) => ctx.params[k] ?? ctx.app.config[k];

/** Sandbox stand-in for any tool: behaves like a well-mannered API without calling anything. */
async function simulate(ctx: ConnectorContext, op: "grant" | "revoke"): Promise<ConnectorResult> {
  await sleep(Number(process.env.ACCESS_MOCK_DELAY_MS ?? 400));
  const verb = op === "grant" ? `give ${ctx.person.email} ${ctx.level} access to` : `remove ${ctx.person.email} from`;
  if (ctx.dryRun) return { outcome: "done", message: `Would ${verb} ${ctx.app.name} (simulated).` };
  const fail = opt(ctx, "mockFail");
  if (fail === op || fail === "always") return { outcome: "failed", message: `Simulated failure: couldn't ${verb} ${ctx.app.name}.` };
  if (opt(ctx, "mockFlaky") === true && ctx.attempt === 1) throw new RetryableError("Simulated timeout - retrying.");
  const externalId = ctx.externalId ?? `mock-${ctx.app.key}-${ctx.person.id.slice(-6)}`;
  if (op === "revoke") return { outcome: "done", externalId, message: `${ctx.app.name}: access removed (simulated).` };
  const secretOnce = opt(ctx, "mockIssuesPassword") === true ? randomBytes(9).toString("base64url") : undefined;
  return { outcome: "done", externalId, message: `${ctx.app.name}: ${ctx.level} access granted (simulated).`, secretOnce };
}

export const mockConnector: Connector = {
  key: "mock",
  live: false,
  grant: (ctx) => simulate(ctx, "grant"),
  revoke: (ctx) => simulate(ctx, "revoke"),
};

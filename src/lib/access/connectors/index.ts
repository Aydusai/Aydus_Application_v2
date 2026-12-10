import type { Connector, ConnectorKey } from "../types";
import { mockConnector } from "./mock";
import { manualConnector } from "./manual";
import { googleWorkspaceConnector } from "./googleWorkspace";
import { googleGroupConnector } from "./googleGroup";
import { scimConnector } from "./scim";
import { bitwardenConnector } from "./bitwarden";
import { sideshiftConnector } from "./sideshift";
import { instantlyConnector } from "./instantly";
import { googleLoginConnector } from "./googleLogin";

export const CONNECTORS: Record<ConnectorKey, Connector> = {
  mock: mockConnector,
  manual: manualConnector,
  google_workspace: googleWorkspaceConnector,
  google_group: googleGroupConnector,
  scim: scimConnector,
  bitwarden: bitwardenConnector,
  sideshift: sideshiftConnector,
  instantly: instantlyConnector,
  google_login: googleLoginConnector,
};

/** Unknown keys fall back to a manual task, so a typo never silently skips a tool. */
export function connectorFor(key: string): Connector {
  return (CONNECTORS as Record<string, Connector>)[key] ?? manualConnector;
}

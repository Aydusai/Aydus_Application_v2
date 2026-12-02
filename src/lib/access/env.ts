/** Real connectors (Google, SCIM, Bitwarden) may only call out when this is explicitly on. Off on the test deployment. */
export function liveConnectorsEnabled(): boolean {
  return process.env.ACCESS_LIVE_CONNECTORS === "1";
}

export const LIVE_OFF_MESSAGE = "Live connectors are switched off on this deployment (ACCESS_LIVE_CONNECTORS).";

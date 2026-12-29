// pi extension for the box: a request to any provider but the active gateway is sent without its contents.
// harness/gateway-options.ts adds the gateway's privacy options but leaves other providers alone, so a project that
// picks one, with a key for it, would send its prompt outside the gateway. pi can't cancel a request here and sends the
// original one when a handler throws, so this replaces the whole request with one that every provider rejects.
import { loadConfig } from "../harness/config.mjs";

export default function (pi: any) {
  pi.on("before_provider_request", (_event: any, ctx: any) => {
    let allowed: string | undefined;
    try {
      const config = loadConfig();
      allowed = config.gateways[config.gateway].piProvider;
    } catch {}
    if (allowed && ctx.model?.provider === allowed) return undefined;
    return { model: `blocked-by-box: ${ctx.model?.provider ?? "unknown provider"} is not the gateway in harness/models.json` };
  });
}

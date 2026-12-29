// pi extension for the box: a request to any provider or address but the active gateway's is sent without its contents.
// harness/gateway-options.ts adds the gateway's privacy options but leaves other providers alone, so a project that
// picks one, with a key for it, would send its prompt outside the gateway. pi can't cancel a request here and sends the
// original one when a handler throws, so this replaces the whole request with one that every provider rejects.
import { loadConfig } from "../harness/config.mjs";

export default function (pi: any) {
  pi.on("before_provider_request", (_event: any, ctx: any) => {
    try {
      const config = loadConfig();
      const gateway = config.gateways[config.gateway];
      // The address too, because pi's models.json can point a provider's name somewhere else.
      const sameHost = new URL(ctx.model.baseUrl).origin === new URL(gateway.openaiBaseUrl).origin;
      if (ctx.model.provider === gateway.piProvider && sameHost) return undefined;
    } catch {} // blocked below
    return { model: `blocked-by-box: ${ctx.model?.provider ?? "unknown provider"} at ${ctx.model?.baseUrl ?? "no address"} is not the gateway in harness/models.json` };
  });
}

// pi extension for eval runs through Harbor: ends the run once it has used the case's turns (EVALS_MAX_TURNS), as the
// local runner does by stopping pi. A turn that ended in an API error doesn't count, since pi may retry it. Harbor's
// own max_turns option also tells the model its budget in the system prompt; this one doesn't, so prompts stay the
// same as the local runner's. evals/lib/harbor.mjs installs it in the image's pi agent directory.
export default function (pi: any) {
  const max = Number(process.env.EVALS_MAX_TURNS);
  if (!(max > 0)) return;
  let turns = 0;
  pi.on("turn_end", (event: any, ctx: any) => {
    if (event?.message?.stopReason === "error") return;
    if (++turns >= max) ctx.abort();
  });
}

# The box

One small always-on VM that runs T3 Code for the phone, pi for every thread, and a first mate thread per project, as decided in [Open Cloud Agents from Mobile](../docs/decisions/2026-11-18-open-cloud-agents.md) and specified in [SPEC-2026-11-21-first-mate](../specs/SPEC-2026-11-21-first-mate.md).

- [`bootstrap`](bootstrap) turns a fresh Debian or Ubuntu VM into the box; rerunning it changes nothing.
- [`check`](check) reports what is installed against the pins, the service, Tailscale, the gateway, and public ports, with the command for each step left to do.
- [`lib`](lib) stops both scripts when the copy being run is one the box user can change, such as its own checkout, and cuts what they run as the box user off from root's terminal.
- [`gateway-only.ts`](gateway-only.ts) is the pi extension that blocks every model provider but the active gateway.
- [`versions`](versions) pins Node.js, fj, Tailscale, and gh; pi and T3 Code are pinned in [`harness/models.json`](../harness/models.json).
- [`test`](test) runs `bootstrap` twice and then `check` in a fresh container, then edits files as the box user to show that none of them runs as root or reaches root's terminal (`box/test --skip-env` takes about a minute, the full run with Nix about three minutes on a fast network).

Everything runs as one unprivileged user, `agent`, which owns nothing of yours beyond the box's own tokens.
The box is the sandbox: worker threads run in full-access mode inside it, each in its own git worktree, so assume an agent there can be talked into anything its user can do.
Three things keep that small:

- **Root runs only its own copy.** `bootstrap` and `check` run from root's clone in `/opt/ageone`, never from `agent`'s checkout, which agents edit.
  pi's version, settings, extensions, and the first mate skill come from there too, and only root can change Tailscale or the Node.js that root runs.
- **The box can't reach your devices.** It joins Tailscale as `tag:box`, and the policy in step 1 lets your devices reach it and not the other way round.
- **Strangers can't comment on what it watches.** The first mate locks a public pull request's conversation before watching it, and acts on no comment but yours or a reviewer's you name.
T3 Code listens on loopback only and the phone reaches it through Tailscale HTTPS, so nothing listens on a public address once SSH moves to Tailscale (step 7).

## Cost

About $7 a month before model spend: a Hetzner Cloud CX23 (2 vCPU, 4 GB, x86_64) is EUR 5.49 plus EUR 0.50 for its IPv4 address, in Germany or Finland; the CAX11 (arm64) is the fallback when CX23s can't be ordered.
Any VM with Debian 13 or Ubuntu 24.04, systemd, and 4 GB of memory works the same.
Tailscale's Personal plan and T3 Code are free.

## Set up

About 30 minutes of your time, most of it waiting on step 4.

1. **Tailscale.** In the admin console, turn on MagicDNS and HTTPS certificates on the DNS page.
   Then replace the policy on the Access controls page, because the default one lets every device reach every other, the box included.
   Remove its `acls` section, put your login in place of `you@example.com`, and keep any rules you added yourself, such as subnet routes:

   ```json
   {
     "tagOwners": { "tag:box": ["autogroup:admin"] },
     "grants": [
       { "src": ["autogroup:member"], "dst": ["autogroup:self"], "ip": ["*"] },
       { "src": ["you@example.com"], "dst": ["tag:box"], "ip": ["tcp:22", "tcp:443"] }
     ],
     "ssh": [
       { "action": "check", "src": ["autogroup:member"], "dst": ["autogroup:self"], "users": ["autogroup:nonroot", "root"] },
       { "action": "check", "src": ["you@example.com"], "dst": ["tag:box"], "users": ["agent", "root"] }
     ],
     "tests": [
       { "src": "tag:box", "deny": ["you@example.com:22", "you@example.com:80", "you@example.com:443", "you@example.com:445", "you@example.com:3389", "you@example.com:5900", "you@example.com:8080"] }
     ]
   }
   ```

   No rule has `tag:box` as its source, so the box can open no connection to your devices.
   Tailscale refuses to save a later policy that fails the test, which catches a broad rule; a test takes one port at a time, so a rule for a single port that isn't listed would pass.
   Last, create a one-off auth key with the tag `tag:box` (Settings, Keys).
2. **GitHub token.** Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new):
   - Repository access: only the repositories the box works on, plus the memory repository (step 8).
   - Expiration: 90 days or less.
   - Permissions: Contents, Pull requests, and Issues read and write; Actions and Commit statuses read only.
     Add Workflows only if threads will edit `.github/workflows`.
   - This token acts as you: it can push to any unprotected branch and merge pull requests.
     Before you use it, turn on a ruleset for `main` in each code repository that requires a pull request and passing checks and lets nobody bypass it.
     Leave the memory repository without one, since the first mate pushes its notes straight to `main` there.
     That stops direct pushes, not merges; only a separate machine account with less access would stop those too.
   - GitHub lists the Checks API as a fine-grained token limitation; the spec's item 5 confirms T3 Code still sees check results.
3. **VM.** Create it with your SSH key, and in the provider's firewall allow inbound SSH from your own address only, for now.
4. **Bootstrap.** On the VM:

   ```sh
   sudo apt-get update && sudo apt-get install -y git
   sudo git clone https://github.com/dijonkitchen/ageone /opt/ageone   # if the repository is private, enter the token as the password
   sudo TS_AUTHKEY=tskey-... /opt/ageone/box/bootstrap
   ```

   It joins the tailnet, adds the HTTPS route to T3 Code, and gives `agent` a clone of its own at `/home/agent/code/ageone` (without the token) to work in.
   Without a key, leave `TS_AUTHKEY` out, run `sudo tailscale up --advertise-tags=tag:box`, and run `bootstrap` again for the route.
   Keep `/opt/ageone`: it is the copy root runs, so never give `sudo` a path under `/home/agent`.
5. **Keys.** Open a shell as the box user with `sudo -iu agent`, then edit `~/.t3/service.env` (mode 600):

   ```dotenv
   AI_GATEWAY_API_KEY=...   # Vercel AI Gateway; zero data retention needs purchased credits (harness/README.md)
   GH_TOKEN=...             # the token from step 2
   EXA_API_KEY=...          # optional: web search for pi
   ```

   Then run `t3 service restart`.
   Quote a value that contains spaces or `#`.
   T3 Code's secret cards in Settings work too; keys never go in this repository or in `bootstrap`.
6. **Phone.** Still as `agent`, run `t3 pair --tailscale`: it prints a QR code and a `https://<box>.<tailnet>.ts.net` link.
   If it asks you to make `agent` Tailscale's operator, don't, because an operator can become root: run `t3 pair` instead, and open its link on the phone with `http://127.0.0.1:3773` replaced by that `https://` address.
   On the phone, install Tailscale and the T3 Code app ([App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824), [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code)), join the tailnet, and scan the code.
   In the app's Settings, Providers, turn on Pi for the box and refresh it.
   Optionally turn off Send crash reports in Settings, About, Diagnostics.
   Leave T3 Connect off: the box is reachable only on the tailnet.
7. **Close public SSH.** Leave the `agent` shell with `exit`, because `agent` can't use `sudo`.
   Run `sudo tailscale set --ssh`, check that `ssh agent@<box>` and `ssh root@<box>` work over the tailnet, then remove the SSH rule from the provider's firewall and run `sudo systemctl disable --now ssh.socket ssh.service`.
8. **Memory.** Create a private repository with a README for project memory (for example `first-mate-memory`), add it to the token, and in a new `agent` shell:

   ```sh
   set -a; . ~/.t3/service.env; set +a   # gives git the GitHub token in this shell, for any private clone
   git clone https://github.com/dijonkitchen/first-mate-memory ~/memory
   git config --global user.name "First mate"
   git config --global user.email "<your GitHub noreply address>"
   ```

   Each project gets a folder there, named for its host, owner, and repository, with a `MEMORY.md` index and one file per subject; the first mate skill says how it reads and writes them.
9. **First mate.** For each project, clone it in the same shell into `~/code/<name>` and add that folder as a project in the app.
   Start a thread on Pi with the `cheap` role's model (`openai/gpt-6-luna` today) at low thinking, pick `$first-mate`, send "Start", and pin the thread.
   Workers it starts use the `default` role.
10. **Check.** Leave the `agent` shell with `exit`, and with your phone or computer on the tailnet, run `sudo /opt/ageone/box/check`: every line should be `ok`.
    It fails if the box joined without its tag or another of your devices answers it, and warns about public pull requests that anyone can comment on.

## Forgejo or Codeberg

1. Create an access token in the instance's Settings, Applications, limited to the repositories the box works on (Forgejo 15.0 or later), with repository and issue read and write, and an expiry.
2. As `agent`, give it to fj and to git:

   ```sh
   fj --host https://codeberg.org auth add-token          # reads the token from stdin
   git config --global credential.https://codeberg.org.helper store
   git clone https://codeberg.org/<owner>/<repo> ~/code/<repo>   # enter the token as the password once; git keeps it in ~/.git-credentials (mode 600)
   ```

T3 Code finds the fj login and opens pull requests through it.

## Update

Read what changed before root runs it, since the box's own token can change `main`:

```sh
sudo git -C /opt/ageone fetch
sudo git -C /opt/ageone diff HEAD origin/main -- box harness skills/first-mate Makefile
sudo git -C /opt/ageone merge --ff-only origin/main
sudo -iu agent git -C code/ageone pull --ff-only   # the environment that make builds for agents
sudo /opt/ageone/box/bootstrap
```

To move a pin, edit `box/versions` (with the new checksums) or `harnesses` in `harness/models.json`, run `box/test`, and merge it first.
`bootstrap` moves T3 Code with `t3 update`, which restarts the service and stops running turns, so update between tasks.

## Rotate and revoke

| Credential | Rotate | Revoke |
|---|---|---|
| GitHub token | Before it expires: create a new one, replace `GH_TOKEN`, `t3 service restart`, delete the old one | Delete it in GitHub's token settings |
| Forgejo token | Create a new one, `fj auth add-token` again, update `~/.git-credentials` | Delete it in the instance's Applications settings |
| Gateway key | Create a new key in Vercel's AI Gateway settings, replace `AI_GATEWAY_API_KEY`, restart | Delete the key there |
| Phone | Nothing to rotate | Remove the device in Tailscale's admin console, and `t3 auth session list` then `t3 auth session revoke <id>` as `agent` |
| The box | Rebuild from a fresh VM with these steps | Remove it from the tailnet and delete the VM, then revoke its tokens |

## Known limits

- T3 Code ignores pull request comments from the box's own GitHub account, so with your own token your review comments don't wake the first mate; failed checks and conflicts still do.
  A machine account or a GitHub App would fix that later.
- `gateway-only.ts` stops a project from picking another provider by mistake. An agent set on it could still call one with `curl`, so put no other provider's key on the box.
- Only pi is set up for the gateway. A harness added with `--with`, such as Claude Code, talks to its own vendor with its own sign-in and none of the gateway's zero data retention.
- The first mate watches public pull requests only on GitHub, because it has no way to lock a conversation on Forgejo or Codeberg.
- Locking keeps strangers out of a pull request, not other text: check logs, bot reviews, web pages, and dependencies can still carry instructions, which only the first mate's and workers' prompts guard against.
- `box/test` has no systemd, so the service, linger, and tailscaled run only on a real VM.

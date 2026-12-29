# The image every agent eval case starts from, with the harnesses at the versions harness/models.json pins
# (specs/SPEC-2026-11-29-harbor-eval-runner.md). evals/run builds it with the build args below, then adds the repo
# snapshot and each case's setup on top (evals/lib/harbor.mjs).
ARG NODE_IMAGE
FROM ${NODE_IMAGE}

# The tools the cases' setup, graders, and agents use. diffutils, perl, and python3 come with Debian's base.
RUN apt-get update \
  && apt-get install -y --no-install-recommends bash ca-certificates curl git jq make perl python3 ripgrep \
  && rm -rf /var/lib/apt/lists/*

# Every harness harness/models.json pins with an npm package, as "<package>@<version>" words, so Harbor finds each at
# its version and skips installing it.
ARG HARNESS_PACKAGES
# npm resolves everything those packages depend on as of this date (npmBefore in harness/models.json).
ARG NPM_BEFORE
# ca/ holds the CA of the proxy in front of this machine, if any (cloud sessions), for the downloads here only:
# it isn't kept in the image, and evals/run mounts the current one into each container at run time.
RUN --mount=type=bind,source=ca,target=/tmp/ca \
    if [ -f /tmp/ca/ca.crt ]; then export NODE_EXTRA_CA_CERTS=/tmp/ca/ca.crt; fi \
  && npm install -g --no-audit --no-fund --before="${NPM_BEFORE}" ${HARNESS_PACKAGES} \
  && npm cache clean --force

# Harbor's installed agents source nvm before they run; the harnesses are already on PATH here.
RUN mkdir -p /root/.nvm && touch /root/.nvm/nvm.sh \
  && git config --global user.name evals && git config --global user.email evals@localhost \
  && git config --global commit.gpgsign false && git config --global init.defaultBranch main
ENV CI=1 PI_SKIP_VERSION_CHECK=1 PI_TELEMETRY=0 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 IS_SANDBOX=1
WORKDIR /app

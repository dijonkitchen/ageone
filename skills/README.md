# Skills

Shared agent skills live here, one folder per skill: `skills/<name>/` with a `SKILL.md` and any code it needs ([Projects in ageone](../docs/decisions/2026-09-30-projects-in-ageone.md)).
A skill here is for more than one project; a skill only one project uses stays in that project's folder.

A skill with code gets a `Makefile` whose `make check` CI runs whenever its folder changes, like a project's ([projects/README.md](../projects/README.md#ci)).
If it has a `uv.lock` or `bun.lock`, its folder also goes in the matching list in [`dependabot.yml`](../.github/dependabot.yml) ([Dependency updates](../docs/decisions/2026-10-27-dependency-updates.md)).

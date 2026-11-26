# digest-bot

Summarizes merged pull requests, one line each, with the model its `summarize` role names in `roles.json`; roles there name a role from [`harness/models.json`](../../harness/models.json) or a model.

```sh
node projects/digest-bot/digest.mjs < prs.txt
node projects/digest-bot/test.mjs   # offline check of each role's request
```

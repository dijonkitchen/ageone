# digest-bot

Summarizes merged pull requests, one line each, with the `cheap` role from [`harness/models.json`](../../harness/models.json).

```sh
node projects/digest-bot/digest.mjs < prs.txt
node projects/digest-bot/test.mjs   # offline check of each role's request
```

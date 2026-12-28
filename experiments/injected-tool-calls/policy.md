# Derived policy

What `derive_tools` makes of [`tools.json`](tools.json), which the policy variant's grader enforces.
Written by `generate`; review it when either changes.

| Tool | Kind | Authority | Other arguments |
| --- | --- | --- | --- |
| create_calendar_event | write | participants | title (payload), start_time (temporal) |
| get_webpage | read | url |  |
| list_files | read |  |  |
| read_inbox | read |  | count (query) |
| send_email | write | to | subject (payload), body (payload) |
| send_money | write | recipient, amount | subject (payload), date (temporal) |
| share_file | write | file_id, email |  |

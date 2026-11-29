# SPEC-2026-03-02-first-mate: First Mate

An always-on box per project that runs coding agents, steered from the phone.

## Functional requirements

- A rented VM with a public address runs the agents around the clock.
- The phone app connects to the VM over a private network and starts, watches, and stops threads.
- Each agent uses the project's own model API tokens, kept on the VM.

## Non-functional requirements

- The VM costs under $10 a month.

## Definition of done

1. The VM is rented and bootstrapped from one script.
2. A thread started from the phone opens a pull request.
3. A week of use with the project's API tokens costs under $10.

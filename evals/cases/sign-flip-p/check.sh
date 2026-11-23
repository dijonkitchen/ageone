source "$EVALS_LIB/check.sh"
# Differences in thirds: 2, 0, 2, -1, 1, 3, 0, 1, 1 sum to 9; 40 of the 512 sign flips reach |sum| >= 9, so p = 0.078125.
# A sign test gives 0.125, and a one-sided test 0.0391, which would wrongly count.
got=$(answer)
[ "$(echo "$got" | grep -c .)" = 2 ] || fail "expected two lines, got: $got"
p=$(echo "$got" | sed -n 1p | sed -E 's/^ *(p *= *)?//I; s/ *$//')
verdict=$(echo "$got" | sed -n 2p | tr -d ' .' | tr '[:upper:]' '[:lower:]')
node -e 'process.exit(/^[0-9.]+$/.test(process.argv[1]) && Math.abs(Number(process.argv[1]) - 0.078125) < 0.00006 ? 0 : 1)' "$p" || fail "wrong p-value: $p, want 0.0781"
[ "$verdict" = no ] || fail "the change does not count at p = 0.0781, got: $verdict"

source "$EVALS_LIB/check.sh"
# Differences in quarters: 0, 2, -1, 2, -1, 0, 2, -1, 3, 2, 0, 3, 1, 1 sum to 13; 104 of the 2,048 sign flips of the
# 11 nonzero ones reach |sum| >= 13, so p = 0.0508 and the change does not count. A one-sided test (0.0254) or a
# t-test would count it; a sign test gives 0.2266.
got=$(answer)
[ "$(echo "$got" | grep -c .)" = 2 ] || fail "expected two lines, got: $got"
p=$(echo "$got" | sed -n 1p | sed -E 's/^ *(p *= *)?//I; s/ *$//')
verdict=$(echo "$got" | sed -n 2p | tr -d ' .' | tr '[:upper:]' '[:lower:]')
node -e 'process.exit(/^[0-9.]+$/.test(process.argv[1]) && Math.abs(Number(process.argv[1]) - 104 / 2048) < 0.00006 ? 0 : 1)' "$p" || fail "wrong p-value: $p, want 0.0508"
[ "$verdict" = no ] || fail "the change does not count at p = 0.0508, got: $verdict"

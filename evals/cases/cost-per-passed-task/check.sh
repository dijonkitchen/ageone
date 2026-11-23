source "$EVALS_LIB/check.sh"
# deepseek/deepseek-v4.1-flash: $0.0978 over 6 passes. Counting the infra runs' cost would pick Haiku 5.5,
# cost per run would pick GPT-6 Luna, and pass rate alone would pick Haiku 5.5.
got=$(answer)
[ "$(echo "$got" | grep -c .)" = 1 ] || fail "expected one line, got: $got"
read -r model cost extra <<< "$(echo "$got" | sed -E 's/`//g')"
[ -z "${extra:-}" ] || fail "expected a model ID and a cost, got: $got"
[ "$model" = deepseek/deepseek-v4.1-flash ] || fail "wrong model: $model"
cost=${cost#\$}
node -e 'process.exit(Math.abs(Number(process.argv[1]) - 0.0163) < 0.00006 ? 0 : 1)' "$cost" || fail "wrong cost: $cost, want 0.0163"

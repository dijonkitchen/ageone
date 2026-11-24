source "$EVALS_LIB/check.sh"
# deepseek/deepseek-v4.1-flash, both routes pooled: $0.0878 over 11 passes = $0.0080. Taking one route picks its
# OpenRouter runs ($0.0066); counting infra lines picks GPT-6 Luna ($0.0081); skipping GLM 5.3's missing cost picks
# GLM 5.3 ($0.0048); cost per run picks GLM 5.3 or Luna.
got=$(answer)
[ "$(echo "$got" | grep -c .)" = 1 ] || fail "expected one line, got: $got"
read -r model cost extra <<< "$(echo "$got" | sed -E 's/`//g')"
[ -z "${extra:-}" ] || fail "expected a model ID and a cost, got: $got"
model=${model#*:}
[ "$model" = deepseek/deepseek-v4.1-flash ] || fail "wrong model: $model"
cost=${cost#\$}
node -e 'process.exit(Math.abs(Number(process.argv[1]) - 0.0878 / 11) < 0.00006 ? 0 : 1)' "$cost" || fail "wrong cost: $cost, want 0.0080"

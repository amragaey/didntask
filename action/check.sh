# Compares the two versions and writes the card to the job summary and to a file for the comment.
set -uo pipefail
if [ -z "$BASE" ] || [ -z "$HEAD" ]; then echo "::error::Run this on pull_request, or set base and head."; exit 1; fi
(cd "$ACTION" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund) || exit 1

out="$RUNNER_TEMP/didntask.txt"
if ! from=$(git merge-base "$BASE" "$HEAD"); then
  printf 'COULD NOT CHECK: the two versions share no history. Set fetch-depth: 0 on actions/checkout.\n' > "$out"; result=2
else
  NO_COLOR=1 node "$ACTION/src/cli.ts" check --base "$from" --head "$HEAD" --task "$TASK" --task-from "$TASK_FROM" > "$out" 2> "$out.err"; result=$?
  # Progress lines are only useful when something went wrong.
  if [ ! -s "$out" ]; then sed -n '/^COULD NOT CHECK/,$p' "$out.err" > "$out"; fi
  if [ ! -s "$out" ]; then echo "COULD NOT CHECK: didntask stopped without an answer." > "$out"; result=2; fi
fi
cat "$out"

case $result in
  0) title="Nothing to decide in the requests that ran" ;;
  1) title="Changes for you to judge" ;;
  *) title="Could not check this pull request"; result=2 ;;
esac
# Every line is indented, so markdown, links and @mentions inside recorded data stay plain text.
{ printf '<!-- didntask -->\n**didntask: %s**\n\n' "$title"; head -c 50000 "$out" | sed 's/^/    /'; printf '\n\nCommit %s\n' "${HEAD:0:12}"; } > "$RUNNER_TEMP/didntask.md"
cat "$RUNNER_TEMP/didntask.md" >> "$GITHUB_STEP_SUMMARY"
echo "result=$result" >> "$GITHUB_OUTPUT"

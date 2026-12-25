# Keeps one comment up to date. Pull requests from forks have a read-only token; their card is in the job summary.
set -uo pipefail
body="$RUNNER_TEMP/didntask.md"
id=$(gh api --paginate "repos/$REPO/issues/$PR/comments" --jq '.[] | select(.user.type == "Bot" and (.body | startswith("<!-- didntask -->"))) | .id' | head -1)
if [ -n "$id" ]; then gh api -X PATCH "repos/$REPO/issues/comments/$id" -F "body=@$body" --silent
else gh api "repos/$REPO/issues/$PR/comments" -F "body=@$body" --silent
fi || echo "::notice::The card could not be posted as a comment. It is in the job summary. For your own branches, give the job 'permissions: pull-requests: write'."

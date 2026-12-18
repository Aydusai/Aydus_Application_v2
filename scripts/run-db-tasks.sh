#!/usr/bin/env bash
# Runs db-tasks/ files against the production database, from the Deploy workflow.
# Each task runs once, as a one-off copy of the live portal container inside AWS
# (the database is not reachable from outside). Before the first task a manual
# RDS snapshot is taken, so any change can be undone.
# Usage: scripts/run-db-tasks.sh db-tasks/2026-12-18-fix-x.ts [...]
set -euo pipefail
: "${STACK:=aydus-v2}"

esc() { local s="$1"; s="${s//'%'/'%25'}"; s="${s//$'\r'/}"; s="${s//$'\n'/'%0A'}"; printf '%s' "$s"; }

ENDPOINT=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='DbEndpoint'].OutputValue" --output text)
DB_ID=$(aws rds describe-db-instances --query "DBInstances[?Endpoint.Address=='$ENDPOINT'].DBInstanceIdentifier" --output text)
[ -n "$DB_ID" ] || { echo "::error::Could not find the database instance for $ENDPOINT"; exit 1; }

SNAP="aydus-v2-before-db-task-$(date -u +%Y%m%d-%H%M%S)"
echo "Snapshot $SNAP of $DB_ID"
aws rds create-db-snapshot --db-instance-identifier "$DB_ID" --db-snapshot-identifier "$SNAP" --query DBSnapshot.Status --output text
aws rds wait db-snapshot-available --db-snapshot-identifier "$SNAP"
echo "::notice title=Snapshot taken::$SNAP (restore from it in RDS if a task needs undoing)"

read -r TASKDEF <<< "$(aws ecs describe-services --cluster "$STACK" --services portal --query 'services[0].taskDefinition' --output text)"
NET=$(aws ecs describe-services --cluster "$STACK" --services portal --query 'services[0].networkConfiguration' --output json)

# Same connection setup as scripts/start.sh, without the schema sync or the web server.
PRELUDE='set -e; if [ -z "$DATABASE_URL" ] && [ -n "$DB_HOST" ]; then export DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-5432}/${DB_NAME}?sslmode=require"; fi; export DATABASE_URL_UNPOOLED="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}";'

FAILED=0
for F in "$@"; do
  case "$F" in
    db-tasks/*.sql) RUN="npx prisma db execute --schema prisma/schema.prisma --file '$F'" ;;
    db-tasks/*.ts)  RUN="npx tsx '$F'" ;;
    db-tasks/*.mjs) RUN="node '$F'" ;;
    *) echo "::warning::Skipping $F (not a .sql, .ts or .mjs file in db-tasks/)"; continue ;;
  esac
  OVERRIDES=$(jq -n --arg cmd "$PRELUDE $RUN" '{containerOverrides:[{name:"portal",command:["sh","-c",$cmd]}]}')
  TASK=$(aws ecs run-task --cluster "$STACK" --launch-type FARGATE --task-definition "$TASKDEF" \
    --network-configuration "$NET" --overrides "$OVERRIDES" --started-by github-db-task \
    --query 'tasks[0].taskArn' --output text)
  echo "Running $F as $TASK"
  aws ecs wait tasks-stopped --cluster "$STACK" --tasks "$TASK"
  CODE=$(aws ecs describe-tasks --cluster "$STACK" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text)
  LOG=$(aws logs get-log-events --log-group-name "/$STACK/portal" --log-stream-name "portal/portal/${TASK##*/}" \
    --start-from-head --query 'events[].message' --output text 2>/dev/null | tr '\t' '\n' | tail -c 6000 || true)
  echo "$LOG"
  if [ "$CODE" = "0" ]; then
    echo "::notice title=DB task done: $F::$(esc "$LOG")"
  else
    echo "::error title=DB task failed ($CODE): $F::$(esc "$LOG")"
    FAILED=1
    break   # later tasks may depend on this one
  fi
done
exit "$FAILED"

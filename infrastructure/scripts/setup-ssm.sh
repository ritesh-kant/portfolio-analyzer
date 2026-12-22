#!/usr/bin/env bash
# Creates all SSM SecureString parameters that portfolio-analyzer services read.
# CloudFormation cannot create SecureString parameters, so this script fills the gap.
#
# Usage:
#   STAGE=dev bash setup-ssm.sh
#   STAGE=prod bash setup-ssm.sh
#
# Prerequisites:
#   - AWS CLI configured with credentials that have ssm:PutParameter permission
#   - MongoDB Atlas cluster provisioned (run setup-atlas.sh first)
#   - All required values available

set -euo pipefail

STAGE="${STAGE:-dev}"
REGION="${AWS_REGION:-ap-south-1}"
PREFIX="/portfolio-analyzer/${STAGE}"

put_param() {
  local name="$1"
  local value="$2"
  local desc="$3"
  echo "  → ${PREFIX}/${name}"
  aws ssm put-parameter \
    --region "${REGION}" \
    --name "${PREFIX}/${name}" \
    --value "${value}" \
    --type SecureString \
    --description "${desc}" \
    --overwrite \
    --no-cli-pager
}

echo "=== SSM parameter setup for stage: ${STAGE} ==="
echo

# ── MongoDB Atlas ─────────────────────────────────────────────────────────────
# Get the connection string from Atlas after running setup-atlas.sh.
# Format: mongodb+srv://<user>:<pass>@<cluster-host>/portfolio_analyzer?retryWrites=true&w=majority
read -r -p "MongoDB Atlas connection string (mongodb+srv://...): " MONGODB_URI
put_param "MONGODB_URI" "${MONGODB_URI}" "MongoDB Atlas connection string"

echo
echo "=== Done. Parameters written under ${PREFIX}/ ==="
echo "Next: deploy infrastructure/ecs-ar-trader.yml (it also reads UPSTOX_ANALYTICS_TOKEN, TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID from this prefix)."

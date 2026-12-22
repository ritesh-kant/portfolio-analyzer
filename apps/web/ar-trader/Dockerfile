# AR auto paper trader (NIFTY futures) — one Fargate task per NSE session.
# Build from the REPO ROOT, for ARM64 (the task runs on Graviton):
#
#   docker buildx build --platform linux/arm64 -f apps/web/ar-trader/Dockerfile \
#     -t <account>.dkr.ecr.ap-south-1.amazonaws.com/portfolio-analyzer-ar-trader:latest --push .
#
# Node 24 runs the TypeScript directly (type stripping), so there is no build step: the image holds the trader, the
# chart's strategy code it shares (apps/web/lib/tv) and the Upstox instrument lookup, at the same relative paths as
# in the repo. Its npm dependencies are the MongoDB driver, the S3 client (the session archive) and
# web-push (phone alerts).
FROM node:24-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app/apps/web

COPY apps/web/ar-trader/container-package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY apps/web/lib/tv ./lib/tv
COPY apps/web/lib/broker/upstox-instruments.ts ./lib/broker/upstox-instruments.ts
COPY apps/web/ar-trader ./ar-trader

# no shell, no npm in the way: SIGTERM from ECS reaches node, which saves the session and exits
USER node
CMD ["node", "--experimental-strip-types", "--no-warnings", "ar-trader/main.ts"]

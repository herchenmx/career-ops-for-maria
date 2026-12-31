FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY . .
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --omit=dev --no-audit --no-fund \
 && npm ci --prefix app --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm install --prefix web-ui --omit=dev --ignore-scripts --no-audit --no-fund \
 && npx playwright install --with-deps chromium \
 && chown -R node:node /app
USER node
ENV HOME=/home/node NODE_ENV=production
# The job tracker app's tests. A failure stops the build, so Render keeps the version that is live.
RUN node --test app/tests/*.test.mjs
CMD ["bash", "deploy/start.sh"]

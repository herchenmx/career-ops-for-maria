FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY . .
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --omit=dev --no-audit --no-fund \
 && npm install --prefix app --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm install --prefix web-ui --omit=dev --ignore-scripts --no-audit --no-fund \
 && npx playwright install --with-deps chromium \
 && chown -R node:node /app
USER node
ENV HOME=/home/node NODE_ENV=production
CMD ["bash", "deploy/start.sh"]

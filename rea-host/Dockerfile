FROM node:24.22.1-bookworm-slim

ENV NODE_ENV=production
ENV REA_LOG_LEVEL=info
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends procps ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --global --allow-scripts=frida rea-agents@7.1.0

COPY server.mjs ./server.mjs

ENV REA_PORT=3101
EXPOSE 10000

CMD ["node", "server.mjs"]

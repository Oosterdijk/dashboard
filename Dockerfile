# Netwurker dashboard + mini-API in één container (voor Coolify of elke Docker-host)
FROM node:22-alpine
WORKDIR /app
COPY index.html sw.js manifest.webmanifest icon.svg ./public/
COPY api/server.mjs ./api/server.mjs
ENV NODE_ENV=production PORT=8080 PUBLIC_DIR=/app/public DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "api/server.mjs"]

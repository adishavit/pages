FROM node:22-alpine
WORKDIR /app/tools/snapshots
COPY tools/snapshots/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY tools/snapshots/model.js tools/snapshots/server.js tools/snapshots/traffic.js ./
COPY tools/pluribus-page.js /app/tools/pluribus-page.js
COPY pluribus/index.html /app/pluribus/index.html
COPY pluribus/css /app/pluribus/css
COPY pluribus/js /app/pluribus/js
USER node
EXPOSE 8080
CMD ["node","server.js"]

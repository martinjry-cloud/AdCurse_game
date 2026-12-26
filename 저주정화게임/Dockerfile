FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data /backups && chown node:node /data /backups
COPY --chown=node:node access.js backup.js admin.js server.js game.js arena.js markets.js beta.js ads.js rentals.js rules.js package.json ./
COPY --chown=node:node public/ public/
USER node
ENV DB=/data/game.sqlite HOST=0.0.0.0 PORT=3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.js"]

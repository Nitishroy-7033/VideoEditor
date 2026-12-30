# The plugin store of OneClick. Build it from the folder of the whole project, because the server checks plugins with the code of the app:
#   docker build -f store-server/Dockerfile -t oneclick-store .
FROM node:24-alpine AS deps
WORKDIR /app/store-server
COPY store-server/package.json store-server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4610
WORKDIR /app
# The same check and the same zip reader as the app, so the store never takes a plugin that the app refuses.
COPY electron/plugin-check.cjs electron/rtmp.cjs ./electron/
COPY --from=deps /app/store-server/node_modules ./store-server/node_modules
COPY store-server/package.json ./store-server/
COPY store-server/app/plugin-zip.cjs ./store-server/app/
COPY store-server/src ./store-server/src
COPY store-server/tools ./store-server/tools
WORKDIR /app/store-server
# Not as root.
USER node
EXPOSE 4610
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4610)+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/server.ts"]

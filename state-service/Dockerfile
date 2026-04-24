# Stage 1: Build remote frontend
FROM node:20-slim AS remote-build
WORKDIR /app
COPY remote/package*.json ./remote/
COPY shared/ ./shared/
RUN npm ci --prefix remote
COPY remote/ ./remote/
RUN npm run build --prefix remote

# Stage 2: Build state-service
FROM node:20-slim AS state-build
WORKDIR /app/state-service
COPY state-service/package*.json ./
RUN npm ci
COPY state-service/ ./
RUN npm run build

# Stage 3: Production image
FROM node:20-slim
WORKDIR /app

COPY --from=state-build /app/state-service/dist ./state-service/dist
COPY --from=state-build /app/state-service/node_modules ./state-service/node_modules
COPY state-service/package.json ./state-service/

COPY --from=remote-build /app/state-service/public ./state-service/public

EXPOSE 3001

CMD ["node", "state-service/dist/index.js"]

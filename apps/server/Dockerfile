# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/server/Dockerfile .

# Build: install the server workspace's dependencies and compile TypeScript to dist/.
FROM node:26-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
RUN npm ci --workspace @openbot-dashboard/server
COPY tsconfig.base.json ./
COPY apps/server/tsconfig.json apps/server/tsconfig.build.json apps/server/
COPY apps/server/src apps/server/src
RUN npm run build --workspace @openbot-dashboard/server

# Production dependencies only. The workspace's own symlink in node_modules is dropped:
# it would point at a folder the runtime image doesn't have.
FROM node:26-slim AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
RUN npm ci --workspace @openbot-dashboard/server --omit=dev \
  && rm -rf node_modules/@openbot-dashboard \
  && npm cache clean --force

# Runtime: compiled code, production dependencies and SQL migrations, run as the node user.
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=build /repo/apps/server/dist ./dist
COPY apps/server/package.json ./
COPY apps/server/migrations ./migrations
USER node
EXPOSE 8080
# Run node directly, not npm, so SIGTERM reaches the app and it shuts down gracefully.
CMD ["node", "dist/main.js"]

FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY src ./src
COPY public ./public
COPY tools/build.ts ./tools/build.ts
RUN bun run build

FROM oven/bun:1
WORKDIR /app
COPY --from=build /app/src ./src
COPY --from=build /app/dist ./dist
COPY package.json ./
RUN mkdir -p /app/data && chown bun:bun /app/data
USER bun
ENV HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/app/data/neon-strike.sqlite
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["bun", "run", "start"]

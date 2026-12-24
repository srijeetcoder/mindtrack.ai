FROM node:22-slim
# Prisma query engine needs OpenSSL on Debian slim.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL="file:/data/dev.db" npx prisma generate --schema prisma/schema.prisma && npm run build
ENV NODE_ENV=production PORT=3001 DATABASE_URL="file:/data/dev.db" DIRECT_URL="file:/data/dev.db"
EXPOSE 3001
# Apply SQLite migrations to the volume, then start. Native finale flow
# does not use this image.
CMD ["sh", "-c", "mkdir -p /data && npx prisma migrate deploy --schema prisma/schema.prisma && node dist/index.js"]

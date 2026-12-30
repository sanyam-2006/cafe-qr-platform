FROM node:22-alpine

RUN apk add --no-cache openssl

WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN npm install --workspace=@cafe-qr/shared --workspace=@cafe-qr/api --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN npm run build:cloud:api

EXPOSE 4000

CMD ["sh", "-c", "npx --workspace=@cafe-qr/api prisma db push --skip-generate && npm run start --workspace=@cafe-qr/api"]

# Production Dockerfile for AgencyOS Express API Server (Render target, context: ./backend)
FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache libc6-compat

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 expressjs

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --chown=expressjs:nodejs app.js ./

ENV NODE_ENV=production
ENV PORT=4000

USER expressjs
EXPOSE 4000

CMD ["node", "app.js"]

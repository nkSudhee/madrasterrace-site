# Railway builds with this file automatically.
# STAGING defaults to 1 (noindex everywhere, robots.txt blocks all, no sitemap).
# For the live site set the Railway service variable STAGING=0 and redeploy.

FROM python:3.12-slim AS build
ARG STAGING=1
WORKDIR /src
COPY build.py ./
COPY content ./content
COPY static ./static
RUN STAGING=$STAGING python3 build.py \
 && if [ "$STAGING" = "1" ]; then grep -rL noindex public --include=*.html | (! grep .) ; fi

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY --from=build /src/public ./public
CMD ["node", "server.js"]

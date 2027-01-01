# Railway builds with this file automatically.
# The image holds two builds of the site:
#   public          live copy (indexable, sitemap) - served only to www.madrasterrace.com
#   public-staging  noindex copy, robots.txt blocks all - served to every other host
#                   (new.madrasterrace.in, *.up.railway.app)
# server.js picks one by the Host header, so one Railway service can serve both.

FROM python:3.12-slim AS build
WORKDIR /src
COPY build.py ./
COPY content ./content
COPY static ./static
RUN STAGING=1 OUT_DIR=/src/public-staging python3 build.py \
 && grep -rL noindex public-staging --include=*.html | (! grep .) \
 && STAGING=0 python3 build.py \
 && ! grep -rl noindex public --include=*.html

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY apply ./apply
COPY edit ./edit
COPY call ./call
COPY --from=build /src/public ./public
COPY --from=build /src/public-staging ./public-staging
CMD ["node", "server.js"]

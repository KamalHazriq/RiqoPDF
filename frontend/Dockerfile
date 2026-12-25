FROM node:22-slim AS build
# Built from the repository root: the browser runs backend/app/engine too.
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY backend/app/engine ../backend/app/engine
COPY frontend .
# Translate needs about 600 MB of models. Build with --build-arg TRANSLATION=no to go without.
ARG TRANSLATION=yes
RUN if [ "$TRANSLATION" = yes ]; then npm run translation-models; fi
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/frontend/public ./public
COPY --from=build /app/frontend/.next ./.next
COPY --from=build /app/frontend/node_modules ./node_modules
COPY --from=build /app/frontend/package.json ./package.json

EXPOSE 3000
CMD ["npm", "start"]

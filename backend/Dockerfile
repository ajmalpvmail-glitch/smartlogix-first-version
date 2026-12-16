FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY backend backend
USER node
EXPOSE 3000
CMD ["node","backend/server.js"]

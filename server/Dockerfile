FROM node:22-alpine

WORKDIR /app

# Server dependencies (lockfile-only first for layer caching)
COPY server/package*.json ./server/
RUN cd server && npm ci

# Server source
COPY server/ ./server/

# Frontend: manifest first for caching, then source, then build
COPY frontend/package*.json ./frontend/
RUN cd frontend && npm ci
COPY frontend/ ./frontend/
RUN cd frontend && npm run build

EXPOSE 3100

WORKDIR /app/server
CMD ["node", "index.js"]

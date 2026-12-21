# Multi-stage production container: Node.js 22 + Python 3.11 + Compiled Scientific Stack (NumPy, SciPy, Pandas, Scikit-Learn, Statsmodels, Native DuckDB, PyArrow)

# --- Stage 1: Build Frontend & Express Server Bundle ---
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# --- Stage 2: Production Runtime with Compiled Scientific Python & Native DuckDB ---
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

# Install Python 3.11 + pip + minimal native BLAS/LAPACK runtime libraries for SciPy/NumPy/DuckDB
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    libopenblas0 \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install compiled scientific stack into an isolated virtualenv
COPY server/services/requirements.txt /app/server/services/requirements.txt
RUN python3 -m venv /opt/vivexa-venv \
    && /opt/vivexa-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/vivexa-venv/bin/pip install --no-cache-dir -r /app/server/services/requirements.txt

ENV PATH="/opt/vivexa-venv/bin:${PATH}"

# Copy production Node dependencies and built artifacts
COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations
COPY --from=builder /app/server/services/scientific ./server/services/scientific
COPY --from=builder /app/server/services/scientific_worker.py ./server/services/scientific_worker.py
COPY --from=builder /app/server/services/scientific_fastapi.py ./server/services/scientific_fastapi.py
COPY --from=builder /app/server/services/sql_engine_worker.py ./server/services/sql_engine_worker.py

# Run as non-root user for hardened container security
RUN useradd -m -u 1001 vivexa && chown -R vivexa:vivexa /app
USER vivexa

EXPOSE 3000 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'curl -fsS http://127.0.0.1:${PORT:-3000}/api/v1/health || exit 1'

CMD ["node", "dist/server.cjs"]

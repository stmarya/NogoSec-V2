# ==========================================
# Stage 1: Build Stage
# ==========================================
FROM python:3.11-slim AS builder

# Set environment variables
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Install build dependencies
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Create virtual environment and install dependencies
WORKDIR /app
COPY requirements.txt .
RUN python -m venv /opt/venv && \
    /opt/venv/bin/pip install --upgrade pip && \
    /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

# ==========================================
# Stage 2: Runtime Stage
# ==========================================
FROM python:3.11-slim

# Set environment variables
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    TZ=Asia/Jakarta

# Install runtime dependencies only
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    libpq5 \
    curl \
    wget \
    gnupg \
    lsb-release \
    ca-certificates \
    supervisor \
    && echo "deb http://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && wget --quiet -O - https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /etc/apt/trusted.gpg.d/postgresql.gpg \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-15 \
    && apt-get install -y --no-install-recommends openjdk-17-jre-headless \
    && rm -rf /var/lib/apt/lists/* \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime \
    && echo $TZ > /etc/timezone

# Install Elasticsearch
RUN useradd -ms /bin/bash elasticsearch && \
    wget https://artifacts.elastic.co/downloads/elasticsearch/elasticsearch-7.17.0-linux-x86_64.tar.gz -O /tmp/elasticsearch.tar.gz && \
    mkdir -p /usr/share/elasticsearch && \
    tar -xzf /tmp/elasticsearch.tar.gz --strip-components=1 -C /usr/share/elasticsearch && \
    rm /tmp/elasticsearch.tar.gz && \
    chown -R elasticsearch:elasticsearch /usr/share/elasticsearch


# Create non-root user untuk aplikasi
RUN groupadd -r ctiapp && \
    useradd -r -g ctiapp -u 1001 -m -s /bin/bash ctiapp

# Set working directory
WORKDIR /app

# Copy virtual environment from builder
COPY --from=builder /opt/venv /opt/venv

# Copy application code
COPY --chown=ctiapp:ctiapp . /app

# Create directories for static files
RUN mkdir -p /app/static /app/static/thumbnails && \
    chown -R ctiapp:ctiapp /app/static


# Buat direktori data PostgreSQL dan Elasticsearch
RUN mkdir -p /var/lib/postgresql/data && chown -R postgres:postgres /var/lib/postgresql && \
    mkdir -p /var/log && \
    mkdir -p /usr/share/elasticsearch/data && chown -R elasticsearch:elasticsearch /usr/share/elasticsearch/data


# Expose port aplikasi, PostgreSQL, dan Elasticsearch
EXPOSE 8000 5432 9200


# Health check hanya untuk aplikasi
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1


# Copy supervisord.conf
COPY supervisord.conf /etc/supervisord.conf

# Jalankan supervisord untuk multi-service
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisord.conf"]

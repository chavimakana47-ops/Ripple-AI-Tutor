FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt && mkdir data && chown node:node data
ENV PATH="/opt/venv/bin:$PATH" HOST=0.0.0.0 PORT=8080 OFFLINE=1
COPY server.js package.json extract.py images.json ./
COPY public ./public
USER node
CMD ["node","server.js"]

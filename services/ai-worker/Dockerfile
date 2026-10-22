FROM python:3.12-slim

# LightGBM's native library requires the OpenMP runtime on Debian slim.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src
RUN pip install --no-cache-dir .

ENV PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8090
EXPOSE 8090
CMD ["python", "-m", "ai_worker.server"]

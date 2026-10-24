FROM python:3.12-slim

# LightGBM's native library requires the OpenMP runtime on Debian slim.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src
RUN pip install --no-cache-dir .
# The optional live Bedrock adapter uses the AWS SDK only when explicitly enabled.
# Keep this outside the locked forecasting runtime so offline local tests remain deterministic.
RUN pip install --no-cache-dir 'boto3>=1.35,<2'

ENV PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8090
EXPOSE 8090
CMD ["python", "-m", "ai_worker.server"]

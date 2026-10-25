# AWS-maintained Python 3.12 / Amazon Linux 2023 userspace. Deploy only a tested,
# scanned ECR digest; updating this tag alone does not satisfy the release gate.
FROM public.ecr.aws/lambda/python:3.12

# LightGBM's native library requires the OpenMP runtime.
RUN microdnf upgrade -y --releasever=latest \
    && microdnf install -y --releasever=latest libgomp \
    && microdnf clean all

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src
RUN pip install --no-cache-dir .
# The optional live Bedrock adapter uses the AWS SDK only when explicitly enabled.
# Keep this outside the locked forecasting runtime so offline local tests remain deterministic.
RUN pip install --no-cache-dir 'boto3>=1.35,<2'

ENV PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8090
EXPOSE 8090
# This image runs a private HTTP server on ECS, rather than a Lambda handler.
ENTRYPOINT []
CMD ["python", "-m", "ai_worker.server"]

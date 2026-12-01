FROM nvidia/cuda:12.1.1-devel-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    TORCH_CUDA_ARCH_LIST="7.5;8.0;8.6;8.9"

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-dev git wget libgl1 libglib2.0-0 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY . /app

RUN pip3 install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cu121 && \
    pip3 install --no-cache-dir -r /app/requirements_api.txt pycocotools evaluate rouge_score

# Compile CUDA MultiScaleDeformableAttention operator for 10-20x faster inference
RUN cd /app/models/dino/ops && pip3 install --no-cache-dir . --no-build-isolation || true

EXPOSE 7860

CMD ["uvicorn", "api:api", "--host", "0.0.0.0", "--port", "7860"]

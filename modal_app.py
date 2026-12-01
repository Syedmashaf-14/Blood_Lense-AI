"""
Permanent serverless T4 GPU deployment for Blood Lense Uni-Hema FastAPI on Modal.com.

Deploy once:
  pip install modal
  modal setup
  modal deploy modal_app.py

Modal prints a permanent HTTPS URL (e.g. https://<user>--blood-lense-uni-hema-fastapi-app.modal.run).
Set that URL as VITE_API_BASE_URL in Vercel and .env — it never expires or changes.
"""

import modal

app = modal.App("blood-lense-uni-hema")
hf_cache = modal.Volume.from_name("blood-lense-hf-cache", create_if_missing=True)

image = (
    modal.Image.from_registry("nvidia/cuda:12.1.1-devel-ubuntu22.04", add_python="3.11")
    .apt_install("git", "wget", "build-essential", "ninja-build", "libgl1", "libglib2.0-0", "fonts-dejavu-core")
    .pip_install("torch", "torchvision", index_url="https://download.pytorch.org/whl/cu121")
    .pip_install(
        "fastapi>=0.115.0",
        "uvicorn[standard]>=0.30.0",
        "python-multipart>=0.0.9",
        "transformers==4.46.3",
        "sentencepiece",
        "protobuf",
        "huggingface_hub",
        "addict",
        "yapf",
        "termcolor",
        "fvcore",
        "timm",
        "pillow",
        "numpy",
        "pycocotools",
        "evaluate",
        "rouge_score",
        "scikit-learn",
        "scipy",
        "matplotlib",
        "opencv-python-headless",
        "einops",
    )
    .add_local_dir(".", remote_path="/app", copy=True)
    .run_commands(
        "cd /app/models/dino/ops && CC=gcc CXX=g++ TORCH_CUDA_ARCH_LIST='7.5' pip install . --no-build-isolation",
        gpu="T4",
    )
)


@app.function(
    image=image,
    gpu="T4",
    timeout=300,
    scaledown_window=180,
    volumes={"/root/.cache/huggingface": hf_cache},
)
@modal.asgi_app()
def fastapi_app():
    import os
    import sys

    sys.path.insert(0, "/app")
    os.chdir("/app")
    from api import api

    return api

import base64
import io
import os
import sys

import numpy as np
import torch
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

REPO_DIR = os.path.dirname(os.path.abspath(__file__))
if REPO_DIR not in sys.path:
    sys.path.insert(0, REPO_DIR)
os.chdir(REPO_DIR)

# Imports Uni-Hema model + dino_inference without launching Gradio
import app as unihema_app  # noqa: E402

VALID_TASKS = {
    "Detection",
    "Detection with Morphology",
    "Segmentation",
    "Classification",
    "Masked Language Modeling",
    "Question Answering",
}

api = FastAPI(title="Blood Lense AI - Uni-Hema FastAPI", version="1.0.0")

api.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def encode_output_image(out_image) -> str | None:
    if out_image is None:
        return None
    if isinstance(out_image, np.ndarray):
        pil_out = Image.fromarray(out_image.astype("uint8"))
    elif isinstance(out_image, Image.Image):
        pil_out = out_image
    else:
        return None

    buf = io.BytesIO()
    pil_out.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return f"data:image/png;base64,{b64}"


def normalize_prompt(task: str, prompt: str) -> str:
    clean = (prompt or "").strip()
    if task == "Question Answering" and clean and not clean.lower().startswith("q:"):
        return f"Q: {clean}"
    if (
        task == "Masked Language Modeling"
        and clean
        and not clean.lower().startswith("mask:")
    ):
        return f"Mask:{clean}"
    return clean


@api.get("/health")
def health():
    device = str(next(unihema_app.model.parameters()).device)
    return {
        "status": "ok",
        "model": "Uni-Hema",
        "device": device,
        "cuda_available": torch.cuda.is_available(),
    }


@api.post("/predict")
async def predict(
    image: UploadFile = File(...),
    task: str = Form(...),
    prompt: str = Form(""),
):
    if task not in VALID_TASKS:
        raise HTTPException(status_code=400, detail=f"Unsupported task: {task}")

    raw_bytes = await image.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    try:
        pil_image = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    except Exception as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid image file: {exc}"
        ) from exc

    formatted_prompt = normalize_prompt(task, prompt)
    out_image, text_output = unihema_app.dino_inference(
        pil_image, task, formatted_prompt
    )

    if out_image is None and isinstance(text_output, str) and text_output.startswith("Error:"):
        raise HTTPException(status_code=500, detail=text_output)

    return {
        "task": task,
        "answer": str(text_output or ""),
        "result_image": encode_output_image(out_image),
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(api, host="0.0.0.0", port=port)

# Blood Lense AI — Colab GPU Execution Notebook

Open `Blood_Lense_Colab_FastAPI.ipynb` in Google Colab (**Runtime → Change runtime type → T4 GPU**) and run the cells top-to-bottom.

It automatically:
1. Clones the pre-patched **`uni-hema-modified`** branch.
2. Installs FastAPI + Uni-Hema dependencies.
3. Loads the Uni-Hema checkpoint on the T4 GPU.
4. Starts `api.py` and opens a public `https://xxxx.trycloudflare.com` tunnel URL to paste into `VITE_API_BASE_URL` on Vercel or `.env`.

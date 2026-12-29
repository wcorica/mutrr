FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py cleanup_prompt.txt ./
COPY phone ./phone
ENV PYTHONDONTWRITEBYTECODE=1
USER 65534:65534
HEALTHCHECK --interval=15s --timeout=8s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=6)"]
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]

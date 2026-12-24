FROM python:3.12-slim

# --no-install-recommends leaves LibreOffice without fonts, so they're listed
# here: Liberation, Carlito and Caladea match Arial/Times/Courier, Calibri and
# Cambria letter for letter, and Noto covers other scripts. Without them
# layouts shift and Chinese or Japanese text vanishes from converted files.
# Tesseract's languages must match app/languages.py.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ghostscript \
    libreoffice-writer \
    libreoffice-calc \
    libreoffice-impress \
    qpdf \
    tesseract-ocr \
    tesseract-ocr-eng \
    tesseract-ocr-msa \
    tesseract-ocr-chi-sim \
    tesseract-ocr-chi-tra \
    tesseract-ocr-jpn \
    tesseract-ocr-kor \
    tesseract-ocr-tam \
    tesseract-ocr-ind \
    tesseract-ocr-ara \
    tesseract-ocr-hin \
    tesseract-ocr-tha \
    tesseract-ocr-vie \
    tesseract-ocr-fra \
    tesseract-ocr-deu \
    tesseract-ocr-spa \
    tesseract-ocr-por \
    tesseract-ocr-ita \
    fonts-liberation \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
    fonts-dejavu-core \
    fonts-noto-core \
    fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

EXPOSE 8000
# Render/Railway inject $PORT and expect the app to bind to it; default to
# 8000 for docker-compose / local `docker run` where it isn't set.
# --forwarded-allow-ips="*": on Render/Railway the platform's load balancer is
# the only way in and sits at a non-loopback address, so uvicorn must trust its
# X-Forwarded-For header or every visitor looks like the same client IP and
# shares ONE rate-limit bucket. Only safe because the container isn't reachable
# directly — don't expose this port publicly without such a proxy in front.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]

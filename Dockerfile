
FROM node:22-bookworm-slim

# Install Python, Tesseract OCR and OpenCV system libraries
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    tesseract-ocr \
    tesseract-ocr-eng \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create Python virtual environment
RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:$PATH"
ENV PYTHON_EXECUTABLE="/opt/venv/bin/python"
ENV TESSERACT_CMD="/usr/bin/tesseract"
ENV TESSDATA_PREFIX="/usr/share/tesseract-ocr/5/tessdata"

# Install Python dependencies
COPY python/requirements.txt /app/python/requirements.txt

RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/python/requirements.txt

# Install Node dependencies
WORKDIR /app/backend

COPY backend/package*.json ./

RUN npm install --omit=dev

# Copy backend and Python source
WORKDIR /app

COPY backend/ /app/backend/
COPY python/ /app/python/

WORKDIR /app/backend

EXPOSE 5000

CMD ["npm", "start"]

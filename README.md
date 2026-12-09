# Chitra Saathi

Chitra Saathi is a web application developed to help visually impaired students understand educational diagrams and images.

A lot of study material contains diagrams, flowcharts, labelled images and illustrations. These can be difficult to understand for students who cannot access visual information directly.

Chitra Saathi aims to make this content easier to access by extracting text from images, generating diagram explanations and converting them into speech.

## Features

- **Image Upload:** Upload JPG and PNG educational diagrams.
- **OCR:** Extract text and its location from images using Tesseract OCR.
- **Diagram Analysis:** Use AI vision models to generate descriptions of diagram components.
- **AI Chat:** Ask questions about an analyzed diagram.
- **Text Correction:** Correct extracted labels and diagram information.
- **Multilingual Support:** Translation support through Sarvam AI.
- **Text-to-Speech:** Convert explanations into audio using Sarvam Bulbul.
- **Voice Interaction:** Voice-based interaction to make the application easier to use.
- **Connectivity Support:** Designed with different internet connectivity conditions in mind.

## How It Works

1. The user uploads a diagram through the frontend.
2. The image is sent to the Node.js backend.
3. Multer handles the uploaded image.
4. The backend sends the image to a Python processing worker.
5. OpenCV and Tesseract OCR process the image and extract text.
6. The extracted information and original image are passed to the configured vision model.
7. The backend validates the generated analysis.
8. The explanation can be translated using Sarvam AI.
9. Sarvam Bulbul generates speech from the text.
10. The user can access the explanation through text and audio.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js, Vite |
| Backend | Node.js, Express.js |
| Image Upload | Multer |
| OCR | Python, Tesseract, Pytesseract |
| Image Processing | OpenCV, Pillow, NumPy |
| Data Validation | Pydantic |
| AI Vision | Google Gemini, Groq |
| AI Chat | Groq |
| Translation | Sarvam AI |
| Text-to-Speech | Sarvam Bulbul |
| Voice Interaction | Web Speech APIs |
| Deployment | Vercel, Render |
| Version Control | Git, GitHub |

## Project Structure

```text
Chitra-Saathi/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── audio/
│   │   └── ...
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
│
├── backend/
│   ├── controllers/
│   ├── routes/
│   ├── services/
│   ├── server.js
│   ├── vision.js
│   ├── chat.js
│   └── package.json
│
├── python/
│   ├── preprocess.py
│   ├── requirements.txt
│   └── ...
│
└── README.md
```

## Getting Started

### Prerequisites

Install the following before running the project:

- Node.js
- npm
- Python 3
- Tesseract OCR
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/KANISHK-PATIL/Chitra-Saathi.git
cd Chitra-Saathi
```

### 2. Install Backend Dependencies

```bash
cd backend
npm install
```

### 3. Install Python Dependencies

From the project root:

```bash
python -m venv python/.venv
```

Activate the virtual environment.

**Windows:**

```bash
python/.venv/Scripts/activate
```

**Linux/macOS:**

```bash
source python/.venv/bin/activate
```

Install dependencies:

```bash
pip install -r python/requirements.txt
```

Make sure Tesseract OCR is installed separately and available through your system PATH.

### 4. Configure Environment Variables

Create a `.env` file inside the `backend` directory.

```env
PORT=5000

CLIENT_URL=http://localhost:5173

GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key
SARVAM_API_KEY=your_sarvam_api_key

VISION_PROVIDER=gemini
```

For Groq vision analysis, set:

```env
VISION_PROVIDER=groq
```

Keep API keys private. Never commit the `.env` file to GitHub.

### 5. Start the Backend

From the project root:

```bash
cd backend
npm start
```

The backend uses the `PORT` environment variable. Its default port is `3001` if no port is configured.

### 6. Start the Frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL provided by Vite, usually:

```text
http://localhost:5173
```

## API Endpoints

The following endpoints are defined in the backend:

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Checks backend status |
| POST | `/analyze` | Uploads and analyzes a diagram |
| POST | `/export` | Exports diagram analysis as a text file |
| POST | `/correct` | Applies corrections to diagram analysis |
| POST | `/chat` | Answers questions about a diagram |
| POST | `/api/audio/speak` | Generates speech using Sarvam AI |
| POST | `/api/translation/` | Handles translation requests |

### Image Analysis

`POST /analyze`

Accepts a multipart form-data request with an image field named `image`.

Supported formats:
- JPG
- JPEG
- PNG

Example:

```bash
curl -X POST \
  -F "image=@diagram.png" \
  http://localhost:5000/analyze
```

### Health Check

`GET /api/health`

Example response:

```json
{
  "success": true,
  "message": "Chitra Saathi backend is running!"
}
```

## AI and Language Services

### Vision Analysis

The backend supports two vision providers:

- Google Gemini
- Groq

Gemini is the default provider. Groq can be selected through the `VISION_PROVIDER` environment variable.

### Translation

Sarvam AI is used for translating explanations into supported Indian languages.

### Speech Generation

Sarvam Bulbul is used to generate audio.

Supported language codes in the current TTS service:

- `en-IN` — English
- `hi-IN` — Hindi
- `mr-IN` — Marathi

The audio endpoint accepts text, language and speech pace.

## Deployment

The project uses separate hosting for the frontend and backend.

| Part | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render |

### Backend

The backend is hosted on Render.

Backend URL:

https://chitra-saathi-backend.onrender.com

Health check:

https://chitra-saathi-backend.onrender.com/api/health

### Frontend

The frontend can be deployed on Vercel using:

- Framework: Vite
- Root Directory: `frontend`
- Build Command: `npm run build`
- Output Directory: `dist`

Configure the frontend environment variable:

```env
VITE_API_URL=https://chitra-saathi-backend.onrender.com
```

The frontend must use the deployed backend URL for production API requests.

The backend also requires Python dependencies and the Tesseract OCR executable to be available in its hosting environment.

## Security

- API keys are stored in environment variables.
- Uploaded files are restricted to supported image formats.
- Upload size limits are configured on the backend.
- Helmet is used for HTTP security headers.
- CORS is configured for the frontend origin.
- Uploaded image data is processed by the backend.

## Future Improvements

- Improved recognition of complex diagrams.
- Better identification of diagram components and their relationships.
- More interactive voice-based navigation.
- Support for additional Indian languages.
- Better handling of low-connectivity environments.
- More detailed explanations for educational diagrams.

## Contributors

Developed as a project to make educational content more accessible for visually impaired students.

Contributions and suggestions are welcome.

## License

No open-source license has been specified yet.


import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import Navbar from '../components/Navbar';
import './Upload.css';

function Upload({ theme, toggleTheme }) {
  const fileInputRef = useRef(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const MAX_FILE_SIZE = 10 * 1024 * 1024;

  const handleFile = (file) => {
    setError('');

    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError('Image size must be less than 10 MB.');
      return;
    }

    if (preview) {
      URL.revokeObjectURL(preview);
    }

    setSelectedFile(file);
    setPreview(URL.createObjectURL(file));
  };

  const handleFileChange = (event) => {
    handleFile(event.target.files[0]);
    event.target.value = '';
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);

    const file = event.dataTransfer.files[0];
    handleFile(file);
  };

  const handleRemove = () => {
    if (preview) {
      URL.revokeObjectURL(preview);
    }

    setSelectedFile(null);
    setPreview('');
    setError('');
  };

  const formatFileSize = (bytes) => {
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="upload-page">
      <Navbar theme={theme} toggleTheme={toggleTheme} />

      <main className="upload-content">

        {/* PAGE INTRO */}
        <section className="upload-header">
          <p className="eyebrow">
            YOUR LEARNING JOURNEY STARTS HERE
          </p>

          <h1>
            Let's make this diagram
            <em> understandable.</em>
          </h1>

          <p className="upload-subtitle">
            Upload a textbook diagram and let Chitra-Saathi
            help you explore, understand, and learn every detail.
          </p>
        </section>

        {/* UPLOAD AREA */}
        <section className="upload-section">

          {!selectedFile ? (
            <div
              className={`upload-placeholder ${isDragging ? 'drag-active' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <div className="upload-icon">↑</div>

              <h2>Upload your diagram</h2>

              <p>
                Drag and drop your image here, or browse files
              </p>

              <button
                type="button"
                className="browse-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Browse Files
              </button>

              <p className="upload-formats">
                Supported: JPG, PNG, WEBP · Maximum size: 10 MB
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleFileChange}
              />
            </div>
          ) : (
            <div className="image-preview-card">
              <div className="preview-heading">
                <h2>Your selected diagram</h2>

                <button
                  type="button"
                  className="remove-button"
                  onClick={handleRemove}
                >
                  Remove image
                </button>
              </div>

              <div className="preview-image-container">
                <img
                  src={preview}
                  alt="Selected diagram preview"
                  className="preview-image"
                />
              </div>

              <div className="file-details">
                <div>
                  <p className="file-name">{selectedFile.name}</p>
                  <p className="file-size">
                    {formatFileSize(selectedFile.size)}
                  </p>
                </div>

                <button
                  type="button"
                  className="change-button"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Change image
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleFileChange}
              />
            </div>
          )}

          {error && (
            <p className="upload-error" role="alert">
              {error}
            </p>
          )}

          {selectedFile && (
            <button
              type="button"
              className="continue-button"
              onClick={() => {
                setError('Your image is ready for the next step!');
              }}
            >
              Continue to Explore Diagram →
            </button>
          )}

        </section>

        {/* BACK TO HOME */}
        <div className="upload-back">
          <Link to="/">← Back to Home</Link>
        </div>

      </main>
    </div>
  );
}

export default Upload;

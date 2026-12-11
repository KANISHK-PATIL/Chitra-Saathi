
import './Explore.css';

import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';

import Navbar from '../components/Navbar';
import DiagramExplorer from '../exploration/components/DiagramExplorer';
import DiagramChat from '../exploration/components/DiagramChat';
import VoiceLearningBar from '../exploration/components/VoiceLearningBar';

export default function Explore({ theme, toggleTheme }) {
  const location = useLocation();

  const imageFile = location.state?.imageFile || null;
  const imagePreview = location.state?.imagePreview || '';

  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!imageFile) {
      setError('No image received. Please upload a diagram first.');
      setAnalysis(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let active = true;

    const analyzeImage = async () => {
      setLoading(true);
      setError('');
      setAnalysis(null);

      try {
        const formData = new FormData();
        formData.append('image', imageFile, imageFile.name);

        // Use Render backend in production.
        // Use Vite proxy during local development.
        const API_URL = import.meta.env.VITE_API_URL;

        const API_ENDPOINT = API_URL
          ? `${API_URL.replace(/\/$/, '')}/analyze`
          : '/analyze';

        const response = await fetch(API_ENDPOINT, {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });

        // Read response as text first to handle HTML errors safely.
        const responseText = await response.text();

        let result;

        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error(
            `Backend returned an invalid response (${response.status}). Check your API URL and backend deployment.`
          );
        }

        if (!response.ok) {
          throw new Error(
            result.error ||
            result.message ||
            `Diagram analysis failed (${response.status}).`
          );
        }

        if (!Array.isArray(result.components)) {
          throw new Error(
            'Invalid analysis response from backend.'
          );
        }

        if (active) {
          setAnalysis(result);
        }

      } catch (err) {
        if (err.name !== 'AbortError' && active) {
          console.error('Diagram analysis error:', err);

          setError(
            err.message || 'Unable to analyze this image.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    analyzeImage();

    return () => {
      active = false;
      controller.abort();
    };

  }, [imageFile]);

  const explorerDiagram = analysis
    ? {
        title: analysis.diagram?.title || 'Untitled Diagram',

        components: analysis.components.map((component) => ({
          id: component.id,
          name: component.name,

          description:
            component.description || 'No description available.',

          detailedDescription: [
            component.description,
            component.position?.description
              ? `Position: ${component.position.description}`
              : '',
          ]
            .filter(Boolean)
            .join(' '),

          relatedComponents: [],
          needsReview: component.needs_review,
        })),
      }
    : null;

  return (
    <div className="explore-page">

      <Navbar
        theme={theme}
        toggleTheme={toggleTheme}
      />

      <main style={{ padding: '30px' }}>

        <h1>Explore Your Diagram</h1>

        {imagePreview && (
          <div style={{ marginBottom: '24px' }}>

            <h3>Uploaded Image</h3>

            <img
              src={imagePreview}
              alt="Uploaded diagram"
              style={{
                maxWidth: '400px',
                width: '100%',
                borderRadius: '12px',
              }}
            />

          </div>
        )}

        {loading && (
          <p role="status">
            Analyzing your diagram with OCR and AI Vision...
          </p>
        )}

        {error && (
          <div role="alert">

            <p>{error}</p>

            <Link to="/upload">
              Upload again
            </Link>

          </div>
        )}

        {analysis && (
          <>

            <section>

              <h2>
                {analysis.diagram?.title || 'Diagram Analysis'}
              </h2>

              <p>
                {analysis.diagram?.overview}
              </p>

              <p>
                {analysis.components.length} components identified
              </p>

            </section>

            {analysis.components.length === 0 && analysis.labels?.length > 0 && (
              <section>
                <h2>Recognised text labels</h2>
                <p>
                  AI vision found no components. These text labels were read by
                  OCR and may be incomplete or inaccurate.
                </p>
                <ul>
                  {analysis.labels.slice(0, 20).map((label) => (
                    <li key={label.id}>
                      {label.text}
                      {label.ocr_confidence != null
                        ? ` (confidence ${Math.round(label.ocr_confidence)}%)`
                        : ''}
                    </li>
                  ))}
                </ul>
              </section>
            )}


            {analysis.warnings?.length > 0 && (
              <section role="status">
                <h2>Please review</h2>
                <p>Descriptions come from OCR and AI and are not verified.</p>
                <ul>
                  {analysis.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </section>
            )}

            <DiagramExplorer diagram={explorerDiagram} />
            <VoiceLearningBar analysis={analysis} diagram={explorerDiagram} />
            <DiagramChat analysis={analysis} />

          </>
        )}

        <p style={{ marginTop: '24px' }}>
          <Link to="/upload">
            Upload another diagram
          </Link>
        </p>

      </main>

    </div>
  );
}

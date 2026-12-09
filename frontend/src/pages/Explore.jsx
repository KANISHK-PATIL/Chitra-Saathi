
import './Explore.css';

import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';

import Navbar from '../components/Navbar';
import DiagramExplorer from '../exploration/components/DiagramExplorer';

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

        const response = await fetch('/analyze', {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ||
            result.message ||
            'Diagram analysis failed.'
          );
        }

        if (!Array.isArray(result.components)) {
          throw new Error('Invalid analysis response from backend.');
        }

        if (active) {
          setAnalysis(result);
        }
      } catch (err) {
        if (err.name !== 'AbortError' && active) {
          console.error('Diagram analysis error:', err);
          setError(err.message || 'Unable to analyze this image.');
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
      <Navbar theme={theme} toggleTheme={toggleTheme} />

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
            <Link to="/upload">Upload again</Link>
          </div>
        )}

        {analysis && (
          <>
            <section>
              <h2>
                {analysis.diagram?.title || 'Diagram Analysis'}
              </h2>

              <p>{analysis.diagram?.overview}</p>

              <p>
                {analysis.components.length} components identified
              </p>
            </section>

            {analysis.warnings?.length > 0 && (
              <details>
                <summary>Analysis warnings</summary>

                <ul>
                  {analysis.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </details>
            )}

            <DiagramExplorer diagram={explorerDiagram} />
          </>
        )}

        <p style={{ marginTop: '24px' }}>
          <Link to="/upload">Upload another diagram</Link>
        </p>
      </main>
    </div>
  );
}


import './Home.css'
import heroImage from '../assets/hero.png'
import Navbar from "../components/Navbar";
import { Link } from 'react-router-dom';


function FeatureVisual({ type }) {
  return (
    <div className={`feature-visual feature-visual-${type}`}>

      {type === 'ocr' && (
        <div className="ocr-illustration">
          <span>dendrite</span>
          <div className="ocr-line" />
          <span>nucleus</span>
          <span>axon</span>
        </div>
      )}

      {type === 'diagram' && (
        <svg viewBox="0 0 300 150" className="visual-svg">
          <g stroke="#C58A9E" strokeWidth="2.5" fill="none">
            <path d="M55 75 L150 25 L245 75 L150 125 Z" />
          </g>
          <circle cx="55" cy="75" r="9" fill="#542034" />
          <circle cx="150" cy="25" r="9" fill="#91415F" />
          <circle cx="245" cy="75" r="9" fill="#542034" />
          <circle cx="150" cy="125" r="9" fill="#C58A9E" />
        </svg>
      )}

      {type === 'voice' && (
        <div className="voice-illustration">
          {[22, 38, 58, 75, 48, 65, 35, 52, 28].map((height, i) => (
            <span key={i} style={{ height: `${height}px` }} />
          ))}
        </div>
      )}

      {type === 'sequence' && (
        <div className="sequence-illustration">
          {['01', '02', '03'].map((number, i) => (
            <div className="sequence-item" key={number}>
              <span>{number}</span>
              {i !== 2 && <div className="sequence-line" />}
            </div>
          ))}
        </div>
      )}

      {type === 'exploration' && (
        <div className="exploration-illustration">
          {[1, 2, 3, 4].map((number) => (
            <span
              key={number}
              className={number === 2 ? 'active' : ''}
            >
              {number}
            </span>
          ))}
        </div>
      )}

      {type === 'document' && (
        <div className="document-illustration">
          <svg viewBox="0 0 80 100">
            <path
              d="M15 5 H48 L68 25 V95 H15 Z"
              fill="white"
              stroke="#542034"
              strokeWidth="2"
            />
            <path
              d="M48 5 V25 H68"
              fill="none"
              stroke="#542034"
              strokeWidth="2"
            />
            <path d="M25 43 H57 M25 55 H57 M25 67 H48"
              stroke="#C58A9E"
              strokeWidth="3"
            />
          </svg>
        </div>
      )}

    </div>
  )
}


function Home({ theme, toggleTheme }) {
  const principles = [
    {
      number: '01',
      title: 'Accessibility First',
      description:
        'Learning should be accessible to everyone. We aim to make visual information easier to understand through multiple ways of experiencing content.',
    },
    {
      number: '02',
      title: 'Clarity Over Complexity',
      description:
        'Complex diagrams can feel overwhelming. We break visual information into understandable parts so learners can focus on what matters.',
    },
    {
      number: '03',
      title: 'Learn at Your Pace',
      description:
        'Everyone learns differently. Explore concepts at your own speed, revisit explanations and build understanding one step at a time.',
    },
    {
      number: '04',
      title: 'Independent Exploration',
      description:
        'Encourage curiosity and confidence by giving learners the opportunity to explore diagrams and discover how their components connect.',
    },
  ]

  
    
    const features = [
    {
        number: '01',
        title: 'Intelligent OCR',
        description: 'Text that belongs to the diagram - not the page noise.',
        tag: 'TEXT RECOGNITION',
        visual: 'ocr',
    },
    {
        number: '02',
        title: 'Diagram Understanding',
        description: 'Components become a connected mental model.',
        tag: 'VISUAL ANALYSIS',
        visual: 'diagram',
    },
    {
        number: '03',
        title: 'Natural Voice Guide',
        description: 'Ask follow up questions in your own words.',
        tag: 'VOICE ASSISTANCE',
        visual: 'voice',
    },
    {
        number: '04',
        title: 'Sequential Audio',
        description: 'Move through complex ideas in a logical order.',
        tag: 'AUDIO LEARNING',
        visual: 'sequence',
    },
    {
        number: '05',
        title: 'Component Exploration',
        description: 'Navigate individual components and understand their relationships.',
        tag: 'INTERACTIVE LEARNING',
        visual: 'exploration',
    },
    {
        number: '06',
        title: 'Accessible Exports',
        description: 'Keep useful learning material in accessible formats for future reference.',
        tag: 'ACCESSIBILITY',
        visual: 'document',
    },
    ]



  const steps = [
    {
      number: '01',
      title: 'Upload',
      description:
        'Start by uploading the diagram or visual material you want to understand.',
    },
    {
      number: '02',
      title: 'Understand',
      description:
        'Let intelligent text recognition and diagram analysis help make sense of the content.',
    },
    {
      number: '03',
      title: 'Explore',
      description:
        'Navigate individual components and discover how different parts connect.',
    },
    {
      number: '04',
      title: 'Listen',
      description:
        'Experience explanations through audio and learn in a way that works for you.',
    },
  ]

  return (
    <div className="home-page">

      {/* NAVBAR */}
      <Navbar theme={theme} toggleTheme={toggleTheme} />

      <main>

        {/* HERO */}
        <section className="hero">
          <div className="hero-content">
            <p className="eyebrow">LEARNING, MADE ACCESSIBLE</p>

            <h1>
              Every diagram has a story.
              <span>Let's explore it together.</span>
            </h1>

            <p className="hero-description">
              Understanding a complex diagram shouldn't be a challenge.
              Chitra-Saathi brings together intelligent text recognition,
              interactive exploration and audio explanations to make
              visual learning more accessible.
            </p>

            <Link to="/upload" className="primary-btn">
                Explore a Diagram <span>↗</span>
            </Link>

            
          </div>

          <div className="hero-visual">
            <img
              src={heroImage}
              alt="Visual representation of layered diagram exploration"
            />
          </div>
        </section>

        {/* FOUNDATION */}
        <section className="foundation" id="foundation">
          <p className="eyebrow">THE THINKING BEHIND CHITRA-SAATHI</p>

          <h2>
            Built around people.
            <em> Designed for understanding.</em>
          </h2>

          

          
            <div className="principle-grid">
            {principles.map((item, index) => (
                <article className="principle-card" key={item.number}>

                <div className="principle-marker">
                    <span className="principle-number">{item.number}</span>

                    <div className="principle-icon">
                    {index === 0 && (
                        <svg viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v10M7 12h10" />
                        <circle cx="12" cy="12" r="3" />
                        </svg>
                    )}

                    {index === 1 && (
                        <svg viewBox="0 0 24 24">
                        <path d="m12 3 9 5-9 5-9-5 9-5Z" />
                        <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
                        </svg>
                    )}

                    {index === 2 && (
                        <svg viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l4 2" />
                        </svg>
                    )}

                    {index === 3 && (
                        <svg viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9" />
                        <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
                        </svg>
                    )}
                    </div>
                </div>

                <h3>{item.title}</h3>
                <p>{item.description}</p>

                </article>
            ))}
            </div>

        </section>

        {/* FEATURES */}
        <section className="features" id="features">
          <p className="eyebrow">A CLOSER LOOK</p>

          <h2>
            Everything you need to
            <em> understand more.</em>
          </h2>

          <p className="section-intro">
            From recognising information to exploring it through
            different learning experiences, Chitra-Saathi brings
            the journey together in one place.
          </p>

          <div className="feature-grid">
            {features.map((item) => (
              <article className="feature-card" key={item.number}>
                <FeatureVisual type={item.visual} />

                <div className="feature-card-top">
                  <span className="card-number">{item.number}</span>
                  <span className="feature-tag">{item.tag}</span>
                </div>

                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <span className="feature-arrow">↗</span>
              </article>
            ))}
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section className="how-it-works" id="how-it-works">
          <p className="eyebrow">SIMPLE BY DESIGN</p>

          <h2>
            From looking at a diagram
            <em> to understanding it.</em>
          </h2>

          <p className="section-intro">
            A guided learning journey that takes you from an uploaded
            image to a clearer understanding of its contents.
          </p>

          <div className="steps">
            {steps.map((step) => (
              <article className="step" key={step.number}>
                <span className="step-number">{step.number}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </section>

        

      </main>

      
        {/* FOOTER */}
        <footer className="footer">
        <div className="footer-main">

            <div className="footer-brand">
            <div className="brand">
                chitra<span>saathi.</span>
            </div>
            <p>
                Making visual learning more accessible,
                one diagram at a time.
            </p>
            </div>

            <div className="footer-column">
            <h4>PRODUCT</h4>
            <a href="#how-it-works">How it works</a>
            <a href="#features">Features</a>
            <a href="#try-diagram">Try a diagram</a>
            </div>

            <div className="footer-column">
            <h4>CONNECT</h4>
            <a href="#contact">Contact</a>
            <a href="https://github.com/KANISHK-PATIL/Chitra-Saathi">GitHub</a>
            <a href="#accessibility">Accessibility statement</a>
            </div>

            <div className="footer-bottom">
            <p>Chitra Saathi 2026</p>
            <p>Designed for every learner.</p>
            <p>Made by Kanishk, Riya and Khudaija</p>
            </div>

        </div>
        </footer>


    </div>
  )
}


export default Home

import { useEffect, useRef, useState } from 'react';
import { pelicanPreviewDocument } from '../lib/pelican-preview.js';

// Browser verification (Chrome with web security enabled): opaque origin,
// parent DOM/cookie/storage denied, connect-src blocked, animation running.
function SampleFrame({ source, format, ...props }) {
  const [loadedSource, setLoadedSource] = useState(null);
  const ready = loadedSource?.source === source && loadedSource?.format === format;
  return <iframe {...props} sandbox="allow-scripts" referrerPolicy="no-referrer"
    data-ready={ready} onLoad={() => setLoadedSource({ source, format })}
    srcDoc={pelicanPreviewDocument(source, format)} />;
}

export default function PelicanPreview({ source, title, format = 'html', display = 'responsive' }) {
  const host = useRef(null);
  const [visible, setVisible] = useState(false);
  const [scale, setScale] = useState(1);
  const canvasHeight = format === 'svg' ? 720 : 540;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '100px' });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (display !== 'fit') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.min(width / 960, height / canvasHeight));
    });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, [display, canvasHeight]);
  const sized = display === 'fit' || display === 'actual';
  const zoom = display === 'actual' ? 1 : scale;
  return <div ref={host} className={`pelican-live-frame${sized ? ' is-sized' : ''}${display === 'actual' ? ' is-actual' : ''}`}>
    <div className="pelican-frame-canvas" style={sized ? { width: 960 * zoom, height: canvasHeight * zoom } : undefined}>
      {visible && <SampleFrame title={title} source={source} format={format} tabIndex={display === 'thumbnail' ? -1 : undefined} style={sized ? { width: 960, height: canvasHeight, transform: `scale(${zoom})`, transformOrigin: 'top left' } : undefined} />}
    </div>
  </div>;
}

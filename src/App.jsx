import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Section, SliderRow, SelectRow, Swatch, AddSwatch, Segmented } from './components/Panel.jsx';
import { renderPipeline } from './lib/pipeline.js';
import { buildPersonMask, loadSegmenter } from './lib/segment.js';
import { enhanceImage } from './lib/enhance.js';
import { renderBrandedAsset } from './lib/branded.js';
import { TEMPLATES, getTemplate } from './templates/index.js';
import { ALGORITHMS } from './lib/dither.js';

const PREVIEW_MAX = 900;

const DEFAULTS = {
  algorithm: 'atkinson',
  pixelSize: 1,
  intensity: 1,
  hue: 0,
  saturation: 1,
  brightness: 1,
  contrast: 1.05,
  gamma: 1,
  removeBg: true,
  threshold: 0.5,
  softness: 0.15,
  feather: 2,
  bgColor: '#E9E3DD',
  palette: [
    { color: '#1D1916', enabled: true },
    { color: '#74191A', enabled: true },
    { color: '#E9E3DD', enabled: true },
    { color: '#FFD230', enabled: true },
  ],
};

const ALGO_OPTIONS = ALGORITHMS.map((a) => ({
  value: a.id,
  label: a.id === 'atkinson' ? 'Atkinson (default)' : a.label,
}));

export default function App() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [image, setImage] = useState(null); // ImageBitmap
  const [fileName, setFileName] = useState('');
  const [mask, setMask] = useState(null); // canvas
  const [maskStatus, setMaskStatus] = useState('idle'); // idle|loading|ready|error
  const [enhancing, setEnhancing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMode, setExportMode] = useState('headshot'); // 'headshot' | template id
  const [fieldValues, setFieldValues] = useState({}); // template field id → value

  const canvasRef = useRef(null);
  const rafRef = useRef(0);
  const fileInputRef = useRef(null);

  const set = useCallback((key, value) => setSettings((s) => ({ ...s, [key]: value })), []);
  const setPalette = useCallback(
    (i, patch) =>
      setSettings((s) => ({
        ...s,
        palette: s.palette.map((p, j) => (j === i ? { ...p, ...patch } : p)),
      })),
    []
  );

  // Warm up the segmentation model in the background
  useEffect(() => {
    loadSegmenter().catch(() => {});
  }, []);

  // ---------- upload ----------
  const handleFile = useCallback(async (file) => {
    if (!file || !/image\/(png|jpe?g)/.test(file.type)) return;
    const bitmap = await createImageBitmap(file);
    setFileName(file.name.replace(/\.(png|jpe?g)$/i, ''));
    setMask(null);

    // 1. automatic enhancement pass (upscale ≥1200px, denoise, sharpen)
    setEnhancing(true);
    let source = bitmap;
    try {
      const enhanced = await enhanceImage(bitmap);
      source = await createImageBitmap(enhanced);
    } catch (err) {
      console.error('Enhancement failed, using original:', err);
    } finally {
      setEnhancing(false);
    }
    setImage(source);

    // 2. background mask from the enhanced image (better edges)
    setMaskStatus('loading');
    try {
      const m = await buildPersonMask(source);
      setMask(m);
      setMaskStatus('ready');
    } catch (err) {
      console.error('Background removal failed:', err);
      setMaskStatus('error');
    }
  }, []);

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      setDragOver(false);
      handleFile(e.dataTransfer.files?.[0]);
    },
    [handleFile]
  );

  // ---------- live preview ----------
  const template = exportMode === 'headshot' ? null : getTemplate(exportMode);

  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(async () => {
      // Branded preview renders at full retina export resolution, so
      // what you see is pixel-identical to the exported file.
      const result = template
        ? await renderBrandedAsset(template, { image, mask, settings, fields: fieldValues, forExport: true })
        : renderPipeline(image, mask, settings, PREVIEW_MAX, settings.pixelSize);
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = result.width;
      canvas.height = result.height;
      canvas.getContext('2d').drawImage(result, 0, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
    };
  }, [image, mask, settings, template, fieldValues]);

  // ---------- export ----------
  const doExport = useCallback(
    async (type) => {
      if (!image || exporting) return;
      setExporting(true);
      await new Promise((r) => setTimeout(r, 30)); // let UI paint
      try {
        let result;
        let baseName;
        if (template) {
          result = await renderBrandedAsset(template, {
            image, mask, settings, fields: fieldValues, forExport: true,
          });
          const first = (fieldValues[template.fields[0]?.id] || '').trim();
          const slug = first.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          baseName = `${slug || fileName || 'headshot'}-${template.id}`;
        } else {
          const full = Math.max(image.width, image.height);
          const previewScale = Math.min(1, PREVIEW_MAX / full);
          const px = Math.max(0.5, settings.pixelSize / previewScale);
          result = renderPipeline(image, mask, settings, full, px);
          baseName = `${fileName || 'headshot'}-dithered`;
        }
        const mime = type === 'jpg' ? 'image/jpeg' : 'image/png';
        const blob = await new Promise((resolve) => result.toBlob(resolve, mime, 0.92));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${baseName}.${type}`;
        a.click();
        URL.revokeObjectURL(url);
      } finally {
        setExporting(false);
      }
    },
    [image, mask, settings, fileName, exporting, template, fieldValues]
  );

  const addColor = (color) =>
    setSettings((s) => ({
      ...s,
      palette: [...s.palette, { color, enabled: true }],
    }));
  const updateLastColor = (color) =>
    setSettings((s) => ({
      ...s,
      palette: s.palette.map((p, j) => (j === s.palette.length - 1 ? { ...p, color } : p)),
    }));
  const removeColor = (i) =>
    setSettings((s) => ({ ...s, palette: s.palette.filter((_, j) => j !== i) }));

  return (
    <div className="app">
      {/* ---------- control panel ---------- */}
      <aside className="panel">
        <Section title="Dither">
          <SelectRow
            ariaLabel="Dithering algorithm"
            value={settings.algorithm}
            options={ALGO_OPTIONS}
            onChange={(v) => set('algorithm', v)}
          />
          <SliderRow label="Pixel size" value={settings.pixelSize} min={1} max={12} step={1} decimals={0}
            onChange={(v) => set('pixelSize', v)} />
          <SliderRow label="Intensity" value={settings.intensity} min={0} max={1} step={0.05}
            onChange={(v) => set('intensity', v)} />
        </Section>

        <Section title="Palette">
          <div className="swatch-row">
            {settings.palette.map((p, i) => (
              <Swatch
                key={i}
                color={p.color}
                removable={settings.palette.length > 1}
                onColor={(c) => setPalette(i, { color: c })}
                onRemove={() => removeColor(i)}
                ariaLabel={`Palette color ${p.color}`}
              />
            ))}
            <AddSwatch onAdd={addColor} onUpdateLast={updateLastColor} />
          </div>
        </Section>

        <Section title="Image">
          <SliderRow label="Hue" value={settings.hue} min={-180} max={180} step={1} decimals={0}
            onChange={(v) => set('hue', v)} />
          <SliderRow label="Saturation" value={settings.saturation} min={0} max={2} step={0.02}
            onChange={(v) => set('saturation', v)} />
          <SliderRow label="Brightness" value={settings.brightness} min={0.3} max={2} step={0.02}
            onChange={(v) => set('brightness', v)} />
          <SliderRow label="Contrast" value={settings.contrast} min={0.3} max={2} step={0.02}
            onChange={(v) => set('contrast', v)} />
          <SliderRow label="Gamma" value={settings.gamma} min={0.4} max={2.5} step={0.02}
            onChange={(v) => set('gamma', v)} />
        </Section>

        <Section title="Background">
          <div className="row-group">
            <div className="row row-toggle">
              <span className="row-label">
                Remove
                {maskStatus === 'loading' && <em> · detecting…</em>}
                {maskStatus === 'error' && <em> · offline</em>}
              </span>
              <Segmented ariaLabel="Remove background" value={settings.removeBg} onChange={(v) => set('removeBg', v)} />
            </div>
            <Swatch color={settings.bgColor} onColor={(c) => set('bgColor', c)} ariaLabel="Background color" />
          </div>
          <SliderRow label="Threshold" value={settings.threshold} min={0.05} max={0.95} step={0.01}
            onChange={(v) => set('threshold', v)} />
          <SliderRow label="Softness" value={settings.softness} min={0.01} max={0.5} step={0.01}
            onChange={(v) => set('softness', v)} />
          <SliderRow label="Feather" value={settings.feather} min={0} max={12} step={0.5}
            onChange={(v) => set('feather', v)} />
        </Section>

        <Section title="Export">
          <SelectRow
            ariaLabel="Export type"
            value={exportMode}
            options={[
              { value: 'headshot', label: 'Headshot only' },
              ...TEMPLATES.map((t) => ({ value: t.id, label: t.label })),
            ]}
            onChange={setExportMode}
          />
          {template && template.fields.map((f) => (
            <div className="row row-input" key={f.id}>
              <span className="row-label">{f.label}</span>
              <input
                type="text"
                aria-label={f.label}
                placeholder={f.placeholder}
                value={fieldValues[f.id] || ''}
                onChange={(e) => setFieldValues((v) => ({ ...v, [f.id]: e.target.value }))}
              />
            </div>
          ))}
        </Section>

        <button
          type="button"
          className="export-primary"
          disabled={!image || exporting}
          onClick={() => doExport('png')}
        >
          {exporting ? 'Exporting…' : 'Export'}
        </button>
      </aside>

      {/* ---------- stage ---------- */}
      <main
        className="stage"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {image ? (
          <div
            className="preview-box"
            style={(() => {
              // Adapt the plate to the asset's aspect ratio, up to 90vh
              const arW = template ? template.width : image.width;
              const arH = template ? template.height : image.height;
              const r = (arH / arW).toFixed(4);
              // Fully visible at all times: bounded by viewport height
              // and available width, each with a 16px safe area
              return {
                aspectRatio: `${arW} / ${arH}`,
                height: `min(calc(100vh - 32px), calc((100vw - 328px) * ${r}))`,
              };
            })()}
          >
            <canvas
              ref={canvasRef}
              className={`preview ${template ? 'preview-smooth' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              title="Click to replace image"
            />
          </div>
        ) : (
          <button type="button" className={`dropzone ${dragOver ? 'drag' : ''}`} onClick={() => fileInputRef.current?.click()} disabled={enhancing}>
            <strong>{enhancing ? 'Enhancing image…' : 'Drop image here'}</strong>
            <span>{enhancing ? 'upscaling, denoising, sharpening' : 'or click to browse — JPG/PNG'}</span>
          </button>
        )}
        {enhancing && image && <span className="status-pill">Enhancing image…</span>}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ''; }}
        />
      </main>

      <footer className="credits">
        <span className="credits-version">v0.1</span>
        <span className="credits-app">Span dithering app</span>
        <span className="credits-by">
          by{' '}
          <a href="https://x.com/DamienDacosta" target="_blank" rel="noreferrer">
            Damien
          </a>
        </span>
      </footer>
    </div>
  );
}

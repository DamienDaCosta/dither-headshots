import React, { useRef, useState } from 'react';
import { ChevronDown, Plus } from './icons.jsx';

/** Collapsible titled section, per the Figma panel design. */
export function Section({ title, children }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="section">
      <button type="button" className="section-head" onClick={() => setOpen(!open)}>
        <span>{title}</span>
        <ChevronDown className={`chev ${open ? '' : 'chev-closed'}`} />
      </button>
      {open && <div className="section-body">{children}</div>}
    </div>
  );
}

const fmt = (v, decimals) =>
  decimals === 0 ? String(Math.round(v))
  : decimals === 1 ? String(parseFloat(v.toFixed(1))) // trim: 3 not 3.0, but 3.5
  : v.toFixed(decimals);

/**
 * Slider row: the whole 32px row is the track; a translucent fill shows
 * the value. Drag anywhere on the row to set the value.
 */
export function SliderRow({ label, value, min, max, step = 0.01, decimals = 2, onChange }) {
  const rowRef = useRef(null);

  const setFromPointer = (clientX) => {
    const rect = rowRef.current.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    let v = min + t * (max - min);
    v = Math.round(v / step) * step;
    onChange(Math.min(max, Math.max(min, v)));
  };

  const onPointerDown = (e) => {
    e.preventDefault();
    rowRef.current.setPointerCapture(e.pointerId);
    setFromPointer(e.clientX);
  };
  const onPointerMove = (e) => {
    if (rowRef.current.hasPointerCapture?.(e.pointerId)) setFromPointer(e.clientX);
  };

  const onKeyDown = (e) => {
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
    if (!delta) return;
    e.preventDefault();
    onChange(Math.min(max, Math.max(min, value + delta)));
  };

  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div
      ref={rowRef}
      className="row row-slider"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
    >
      <div className="row-fill" style={{ width: `${pct}%` }} />
      <span className="row-label">{label}</span>
      <span className="row-value">{fmt(value, decimals)}</span>
    </div>
  );
}

/** Select row styled like the design, backed by a native <select>. */
export function SelectRow({ value, options, onChange, ariaLabel }) {
  const current = options.find((o) => o.value === value);
  return (
    <div className="row row-select">
      <span className="row-label">{current?.label ?? value}</span>
      <ChevronDown className="chev" />
      <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

/**
 * Color swatch backed by a label-wrapped native color input, so the
 * picker opens reliably on click (no programmatic .click() needed).
 * Updates live while picking; hover shows a remove button.
 */
export function Swatch({ color, removable = false, onColor, onRemove, ariaLabel }) {
  return (
    <span className="swatch">
      <label className="swatch-face" title="Click to change color" style={{ background: color }}>
        <input
          type="color"
          value={color}
          onChange={(e) => onColor(e.target.value)}
          aria-label={ariaLabel || `Color ${color}`}
        />
      </label>
      {removable && (
        <button type="button" className="swatch-x" aria-label="Remove color" onClick={onRemove}>×</button>
      )}
    </span>
  );
}

/**
 * "+" swatch: opens the native picker directly; the first change adds
 * the color, further changes while the picker is open update it live.
 */
export function AddSwatch({ onAdd, onUpdateLast }) {
  const addedRef = useRef(false);
  return (
    <label className="swatch-add" title="Add color">
      <Plus />
      <input
        type="color"
        defaultValue="#888888"
        aria-label="Add color"
        onChange={(e) => {
          if (!addedRef.current) {
            addedRef.current = true;
            onAdd(e.target.value);
          } else {
            onUpdateLast(e.target.value);
          }
        }}
        onBlur={() => { addedRef.current = false; }}
      />
    </label>
  );
}

/** Off/On segmented control from the Background row. */
export function Segmented({ value, onChange, ariaLabel }) {
  return (
    <span className="segmented" role="group" aria-label={ariaLabel}>
      <button type="button" className={value ? '' : 'seg-active'} onClick={() => onChange(false)}>Off</button>
      <button type="button" className={value ? 'seg-active' : ''} onClick={() => onChange(true)}>On</button>
    </span>
  );
}

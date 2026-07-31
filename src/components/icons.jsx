import React from 'react';

// Recreated from the Figma design's icon geometry (16px boxes):
// chevron-down-small — vector inset 37.92% / 29.58%; plus-small — inset 25.42%.

export function ChevronDown({ className }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4.73 6.27 8 9.54l3.27-3.27" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Plus({ className }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 4.07v7.86M4.07 8h7.86" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

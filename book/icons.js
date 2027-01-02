/* Line icons, drawn for this book. They take the colour of the words beside them. */
const line = (body, size = 24) => `<svg viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  contents: line('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  back: line('<path d="M15 5l-7 7 7 7"/>'),
  on: line('<path d="M9 5l7 7-7 7"/>'),
  close: line('<path d="M6 6l12 12M18 6L6 18"/>'),
  print: line('<path d="M7 9V4h10v5M7 17H4v-7h16v7h-3"/><path d="M7 14h10v6H7z"/>'),
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.6v14.8a1 1 0 0 0 1.5.86l12-7.4a1 1 0 0 0 0-1.72l-12-7.4A1 1 0 0 0 7 4.6z"/></svg>',
  drag: line('<path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M12 10.5a1.5 1.5 0 0 1 3 0V12a1.5 1.5 0 0 1 3 0v3.5c0 3-2 5.5-5.2 5.5-2.6 0-3.9-1.2-5-3.2L5.6 14a1.4 1.4 0 0 1 2.3-1.6L9 13.8"/><path d="M6.5 5H2.8M4.4 3L2.4 5l2 2"/>'),
  // What kind of page is it?
  notes: line('<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  app: line('<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>'),
  video: line('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10.5 9.2v5.6l4.6-2.8z"/>')
};

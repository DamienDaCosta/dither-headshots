import { welcomeTemplate } from './welcome.js';

// Register new branded templates here; the export UI and renderer
// pick them up automatically.
export const TEMPLATES = [welcomeTemplate];

export const getTemplate = (id) => TEMPLATES.find((t) => t.id === id) || null;

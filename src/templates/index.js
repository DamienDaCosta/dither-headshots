import { welcomeTemplate } from './welcome.js';
import { stackTraceTemplate } from './stacktrace.js';

// Register new branded templates here; the export UI and renderer
// pick them up automatically.
export const TEMPLATES = [welcomeTemplate, stackTraceTemplate];

export const getTemplate = (id) => TEMPLATES.find((t) => t.id === id) || null;

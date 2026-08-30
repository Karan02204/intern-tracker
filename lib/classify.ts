/**
 * TypeScript port of scraper/bsm_scraper.py's classifier.
 * Kept deliberately close to the Python so both stay in sync.
 */

import type { Tier } from './types';

const INTERN_TERMS = [
  'intern', 'internship', 'interns', 'trainee', 'traineeship',
  'apprentice', 'apprenticeship', 'co-op', 'coop',
  'summer analyst', 'industrial trainee', 'graduate trainee', 'campus hire', 'campus',
];

const INTERN_ANTI_TERMS = [
  'international', 'internal', 'internet', 'internist',
  'intern manager', 'internship manager', 'intern program manager',
  'manager, intern', 'head of intern',
];

const SWE_TERMS_STRICT = [
  'sde', 'swe', 'software engineer', 'software engineering', 'software developer',
  'software development', 'backend', 'back end', 'back-end',
  'frontend', 'front end', 'front-end', 'fullstack', 'full stack', 'full-stack',
  'web developer', 'web development', 'application developer', 'applications developer',
  'programmer', 'coding', 'developer', 'platform engineer', 'systems engineer', 'server',
  'api engineer', 'api developer', 'software',
];

const SWE_TERMS_WIDE = [
  ...SWE_TERMS_STRICT,
  'mobile', 'android', 'ios', 'react native', 'flutter',
  'devops', 'sre', 'site reliability', 'infrastructure', 'infra',
  'cloud', 'kubernetes', 'platform',
  'data engineer', 'data engineering', 'machine learning', 'ml engineer',
  'ai engineer', 'deep learning', 'nlp', 'computer vision', 'data science',
  'qa', 'quality assurance', 'sdet', 'test engineer', 'automation engineer',
  'security engineer', 'appsec', 'embedded', 'firmware',
  'technology', 'technical', 'engineering',
  'ml', 'ai', 'genai', 'ds/ml', 'iot', 'systems', 'avionics', 'engg',
];

const NON_SWE_TERMS = [
  'sales engineer', 'solutions engineer', 'solution engineer',
  'customer engineer', 'support engineer', 'field engineer',
  'mechanical engineer', 'civil engineer', 'electrical engineer',
  'chemical engineer', 'industrial engineer', 'process engineer',
  'hardware engineer', 'manufacturing', 'production engineer',
  'business development', 'marketing', 'sales', 'recruit', 'talent',
  'human resource', 'hr ', 'finance', 'accounting', 'legal', 'content',
  'social media', 'graphic design', 'ui/ux design', 'video', 'operations manager',
  'designer', 'creative', 'copywrit', 'brand',
];

const CATEGORY_RULES: [string, string[]][] = [
  ['Backend', ['backend', 'back end', 'back-end', 'server', 'api engineer', 'api developer']],
  ['Frontend', ['frontend', 'front end', 'front-end', 'ui engineer', 'web developer', 'react', 'javascript']],
  ['Full Stack', ['fullstack', 'full stack', 'full-stack']],
  ['Mobile', ['android', 'ios', 'mobile', 'react native', 'flutter']],
  ['DevOps/SRE', ['devops', 'sre', 'site reliability', 'infrastructure', 'kubernetes', 'cloud', 'platform engineer']],
  ['Data/ML/AI', ['machine learning', 'ml engineer', 'ai engineer', 'data engineer', 'data science',
    'deep learning', 'nlp', 'computer vision', 'analytics', 'genai', 'gen ai', 'ds/ml', ' ml ', ' ai ', 'ai engg']],
  ['QA/SDET', ['qa', 'sdet', 'quality assurance', 'test engineer', 'automation engineer']],
  ['Security', ['security', 'appsec', 'cyber']],
  ['Embedded', ['embedded', 'firmware', 'iot', 'avionics', 'systems']],
  ['SDE/General', ['sde', 'swe', 'software engineer', 'software developer', 'software development',
    'programmer', 'developer', 'software']],
];

export const TRACK_LABELS: Record<string, string> = {
  engineering: 'Engineering',
  data_ai: 'Data / AI',
  product: 'Product',
  design: 'Design',
  gtm: 'Go-to-market',
  ops: 'Operations',
  unknown: 'Unspecified',
};

function norm(text: string): string {
  let t = (text || '').toLowerCase();
  t = t.replace(/&/g, ' and ');
  t = t.replace(/[^a-z0-9+/#.\- ]+/g, ' ');
  t = t.replace(/\s+/g, ' ');
  return ` ${t.trim()} `;
}

function has(hay: string, terms: string[]): string | null {
  for (const term of terms) if (hay.includes(term)) return term;
  return null;
}

export function looksLikeIntern(title: string): boolean {
  let t = norm(title);
  for (const bad of INTERN_ANTI_TERMS) t = t.split(bad).join(' ');
  t = t.replace(/\s+/g, ' ');
  return has(t, INTERN_TERMS) !== null;
}

export interface Classification {
  is_intern: boolean;
  is_swe: boolean;
  tier: Tier;
  category: string;
  swe_signal: string;
  veto_signal: string;
}

export function classify(title: string, track = ''): Classification {
  const t = norm(title);
  const isIntern = looksLikeIntern(title);

  const strictHit = has(t, SWE_TERMS_STRICT);
  const wideHit = has(t, SWE_TERMS_WIDE);
  const veto = has(t, NON_SWE_TERMS);

  let isSwe = !!strictHit && !veto;
  let signal = strictHit || '';
  if (!isSwe && !veto && track === 'engineering' && isIntern) {
    isSwe = true;
    signal = 'track:engineering';
  }

  const isWide = !!wideHit && !veto;

  let category = '';
  if (isSwe || isWide) {
    for (const [name, keys] of CATEGORY_RULES) {
      if (has(t, keys)) { category = name; break; }
    }
    category = category || 'SDE/General';
  } else {
    category = TRACK_LABELS[track] || 'Other';
  }

  const tier: Tier = isSwe ? 'swe' : isWide ? 'tech' : 'other';
  return {
    is_intern: isIntern, is_swe: isSwe, tier, category,
    swe_signal: signal, veto_signal: veto || '',
  };
}

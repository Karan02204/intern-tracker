export type Tier = 'swe' | 'tech' | 'other';
export type Source = 'linkedin' | 'wellfound' | 'bsm' | 'yc';

export interface Posting {
  source: Source;
  company: string;
  role_title: string;
  location: string;
  apply_url: string;
  company_page: string;
  posted_at: string;
  job_id: string;

  sector?: string;
  stage?: string;
  area?: string;
  tagline?: string;
  seniority?: string;
  track?: string;
  fresher_friendly?: boolean;
  compensation?: string;
  job_type?: string;
  remote?: boolean;

  stipend_min?: number | null;
  stipend_max?: number | null;
  stipend_period?: string;
  stipend_label?: string;
  stipend_raw?: string;

  category: string;
  tier: Tier;
  is_intern: boolean;
  is_swe: boolean;
  also_on?: Source[];
}

export interface ScrapeMeta {
  scraped_at: string;
  location: string;
  sources: string[];
  per_source_raw: Record<string, number>;
  total_scanned: number;
  internships_found: number;
  strict_swe: number;
  tech_adjacent: number;
  min_stipend: number;
  stipend_data_available: number;
  notes?: string[];
  storage?: {
    backend: 'upstash' | 'blob' | 'filesystem' | 'none';
    persisted: boolean;
    source?: string;
  };
}

export interface Dataset {
  meta: ScrapeMeta;
  roles: Posting[];
}

/** One "I applied" record. Keyed by Posting.job_id. */
export interface AppliedRecord {
  job_id: string;
  applied_at: string;
  note?: string;
  // snapshot so the Applied page still works after a job vanishes from the board
  company: string;
  role_title: string;
  apply_url: string;
  source: Source;
  category?: string;
  stipend_label?: string;
}

export interface ProfileLinks {
  linkedin: string;
  github: string;
  leetcode: string;
  portfolio: string;
}

export interface GitHubRepo {
  name: string;
  description: string;
  language: string | null;
  stars: number;
  homepage: string | null;
  pushed_at: string | null;
  html_url: string;
}

export interface GitHubData {
  username: string;
  name: string | null;
  bio: string | null;
  public_repos: number;
  followers: number;
  repos: GitHubRepo[];
  synced_at: string;
}

export interface AlertRule {
  id: string;
  name: string;
  roles: string[];
  experience: string[];
  locations: string[];
  paused: boolean;
}

export interface AlertPreferences {
  roles: string[];
  experience: string[];
  locations: string[];
  enabled: boolean;
  rules: AlertRule[];
}

export interface ParsedExperience {
  role: string;
  company: string;
  duration: string;
  highlights: string[];
}

export interface ParsedEducation {
  degree: string;
  institution: string;
  year: string;
}

export interface ParsedProject {
  name: string;
  tech_stack: string[];
  description: string;
}

export interface ParsedResume {
  summary: string;
  skills: string[];
  experience: ParsedExperience[];
  education: ParsedEducation[];
  projects: ParsedProject[];
}

export interface Profile {
  user_id: string;
  full_name: string;
  headline: string;
  links_json: ProfileLinks;
  parsed_resume_json: ParsedResume;
  github_data_json: GitHubData;
  alert_preferences_json: AlertPreferences;
  created_at: string;
  updated_at: string;
}

export type FreshnessStatus =
  | "New (<24h)"
  | "Fresh (<7d)"
  | "Aging (7-30d)"
  | "Stale (>30d)";

export interface Job {
  id: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  apply_url: string;
  source_ats: string;
  description_snippet: string | null;
  posted_at: string;
  is_stale: boolean;
  created_at: string;
  role_category: string;
  experience_band: string;
  city: string;
  company_type: string;
  source_portal: string;
  freshness_status: FreshnessStatus;
}

export type ApplicationStatus =
  | "saved"
  | "started"
  | "applied"
  | "assessment"
  | "interview"
  | "offer"
  | "rejected"
  | "withdrawn";

export interface Application {
  id: string;
  user_id: string;
  job_id: string | null;
  status: ApplicationStatus;
  match_score: number | null;
  notes: string;
  applied_at: string | null;
  last_updated: string;
}

export type MailStage =
  | "applied"
  | "assessment"
  | "interview"
  | "offer"
  | "rejected"
  | "general_update";

export interface EmailEvent {
  id: string;
  user_id: string;
  application_id: string | null;
  sender: string;
  subject: string;
  raw_snippet: string;
  detected_company: string;
  detected_role: string;
  classified_stage: MailStage;
  action_required: string;
  deadline_at: string | null;
  confidence_score: number;
  agent_trace_json: Record<string, unknown>;
  created_at: string;
}

export interface TailoredBullet {
  before: string;
  after: string;
}

export interface AtsAnalysis {
  id: string;
  user_id: string;
  job_id: string | null;
  target_company: string;
  target_role: string;
  jd_text: string;
  ats_score: number;
  matched_keywords: string[];
  missing_keywords: string[];
  tailored_summary: string;
  tailored_bullets_json: TailoredBullet[];
  created_at: string;
}

export interface JobAlert {
  id: string;
  user_id: string;
  job_id: string;
  is_read: boolean;
  matched_reason: string;
  created_at: string;
}

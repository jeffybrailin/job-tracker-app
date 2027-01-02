import type { DeliveryRecord, NotificationPreferences } from "../reminder-queue";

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
  categories?: string[];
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
  certifications?: string[];
  achievements?: string[];
  contact?: { email: string; phone: string; location: string };
}

export interface ResumeVersion {
  id: string;
  label: string;
  savedAt: string;
  resume: ParsedResume;
}

export interface StoredJobTarget {
  id: string;
  company: string;
  title: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  compensation: string;
  applyUrl: string;
  deadline: string;
  description: string;
  savedAt: string;
}

export interface StudentProfile {
  college: string;
  country: string;
  nationality: string;
  degree: string;
  department: string;
  academicYear: string;
  graduationYear: string;
  researchInterests: string[];
  skills: string[];
  preferredRoles: string[];
  preferredCountries: string[];
  workArrangements: string[];
  internshipAvailability: string;
  fundingPreference: string;
  careerStage: string;
  lookingFor: string[];
  industries: string[];
  onboardingStatus: "" | "completed" | "skipped";
  reminders: ProfileReminder[];
  resumeVersions: ResumeVersion[];
  externalJobs: StoredJobTarget[];
  notificationPreferences: NotificationPreferences;
  reminderQueue: DeliveryRecord[];
  reminderSync: { op: "cancel"; reminderKey: string }[];
}

export interface ProfileReminder {
  id: string;
  title: string;
  dueAt: string;
  timezone: string;
  kind: "deadline" | "interview" | "assessment" | "follow_up" | "document" | "research";
  status: "open" | "done";
  emailSchedule?: "in_app" | "scheduled" | "pending" | "cancel_pending";
}

export interface Profile {
  user_id: string;
  full_name: string;
  headline: string;
  links_json: ProfileLinks;
  parsed_resume_json: ParsedResume;
  github_data_json: GitHubData;
  alert_preferences_json: AlertPreferences;
  student_profile_json: StudentProfile;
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
  opportunity_type: string;
  country: string | null;
  work_arrangement: string | null;
  remote_eligibility: string | null;
  eligibility_for_india: string | null;
  education_level: string | null;
  published_at: string | null;
  discovered_at: string | null;
  last_verified_at: string | null;
  application_deadline: string | null;
  duration_text: string | null;
  funding_details: string | null;
  compensation_type: string | null;
  stipend_min: number | null;
  stipend_max: number | null;
  compensation_currency: string | null;
  listing_status: string;
  verification_status: string;
  research_fields: string[];
  required_skills: string[];
  required_documents: string[];
  official_source_url: string | null;
  deadline_timezone: string | null;
  travel_support: string | null;
  accommodation_support: string | null;
  visa_support: string | null;
  compensation_period: string | null;
  eligible_countries: string[];
  deadline_state: string | null;
  deadline_conflict: string | null;
  organization_type: string | null;
  organization_id: string | null;
  program_start_date: string | null;
  availability_state: string | null;
  link_health: string | null;
  health_checked_at: string | null;
  health_http_status: number | null;
  health_final_url: string | null;
  health_method: string | null;
  health_confidence: string | null;
  health_evidence: string | null;
  health_failure: string | null;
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
  external_message_id?: string | null;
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

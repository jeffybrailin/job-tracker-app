// Title-based role families also cover legacy rows with unreliable role_category values.
// Keep these static, never interpolate user input into the PostgREST OR expression.
export const IT_FAMILIES = [
  { id: "software", label: "Software engineering", terms: ["software engineer", "software developer", "software development", "software architect", "software intern", "developer", "programmer", "sde ", "sde-", "sdet", "application engineer", "mobile engineer"] },
  { id: "web", label: "Frontend / mobile", terms: ["frontend", "front-end", "full stack", "full-stack", "web engineer", "web developer", "ios engineer", "android engineer", "react developer", "mobile developer"] },
  { id: "backend", label: "Backend / platform", terms: ["backend", "back-end", "platform engineer", "platform developer", "distributed systems", "api engineer", "database engineer", "database administrator"] },
  { id: "data", label: "Data / AI / ML", terms: ["data engineer", "data scientist", "data analyst", "data architect", "machine learning", "ai engineer", "ai researcher", "ml engineer", "mlops", "analytics engineer", "computer vision", "nlp engineer", "data science"] },
  { id: "cloud", label: "Cloud / DevOps / SRE", terms: ["cloud engineer", "cloud architect", "cloud developer", "devops", "site reliability", "sre ", "sre-", "infrastructure engineer", "systems engineer", "linux engineer", "kubernetes", "network engineer"] },
  { id: "security", label: "Cybersecurity", terms: ["cybersecurity", "cyber security", "security engineer", "security analyst", "security architect", "security operations", "penetration test", "infosec", "application security"] },
  { id: "qa", label: "QA / testing", terms: ["qa engineer", "qa analyst", "qa automation", "quality assurance engineer", "software test", "test engineer", "test automation", "sdet"] },
  { id: "it-ops", label: "IT support / operations", terms: ["it support", "it analyst", "it engineer", "it administrator", "it specialist", "technical support engineer", "service desk", "help desk", "system administrator", "sysadmin", "network administrator"] },
  { id: "design", label: "Product / UX design", terms: ["ux designer", "ui designer", "ui/ux", "ux/ui", "product designer", "interaction designer", "user experience designer", "ux researcher"] },
  { id: "hardware", label: "Semiconductor / VLSI / embedded", terms: ["vlsi", "semiconductor", "embedded engineer", "embedded software", "firmware engineer", "fpga", "asic design", "physical design engineer"] },
] as const;

export const BOARD_PROVIDERS = [
  { id: "greenhouse", label: "Greenhouse" },
  { id: "lever", label: "Lever" },
  { id: "ashby", label: "Ashby" },
  { id: "smartrecruiters", label: "SmartRecruiters" },
  { id: "workable", label: "Workable" },
  { id: "teamtailor", label: "Teamtailor" },
  { id: "recruitee", label: "Recruitee" },
  { id: "personio", label: "Personio" },
] as const;

export function normalizeItFamily(value: string | undefined) {
  return IT_FAMILIES.some((family) => family.id === value) ? value! : "";
}

export function normalizeProvider(value: string | undefined) {
  return BOARD_PROVIDERS.some((provider) => provider.id === value) ? value! : "";
}

export function normalizeItLevel(value: string | undefined) {
  return value === "entry" || value === "internship" ? value : "";
}

export function itTitleTerms(family: string) {
  const selected = IT_FAMILIES.find((item) => item.id === family);
  return [...new Set<string>(selected?.terms ?? IT_FAMILIES.flatMap((item) => [...item.terms]))];
}

export const IT_TITLE_EXCLUSIONS = ["business developer", "business development", "sales", "recruiter", "recruitment", "talent acquisition", "marketing manager"] as const;

export function itTitleFilter(family: string) {
  return itTitleTerms(family).map((term) => `title.ilike.%${term}%`).join(",");
}

export function isItTitle(title: string, family = "") {
  const normalized = title.toLowerCase();
  return !IT_TITLE_EXCLUSIONS.some((term) => normalized.includes(term)) && itTitleTerms(family).some((term) => normalized.includes(term));
}

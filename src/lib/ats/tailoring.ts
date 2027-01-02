import type { ParsedResume, TailoredBullet } from "@/lib/types/database";

const filler = new Set("the and with for from will your our you are this that into their have has should able can work working looking strong skills required preferred knowledge role years year experience team must good using including job requirements responsibilities candidate about ability such join company ideal".split(" "));

function words(value: string) {
  return (value.toLowerCase().match(/\.?[a-z][a-z0-9+#]*(?:[.-][a-z0-9]+)*/g) ?? [])
    .filter(w => (w.length >= 3 || ["c","c#","go","js","ai","ml","ui","ux","qa","bi","r"].includes(w)) && !filler.has(w));
}

export function targetTerms(jd: string) {
  const weights = new Map<string, number>();
  for (const line of jd.split("\n")) {
    const weight = /required|must have|requirements|essential/i.test(line) ? 3 : 1;
    for (const word of new Set(words(line))) weights.set(word, (weights.get(word) ?? 0) + weight);
  }
  return [...weights.keys()].sort((a,b) => weights.get(b)! - weights.get(a)!).slice(0,24);
}

export function documentMatch(text: string, terms: string[]) {
  const present = new Set(words(text));
  const evidence = new Set(text.split("\n").filter(line => /^\s*[-•*]\s+/.test(line)).flatMap(words));
  const matched = terms.filter(t => present.has(t));
  const shown = matched.filter(t => evidence.has(t));
  const score = terms.length ? Math.round((75 * matched.length + 25 * shown.length) / terms.length) : null;
  return { score, matched, shown, missing: terms.filter(t => !present.has(t)) };
}

export function groundedEdit(source: string, edit: string) {
  if (!edit.trim() || edit.length > 800 || /[\r\n]|https?:|@/i.test(edit)) return false;
  const qualifiers = (s: string) => s.toLowerCase().match(/\b(?:no|not|never|without|assisted|helped|supported|planned|learning|prototype|simulated)\b/g)?.join("|");
  if (qualifiers(source) !== qualifiers(edit)) return false;
  const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*%?/g) ?? []).sort().join("|");
  if (numbers(source) !== numbers(edit)) return false;
  const allowed = new Set(source.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g)?.map(w => w.replace(/\.$/,"")));
  return (edit.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g) ?? []).every(w => allowed.has(w.replace(/\.$/,"")) || ["a","an","the","and","to","in","for","with","of"].includes(w));
}

export function resumeCopy(resume: ParsedResume, terms: string[], draft?: { summary: string; bullets: TailoredBullet[] }) {
  const relevance = (s: string) => words(s).filter(w => terms.includes(w)).length;
  const rank = <T,>(items: T[], label: (v:T) => string) => draft
    ? [...items].sort((a,b) => relevance(label(b)) - relevance(label(a))) : items;
  const sections: string[] = [];
  const summary = draft?.summary.trim() || resume.summary.trim();
  if (summary) sections.push("Summary\n" + summary);
  if (resume.skills.length) sections.push("Skills\n" + rank(resume.skills, v => v).join(", "));
  if (resume.experience.length) sections.push("Experience\n" + resume.experience.map(job => {
    const lines = rank(job.highlights, v => v).map(line => {
      const edit = draft?.bullets.find(b => b.before.trim() === line.trim());
      return "- " + (edit && groundedEdit(line, edit.after) ? edit.after : line);
    });
    return [[job.role,job.company,job.duration].filter(Boolean).join(" | "), ...lines].join("\n");
  }).join("\n\n"));
  if (resume.projects.length) sections.push("Projects\n" + rank(resume.projects, p => [p.name,...p.tech_stack,p.description].join(" ")).map(p =>
    [[p.name,p.tech_stack.join(", ")].filter(Boolean).join(" | "),p.description && "- " + p.description].filter(Boolean).join("\n")).join("\n\n"));
  if (resume.education.length) sections.push("Education\n" + resume.education.map(e => [e.degree,e.institution,e.year].filter(Boolean).join(" | ")).join("\n"));
  return sections.join("\n\n");
}

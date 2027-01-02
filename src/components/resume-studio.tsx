"use client";

import { useState, type ReactNode } from "react";
import { useActionState } from "react";
import { saveParsedResume, type ProfileActionState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { ResumeUpload } from "@/components/resume-upload";
import type { ParsedResume } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function ResumeStudio({ initialResume }: { initialResume: ParsedResume }) {
  const [resume, setResume] = useState(initialResume);
  const [skillsDraft, setSkillsDraft] = useState(initialResume.skills.join(", "));
  const [state, action, saving] = useActionState(saveParsedResume, initial);

  return (
    <section className="border border-rule bg-card p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-ink">Resume</h2>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
        Import a PDF or edit the cards yourself. Check the extracted text before using it in an ATS analysis.
      </p>
      <div className="mt-5">
        <ResumeUpload onImported={(next) => { setResume(next); setSkillsDraft(next.skills.join(", ")); }} allowAi />
      </div>

      <form action={action} className="mt-8 space-y-6">
        <input type="hidden" name="resume_json" value={JSON.stringify(resume)} />
        <label className="block text-sm text-ink">
          Summary
          <textarea
            value={resume.summary}
            onChange={(event) => setResume({ ...resume, summary: event.target.value })}
            rows={4}
            className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm text-ink">
          Skills
          <input
            value={skillsDraft}
            onChange={(event) => {
              const value = event.target.value;
              setSkillsDraft(value);
              setResume((current) => ({ ...current, skills: value.split(",").map((item) => item.trim()).filter(Boolean) }));
            }}
            className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm"
          />
        </label>
        <CardList title="Experience">
          {resume.experience.map((item, index) => (
            <div key={`${item.company}-${index}`} className="border border-rule bg-paper p-4">
              <input
                value={item.role}
                onChange={(event) => updateExperience(index, { role: event.target.value })}
                className="w-full bg-transparent text-base font-medium text-ink"
                aria-label="Role"
              />
              <input
                value={item.company}
                onChange={(event) => updateExperience(index, { company: event.target.value })}
                className="mt-1 w-full bg-transparent text-sm text-muted"
                aria-label="Company"
              />
              <input
                value={item.duration}
                onChange={(event) => updateExperience(index, { duration: event.target.value })}
                className="mt-2 w-full bg-transparent text-xs text-muted"
                aria-label="Duration"
              />
              <textarea aria-label="Highlights" value={item.highlights.join("\n")} rows={3}
                onChange={(event) => updateExperience(index, { highlights: event.target.value.split("\n") })}
                className="mt-2 w-full rounded-md border border-rule bg-card px-2 py-1.5 text-sm text-ink" />
            </div>
          ))}
          <button type="button" onClick={() => setResume((current) => ({ ...current, experience: [...current.experience, { role: "", company: "", duration: "", highlights: [] }] }))}
            className="w-fit rounded-md border border-rule px-3 py-2 text-sm">Add experience</button>
        </CardList>
        <CardList title="Education">
          {resume.education.map((item, index) => (
            <div key={`${item.institution}-${index}`} className="border border-rule bg-paper p-4 text-sm">
              <input
                value={item.degree}
                onChange={(event) => updateEducation(index, { degree: event.target.value })}
                className="w-full bg-transparent"
                aria-label="Degree"
              />
              <input
                value={`${item.institution}${item.year ? ` · ${item.year}` : ""}`}
                onChange={(event) => {
                  const [institution, year] = event.target.value.split(" · ");
                  updateEducation(index, {
                    institution: institution ?? "",
                    year: year ?? "",
                  });
                }}
                className="mt-1 w-full bg-transparent text-muted"
                aria-label="Institution"
              />
            </div>
          ))}
          <button type="button" onClick={() => setResume((current) => ({ ...current, education: [...current.education, { degree: "", institution: "", year: "" }] }))}
            className="w-fit rounded-md border border-rule px-3 py-2 text-sm">Add education</button>
        </CardList>
        <CardList title="Projects">
          {resume.projects.map((item, index) => (
            <div key={`${item.name}-${index}`} className="border border-rule bg-paper p-4">
              <input
                value={item.name}
                onChange={(event) => updateProject(index, { name: event.target.value })}
                className="w-full bg-transparent text-base font-medium text-ink"
                aria-label="Project"
              />
              <p className="mt-2 text-xs text-muted">
                {item.tech_stack.join(" · ")}
              </p>
              <textarea
                value={item.description}
                onChange={(event) => updateProject(index, { description: event.target.value })}
                rows={3}
                className="mt-2 w-full bg-transparent text-sm text-muted"
              />
            </div>
          ))}
          <button type="button" onClick={() => setResume((current) => ({ ...current, projects: [...current.projects, { name: "", tech_stack: [], description: "" }] }))}
            className="w-fit rounded-md border border-rule px-3 py-2 text-sm">Add project</button>
        </CardList>
        <label className="block text-sm text-ink">
          Certifications
          <textarea
            value={(resume.certifications ?? []).join("\n")}
            onChange={(event) => setResume({ ...resume, certifications: event.target.value.split("\n") })}
            rows={3}
            className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm text-ink">
          Achievements
          <textarea
            value={(resume.achievements ?? []).join("\n")}
            onChange={(event) => setResume({ ...resume, achievements: event.target.value.split("\n") })}
            rows={3}
            className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm text-ink">Email
            <input value={resume.contact?.email ?? ""} onChange={(event) => setResume({ ...resume, contact: { email: event.target.value, phone: resume.contact?.phone ?? "", location: resume.contact?.location ?? "" } })} className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm text-ink">Phone
            <input value={resume.contact?.phone ?? ""} onChange={(event) => setResume({ ...resume, contact: { email: resume.contact?.email ?? "", phone: event.target.value, location: resume.contact?.location ?? "" } })} className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm text-ink">Location
            <input value={resume.contact?.location ?? ""} onChange={(event) => setResume({ ...resume, contact: { email: resume.contact?.email ?? "", phone: resume.contact?.phone ?? "", location: event.target.value } })} className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" loading={saving}>Save resume</Button>
          {state.message ? <p className="text-sm">{state.message}</p> : null}
          {state.error ? <p className="text-sm text-accent">{state.error}</p> : null}
        </div>
      </form>
    </section>
  );

  function updateExperience(index: number, patch: Partial<ParsedResume["experience"][number]>) {
    setResume((current) => ({
      ...current,
      experience: current.experience.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  }

  function updateEducation(index: number, patch: Partial<ParsedResume["education"][number]>) {
    setResume((current) => ({
      ...current,
      education: current.education.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  }

  function updateProject(index: number, patch: Partial<ParsedResume["projects"][number]>) {
    setResume((current) => ({
      ...current,
      projects: current.projects.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  }
}

function CardList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

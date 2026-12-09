"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { saveParsedResume, type ProfileActionState } from "@/app/dashboard/actions";
import type { ParsedResume } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function ResumeStudio({ initialResume }: { initialResume: ParsedResume }) {
  const router = useRouter();
  const [resume, setResume] = useState(initialResume);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, action, saving] = useActionState(saveParsedResume, initial);

  async function onFile(file: File | null) {
    if (!file) {
      return;
    }
    setPending(true);
    setError(null);
    const body = new FormData();
    body.set("file", file);
    const response = await fetch("/api/connectors/resume", { method: "POST", body });
    const payload = (await response.json()) as {
      error?: string;
      resume?: ParsedResume;
    };
    setPending(false);
    if (!response.ok || !payload.resume) {
      setError(payload.error ?? "The PDF could not be parsed.");
      return;
    }
    setResume(payload.resume);
    router.refresh();
  }

  return (
    <section className="border border-rule bg-card p-5 sm:p-6">
      <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Resume</p>
      <h2 className="mt-2 font-display text-3xl tracking-tight">LinkedIn PDF or a resume.</h2>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
        Drop a PDF. The parser fills experience, education, skills, and projects, then you can edit the cards.
      </p>
      <label className="mt-6 flex cursor-pointer flex-col items-center border border-dashed border-rule bg-paper px-4 py-8 text-center">
        <span className="text-sm text-ink">{pending ? "Reading the PDF…" : "Drop a PDF here, or choose a file"}</span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="mt-3 text-sm"
          disabled={pending}
          onChange={(event) => onFile(event.target.files?.[0] ?? null)}
        />
      </label>
      {error ? (
        <p className="mt-4 text-sm text-accent" role="alert">
          {error}
        </p>
      ) : null}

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
            value={resume.skills.join(", ")}
            onChange={(event) =>
              setResume({
                ...resume,
                skills: event.target.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean),
              })
            }
            className="mt-2 w-full border border-rule bg-paper px-3 py-2 text-sm"
          />
        </label>
        <CardList title="Experience">
          {resume.experience.map((item, index) => (
            <div key={`${item.company}-${index}`} className="border border-rule bg-paper p-4">
              <input
                value={item.role}
                onChange={(event) => updateExperience(index, { role: event.target.value })}
                className="w-full bg-transparent font-display text-xl"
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
            </div>
          ))}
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
        </CardList>
        <CardList title="Projects">
          {resume.projects.map((item, index) => (
            <div key={`${item.name}-${index}`} className="border border-rule bg-paper p-4">
              <input
                value={item.name}
                onChange={(event) => updateProject(index, { name: event.target.value })}
                className="w-full bg-transparent font-display text-xl"
                aria-label="Project"
              />
              <p className="mt-2 text-xs uppercase tracking-[0.14em] text-muted">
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
        </CardList>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="border border-ink px-4 py-2 text-sm text-ink disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save resume cards"}
          </button>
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
      <h3 className="text-xs uppercase tracking-[0.16em] text-muted">{title}</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

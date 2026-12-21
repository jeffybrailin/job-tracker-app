"use client";

import { useState } from "react";
import { saveOnboarding } from "@/app/dashboard/actions";

const stages = [
  ["college", "College student"],
  ["recent_graduate", "Recent graduate"],
  ["professional", "Working professional"],
  ["researcher", "Researcher"],
  ["switcher", "Career switcher"],
] as const;

const looking = [
  ["full_time", "Full-time jobs"],
  ["internships", "Internships"],
  ["startups", "Startup opportunities"],
  ["international", "International internships"],
  ["research", "Research positions"],
  ["remote", "Remote opportunities"],
  ["scholarships", "Scholarships"],
  ["fellowships", "Fellowships"],
] as const;

export function OnboardingForm() {
  const [step, setStep] = useState(1);
  return (
    <form action={saveOnboarding} className="flex max-w-xl flex-col gap-6">
      <p className="text-[13px] text-muted">Step {step} of 5. You can skip this.</p>
      <fieldset className={step === 1 ? "grid gap-2" : "hidden"}>
        <legend className="text-lg font-semibold">Where are you in your career?</legend>
        {stages.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input type="radio" name="career_stage" value={value} />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset className={step === 2 ? "grid gap-2" : "hidden"}>
        <legend className="text-lg font-semibold">What are you looking for?</legend>
        {looking.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="looking_for" value={value} />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset className={step === 3 ? "grid gap-3" : "hidden"}>
        <legend className="text-lg font-semibold">Preferences you want used</legend>
        <label className="text-sm">Preferred roles
          <input name="preferred_roles" placeholder="e.g. backend, design" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm">Skills
          <input name="skills" placeholder="e.g. Python, SQL" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm">Industries
          <input name="industries" placeholder="e.g. fintech" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm">Countries
          <input name="preferred_countries" placeholder="e.g. India" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm">Workplace
          <select name="work_arrangements" className="mt-1 h-10 w-full border border-rule bg-paper px-2 text-sm">
            <option value="">No preference yet</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-site</option>
          </select>
        </label>
        <label className="text-sm">Academic year
          <input name="academic_year" placeholder="e.g. 3" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm">Degree
          <input name="degree" placeholder="e.g. B.Tech" className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
        </label>
      </fieldset>
      <fieldset className={step === 4 ? "grid gap-2" : "hidden"}>
        <legend className="text-lg font-semibold">Resume</legend>
        <p className="text-sm text-muted">You can upload a PDF from Resume studio, add details on your profile, or continue without one.</p>
        <a href="/dashboard/ats-studio" className="text-sm text-primary">Open Resume studio</a>
      </fieldset>
      <fieldset className={step === 5 ? "grid gap-2" : "hidden"}>
        <legend className="text-lg font-semibold">See opportunities</legend>
        <p className="text-sm text-muted">Explore will use only the preferences you entered. Empty fields stay unknown.</p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        {step > 1 ? (
          <button type="button" onClick={() => setStep((value) => value - 1)} className="h-9 border border-rule px-3 text-sm">
            Back
          </button>
        ) : null}
        {step < 5 ? (
          <button type="button" onClick={() => setStep((value) => value + 1)} className="h-9 bg-primary px-3 text-sm text-on-primary">
            Continue
          </button>
        ) : (
          <button type="submit" className="h-9 bg-primary px-3 text-sm text-on-primary">
            Show opportunities
          </button>
        )}
        <button type="submit" name="intent" value="skip" className="h-9 px-3 text-sm text-muted">
          Skip for now
        </button>
      </div>
    </form>
  );
}

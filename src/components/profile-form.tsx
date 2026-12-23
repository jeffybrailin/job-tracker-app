"use client";

import { useState } from "react";
import { useActionState } from "react";
import { saveProfile, type ProfileActionState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import {
  isValidProfileUrl,
  profileCompleteness,
} from "@/lib/profile";
import type { Profile, ProfileLinks } from "@/lib/types/database";

const initialState: ProfileActionState = {};

const linkFields: { name: keyof ProfileLinks; label: string }[] = [
  { name: "linkedin", label: "LinkedIn" },
  { name: "github", label: "GitHub" },
  { name: "leetcode", label: "LeetCode" },
  { name: "portfolio", label: "Portfolio" },
];

export function ProfileForm({ profile }: { profile: Profile }) {
  const [state, action, pending] = useActionState(saveProfile, initialState);
  const [fullName, setFullName] = useState(profile.full_name);
  const [headline, setHeadline] = useState(profile.headline);
  const [links, setLinks] = useState<ProfileLinks>(profile.links_json);
  const studies = profile.student_profile_json;
  const completeness = profileCompleteness({
    full_name: fullName,
    headline,
    links,
  });
  const invalidLink = linkFields.find(
    (field) => !isValidProfileUrl(links[field.name].trim()),
  );

  return (
    <form action={action} className="space-y-8">
      <div className="border border-rule bg-card px-4 py-4">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-[13px] text-muted">Profile completeness</p>
          <p className="font-mono text-sm text-ink">
            {completeness.done}/{completeness.total}
          </p>
        </div>
        <div className="mt-3 h-px bg-rule">
          <div
            className="h-px bg-ink"
            style={{ width: `${completeness.percent}%` }}
          />
        </div>
        <p className="mt-3 text-sm text-muted">
          {completeness.percent}% of the name, headline, and four links are in
          place.
        </p>
      </div>

      {state.saved ? (
        <p className="border border-ink bg-card px-4 py-3 text-sm text-ink" role="status">
          Profile saved.
        </p>
      ) : null}
      {state.error ? (
        <p className="border border-accent px-4 py-3 text-sm text-accent" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-2">
        <Field
          id="full_name"
          name="full_name"
          label="Full name"
          value={fullName}
          autoComplete="name"
          onChange={setFullName}
        />
        <Field
          id="headline"
          name="headline"
          label="Headline"
          value={headline}
          placeholder="Staff engineer, previously at…"
          onChange={setHeadline}
        />
      </div>

      <fieldset className="space-y-6">
        <legend className="text-sm font-medium text-ink">Links</legend>
        <div className="grid gap-6 sm:grid-cols-2">
          {linkFields.map((field) => {
            const value = links[field.name];
            const invalid = !isValidProfileUrl(value.trim());
            return (
              <Field
                key={field.name}
                id={field.name}
                name={field.name}
                label={field.label}
                value={value}
                placeholder="https://"
                type="url"
                error={invalid ? "Enter a full http or https URL." : undefined}
                onChange={(next) =>
                  setLinks((current) => ({ ...current, [field.name]: next }))
                }
              />
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-4 border-t border-rule pt-6">
        <legend className="text-sm font-medium text-ink">Studies and preferences</legend>
        <p className="text-sm text-muted">Optional. Leave anything blank. These details are used only to explain matches.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <StudyField name="college" label="College or university" defaultValue={studies.college} />
          <StudyField name="country" label="Country of residence" defaultValue={studies.country} />
          <StudyField name="nationality" label="Nationality" defaultValue={studies.nationality} placeholder="India" />
          <StudyField name="degree" label="Degree" defaultValue={studies.degree} />
          <StudyField name="department" label="Department" defaultValue={studies.department} />
          <StudyField name="academic_year" label="Academic year" defaultValue={studies.academicYear} />
          <StudyField name="graduation_year" label="Graduation year" defaultValue={studies.graduationYear} />
          <StudyField name="internship_availability" label="Internship availability" defaultValue={studies.internshipAvailability} />
          <StudyField name="skills" label="Skills" defaultValue={studies.skills.join(", ")} placeholder="Python, machine learning" />
          <StudyField name="research_interests" label="Research interests" defaultValue={studies.researchInterests.join(", ")} />
          <StudyField name="preferred_roles" label="Preferred roles" defaultValue={studies.preferredRoles.join(", ")} />
          <StudyField name="preferred_countries" label="Preferred countries" defaultValue={studies.preferredCountries.join(", ")} />
          <StudyField name="work_arrangements" label="Work arrangements" defaultValue={studies.workArrangements.join(", ")} placeholder="remote, hybrid" />
          <StudyField name="funding_preference" label="Funding preference" defaultValue={studies.fundingPreference} />
        </div>
      </fieldset>

      <div className="border-t border-rule pt-6">
        <Button type="submit" loading={pending} disabled={Boolean(invalidLink)}>
          Update profile
        </Button>
      </div>
    </form>
  );
}

function StudyField({
  name,
  label,
  defaultValue,
  placeholder,
}: {
  name: string;
  label: string;
  defaultValue: string;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm text-ink" htmlFor={name}>
      {label}
      <input
        id={name}
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="mt-2 w-full border border-rule bg-paper px-3 py-2.5 text-sm text-ink outline-none placeholder:text-muted/70 focus:border-ink"
      />
    </label>
  );
}

function Field({
  id,
  name,
  label,
  value,
  placeholder,
  type = "text",
  autoComplete,
  error,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block" htmlFor={id}>
      <span className="text-sm text-ink">{label}</span>
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        className="mt-2 w-full border border-rule bg-paper px-3 py-2.5 text-sm text-ink outline-none placeholder:text-muted/70 focus:border-ink"
      />
      {error ? <span className="mt-2 block text-sm text-accent">{error}</span> : null}
    </label>
  );
}

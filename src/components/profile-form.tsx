"use client";

import { useState } from "react";
import { useActionState } from "react";
import { saveProfile, type ProfileActionState } from "@/app/dashboard/actions";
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
          <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">
            Profile completeness
          </p>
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
        <legend className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">
          Proof of work
        </legend>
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

      <div className="border-t border-rule pt-6">
        <button
          type="submit"
          disabled={pending || Boolean(invalidLink)}
          className="bg-ink px-5 py-2.5 text-sm text-paper disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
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

import { NextResponse } from "next/server";
import { acceptCopilotRewrite, careerAnswer } from "@/lib/career-platform";
import { geminiJson } from "@/lib/gemini";
import { searchJobs, loadProfile, requestTime } from "@/lib/dashboard-data";
import { jobToFacts, profileHasPreferences, scoreOpportunity } from "@/lib/opportunity";
import { isSameOrigin } from "@/lib/request-policy";
import { createClient } from "@/lib/supabase/server";

const TASKS = new Set(["explain_job", "compare_resume", "missing_skills", "roadmap", "interview", "checklist", "internships", "explain_email", "next_actions"]);

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Ask from the Grow Track page." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 20000) return NextResponse.json({ error: "That note is too long." }, { status: 413 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    task?: string;
    job_id?: string | null;
    description?: string;
    email?: string;
    ai_consent?: boolean;
  } | null;
  const task = typeof body?.task === "string" ? body.task : "";
  if (!TASKS.has(task)) return NextResponse.json({ error: "Choose one of the listed tasks." }, { status: 400 });

  const jobId = typeof body?.job_id === "string" && /^[0-9a-f-]{36}$/i.test(body.job_id) ? body.job_id : null;
  const description = typeof body?.description === "string" ? body.description.trim().slice(0, 8000) : "";
  const email = typeof body?.email === "string" ? body.email.trim().slice(0, 4000) : "";
  const [profile, now] = await Promise.all([loadProfile(user.id), requestTime()]);
  const resume = profile?.parsed_resume_json;
  const student = profile?.student_profile_json ?? null;

  let title = "";
  let company = "";
  let listing = description;
  let deadline: string | null = null;
  let documents: string[] = [];
  let availability: string | null = null;
  let listingStatus: string | null = null;
  if (jobId) {
    const { data: job } = await supabase.from("jobs").select("title, company, description_snippet, application_deadline, required_documents, availability_state, listing_status").eq("id", jobId).neq("source_ats", "mail").maybeSingle();
    if (job) {
      title = job.title;
      company = job.company;
      listing = description.length >= 40 ? description : job.description_snippet ?? description;
      deadline = job.application_deadline;
      documents = Array.isArray(job.required_documents) ? job.required_documents.filter((item): item is string => typeof item === "string") : [];
      availability = job.availability_state;
      listingStatus = job.listing_status;
    }
  }

  let internshipLines: string[] = [];
  if (task === "internships" && student && profileHasPreferences(student)) {
    const found = await searchJobs({ category: "internships", city: "all", page: 1, pageSize: 20, freshness: "active" });
    internshipLines = found.jobs
      .map((job) => ({ job, score: scoreOpportunity(student, jobToFacts(job), now) }))
      .filter((item) => !item.score.excluded && !item.score.blocked && item.score.percent !== null)
      .sort((left, right) => (right.score.percent ?? 0) - (left.score.percent ?? 0))
      .slice(0, 4)
      .map((item) => `${item.job.title} at ${item.job.company}${item.job.country ? ` (${item.job.country})` : ""}: ${item.score.percent}% overlap. ${item.score.reasons[0] ?? ""}`);
  }

  let status = "saved";
  let updatedAt = new Date(now).toISOString();
  if (task === "next_actions") {
    const { data: application } = await supabase
      .from("applications")
      .select("status, last_updated, jobs(availability_state, listing_status)")
      .eq("user_id", user.id)
      .is("removed_at", null)
      .order("last_updated", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (application) {
      status = application.status;
      updatedAt = application.last_updated;
      const job = Array.isArray(application.jobs) ? application.jobs[0] : application.jobs;
      availability = job?.availability_state ?? availability;
      listingStatus = job?.listing_status ?? listingStatus;
    }
  }

  const answer = careerAnswer(task, {
    title,
    company,
    description: listing,
    deadline,
    documents,
    resume,
    email,
    status,
    updatedAt,
    now,
    availability,
    listingStatus,
    internshipLines,
  });
  let wording: string[] | null = null;
  let discarded = false;
  let model = "local";
  if (body?.ai_consent === true && (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY)) {
    try {
      const source = `${answer.paragraphs.join("\n")}\n${answer.items.join("\n")}`.slice(0, 6000);
      const parsed = process.env.GEMINI_API_KEY
        ? await geminiJson(`Rephrase only the supplied notes. Return JSON {"paragraphs":["..."]}. Do not add eligibility, a guarantee, an employer, a skill, or a date that is not in the notes.`, source)
        : await groqParagraphs(source);
      const paragraphs = parsed && typeof parsed === "object" && "paragraphs" in parsed ? parsed.paragraphs : null;
      const accepted = acceptCopilotRewrite(paragraphs, source);
      if (accepted) {
        wording = accepted;
        model = process.env.GEMINI_API_KEY ? "gemini" : "groq";
      } else {
        discarded = true;
      }
    } catch {
      discarded = true;
    }
  }

  return NextResponse.json({ ...answer, model, wording, discarded });
}

async function groqParagraphs(source: string) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `Rephrase only the supplied notes. Return JSON {"paragraphs":["..."]}. Do not add eligibility, a guarantee, an employer, a skill, or a date that is not in the notes.` },
        { role: "user", content: source },
      ],
    }),
  });
  if (!response.ok) throw new Error("Groq request failed.");
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return JSON.parse(body.choices?.[0]?.message?.content ?? "{}") as { paragraphs?: unknown };
}

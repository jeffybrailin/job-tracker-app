import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-policy";
import { asBullets, localAtsDraft, profileCorpus } from "@/lib/ats/score";
import { geminiJson } from "@/lib/gemini";
import { parseGitHubData, parseResume } from "@/lib/records";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Analyze from the Grow Track page." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 70000) return NextResponse.json({ error: "The job description is too long." }, { status: 413 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    jd_text?: string;
    job_id?: string;
    company?: string;
    role?: string;
    ai_consent?: boolean;
  } | null;
  const jd = typeof body?.jd_text === "string" ? body.jd_text.trim().slice(0, 12000) : "";
  if (jd.length < 40) {
    return NextResponse.json({ error: "Paste a job description of at least a few lines." }, { status: 400 });
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("parsed_resume_json, github_data_json, headline")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) {
    return NextResponse.json({ error: profileError.message }, { status: 400 });
  }

  const resume = parseResume(profile?.parsed_resume_json);
  const github = parseGitHubData(profile?.github_data_json);
  const corpus = profileCorpus(resume, github).trim();
  if (!corpus) {
    return NextResponse.json({ error: "Import a resume or add profile evidence before comparing." }, { status: 400 });
  }
  const local = localAtsDraft(jd, resume, github);
  let draft = local;
  let model = "local";

  if (body?.ai_consent === true) {
    try {
      const parsed = await geminiJson(
        `Draft concise resume wording grounded only in the supplied profile. Return JSON:
{"tailored_summary":"","bullets":[{"before":"","after":""}]}
Before must quote an existing resume highlight verbatim. Do not invent employers, dates, degrees, skills, or metrics.`,
        `Profile:\n${corpus.slice(0, 8000)}\n\nJob description:\n${jd.slice(0, 8000)}`,
      );
      if (parsed) {
        model = "gemini-2.5-flash";
        const evidence = new Set(resume.experience.flatMap((row) => row.highlights).map((line) => line.trim()));
        const bullets = asBullets(parsed.bullets).filter((row) => evidence.has(row.before) && row.after);
        draft = {
          ...local,
          tailored_summary: typeof parsed.tailored_summary === "string" && parsed.tailored_summary.trim()
            ? parsed.tailored_summary.trim().slice(0, 1800)
            : local.tailored_summary,
          bullets: bullets.length ? bullets : local.bullets,
        };
      }
    } catch {
      // Keep the same local score and factual draft if the provider cannot respond.
    }
  }

  const jobId = typeof body?.job_id === "string" && /^[0-9a-f-]{36}$/i.test(body.job_id) ? body.job_id : null;
  const { data, error } = await supabase
    .from("ats_analyses")
    .insert({
      user_id: user.id,
      job_id: jobId,
      target_company: (typeof body?.company === "string" ? body.company : "").slice(0, 120),
      target_role: (typeof body?.role === "string" ? body.role : "").slice(0, 160),
      jd_text: jd.slice(0, 12000),
      ats_score: draft.ats_score,
      matched_keywords: draft.matched_keywords,
      missing_keywords: draft.missing_keywords,
      tailored_summary: draft.tailored_summary,
      tailored_bullets_json: draft.bullets,
    })
    .select("id, ats_score, created_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/ats-studio");
  return NextResponse.json({ id: data.id, model, ...draft });
}

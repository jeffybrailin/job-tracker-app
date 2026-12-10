import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { asBullets, asStringList, clamp, localAtsDraft, profileCorpus } from "@/lib/ats/score";
import { geminiJson } from "@/lib/gemini";
import { parseGitHubData, parseResume } from "@/lib/records";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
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
  } | null;
  const jd = body?.jd_text?.trim() ?? "";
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
  const local = localAtsDraft(jd.slice(0, 12000), resume, github);
  let draft = local;
  let model = "local";

  try {
    const parsed = await geminiJson(
      `Score this candidate against the job description. Return JSON only:
{"keyword_score":0,"experience_score":0,"proof_score":0,"ats_score":0,"matched_keywords":[],"missing_keywords":[],"tailored_summary":"","bullets":[{"before":"","after":""}]}
Scores are integers 0-100. ats_score weights keywords, experience alignment, and proof-of-work.
Do not invent employers, dates, degrees, or metrics that are not in the profile. Rewritten bullets must stay faithful to the source highlight. Put unsupported JD terms in missing_keywords, not in the bullets.`,
      `Headline: ${profile?.headline ?? ""}\nProfile:\n${profileCorpus(resume, github).slice(0, 8000)}\n\nJob description:\n${jd.slice(0, 8000)}`,
    );
    if (parsed) {
      model = "gemini-2.5-flash";
      const keyword = clamp(Number(parsed.keyword_score));
      const experience = clamp(Number(parsed.experience_score));
      const proof = clamp(Number(parsed.proof_score));
      draft = {
        ats_score: clamp(Number(parsed.ats_score) || Math.round(keyword * 0.5 + experience * 0.3 + proof * 0.2)),
        breakdown: { keyword, experience, proof },
        matched_keywords: asStringList(parsed.matched_keywords),
        missing_keywords: asStringList(parsed.missing_keywords),
        tailored_summary: typeof parsed.tailored_summary === "string" ? parsed.tailored_summary.trim() : local.tailored_summary,
        bullets: asBullets(parsed.bullets),
      };
    }
  } catch {
    model = "local";
  }

  const jobId = body?.job_id && /^[0-9a-f-]{36}$/i.test(body.job_id) ? body.job_id : null;
  const { data, error } = await supabase
    .from("ats_analyses")
    .insert({
      user_id: user.id,
      job_id: jobId,
      target_company: (body?.company ?? "").slice(0, 120),
      target_role: (body?.role ?? "").slice(0, 160),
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

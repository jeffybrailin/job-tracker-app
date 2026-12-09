import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { githubUsernameFromLink } from "@/lib/records";
import type { GitHubData, GitHubRepo } from "@/lib/types/database";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { username?: string };
  let username = githubUsernameFromLink(body.username ?? "");

  if (!username) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("links_json")
      .eq("user_id", user.id)
      .maybeSingle();
    const link =
      profile?.links_json &&
      typeof profile.links_json === "object" &&
      !Array.isArray(profile.links_json)
        ? (profile.links_json as { github?: string }).github
        : "";
    username = githubUsernameFromLink(link ?? "");
  }

  if (!username) {
    return NextResponse.json(
      { error: "Add a GitHub profile link or username first." },
      { status: 400 },
    );
  }

  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    "User-Agent": "job-tracker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const [profileResponse, repoResponse] = await Promise.all([
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, {
      headers,
      next: { revalidate: 0 },
    }),
    fetch(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`,
      { headers, next: { revalidate: 0 } },
    ),
  ]);

  if (profileResponse.status === 404) {
    return NextResponse.json({ error: "That GitHub user was not found." }, { status: 404 });
  }
  if (!profileResponse.ok || !repoResponse.ok) {
    return NextResponse.json(
      { error: "GitHub did not return a public profile." },
      { status: 502 },
    );
  }

  const profile = (await profileResponse.json()) as {
    login?: string;
    name?: string | null;
    bio?: string | null;
    public_repos?: number;
    followers?: number;
  };
  const repositories = (await repoResponse.json()) as {
    name: string;
    description: string | null;
    language: string | null;
    stargazers_count: number;
    homepage: string | null;
    pushed_at: string | null;
    html_url: string;
    fork: boolean;
  }[];

  const repos: GitHubRepo[] = repositories
    .filter((repo) => !repo.fork)
    .sort((a, b) => {
      if (b.stargazers_count !== a.stargazers_count) {
        return b.stargazers_count - a.stargazers_count;
      }
      return (b.pushed_at ?? "").localeCompare(a.pushed_at ?? "");
    })
    .slice(0, 6)
    .map((repo) => ({
      name: repo.name,
      description: repo.description ?? "",
      language: repo.language,
      stars: repo.stargazers_count ?? 0,
      homepage: repo.homepage || null,
      pushed_at: repo.pushed_at,
      html_url: repo.html_url,
    }));

  const githubData: GitHubData = {
    username: profile.login || username,
    name: profile.name ?? null,
    bio: profile.bio ?? null,
    public_repos: profile.public_repos ?? repos.length,
    followers: profile.followers ?? 0,
    repos,
    synced_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("profiles")
    .update({ github_data_json: githubData })
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json(githubData);
}

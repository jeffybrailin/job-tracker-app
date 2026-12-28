"""Location and field rules shared by the ingester.

Unknown experience stays unstated. A bare remote location is not India.
"""

from __future__ import annotations

import hashlib
import re

INDIA_CITIES = [
    (r"coimbatore|kovai", "Coimbatore"),
    (r"bengaluru|bangalore", "Bengaluru"),
    (r"chennai|madras", "Chennai"),
    (r"hyderabad", "Hyderabad"),
    (r"\bpune\b", "Pune"),
    (r"mumbai|bombay", "Mumbai"),
    (r"delhi|gurgaon|gurugram|noida|\bncr\b", "Delhi NCR"),
    (r"kolkata|calcutta", "Kolkata"),
    (r"ahmedabad", "Ahmedabad"),
    (r"jaipur", "Jaipur"),
    (r"\bkochi\b|\bcochin\b", "Kochi"),
    (r"lucknow", "Lucknow"),
    (r"chandigarh", "Chandigarh"),
]

INDIA_HINT = re.compile(
    r"\bindia\b|bengaluru|bangalore|chennai|hyderabad|\bpune\b|mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|coimbatore|jaipur|kochi|cochin",
    re.I,
)


# Names a provider can state outright. Matching is on the location text or a
# dedicated country field. A city or region alone does not select a country.
COUNTRY_NAMES = [
    "United Arab Emirates",
    "United Kingdom",
    "United States",
    "South Korea",
    "New Zealand",
    "Saudi Arabia",
    "Hong Kong",
    "Czech Republic",
    "Sri Lanka",
    "South Africa",
    "Costa Rica",
    "Puerto Rico",
    "Netherlands",
    "Switzerland",
    "Singapore",
    "Australia",
    "Indonesia",
    "Philippines",
    "Argentina",
    "Bangladesh",
    "Portugal",
    "Pakistan",
    "Malaysia",
    "Thailand",
    "Vietnam",
    "Germany",
    "Ireland",
    "Nigeria",
    "Finland",
    "Denmark",
    "Sweden",
    "Norway",
    "Belgium",
    "Austria",
    "Poland",
    "Romania",
    "Hungary",
    "Ukraine",
    "Taiwan",
    "Israel",
    "Turkey",
    "Brazil",
    "Mexico",
    "Canada",
    "France",
    "Spain",
    "Italy",
    "Japan",
    "China",
    "Kenya",
    "Egypt",
    "Qatar",
    "India",
]

COUNTRY_TOKENS = [
    (re.compile(r"\bU\.S\.A\.?\b|\bUSA\b|\bU\.S\.\b|\bUS\b", re.I), "United States"),
    (re.compile(r"\bU\.K\.\b|\bUK\b", re.I), "United Kingdom"),
    (re.compile(r"\bUAE\b", re.I), "United Arab Emirates"),
]

# Used only when a provider sends an ISO country code in its own country field.
ISO2 = {
    "ae": "United Arab Emirates",
    "ar": "Argentina",
    "at": "Austria",
    "au": "Australia",
    "be": "Belgium",
    "br": "Brazil",
    "ca": "Canada",
    "ch": "Switzerland",
    "cl": "Chile",
    "cn": "China",
    "co": "Colombia",
    "cz": "Czech Republic",
    "de": "Germany",
    "dk": "Denmark",
    "eg": "Egypt",
    "es": "Spain",
    "fi": "Finland",
    "fr": "France",
    "gb": "United Kingdom",
    "hk": "Hong Kong",
    "hu": "Hungary",
    "id": "Indonesia",
    "ie": "Ireland",
    "il": "Israel",
    "in": "India",
    "it": "Italy",
    "jp": "Japan",
    "ke": "Kenya",
    "kr": "South Korea",
    "mx": "Mexico",
    "my": "Malaysia",
    "ng": "Nigeria",
    "nl": "Netherlands",
    "no": "Norway",
    "nz": "New Zealand",
    "ph": "Philippines",
    "pl": "Poland",
    "pt": "Portugal",
    "qa": "Qatar",
    "ro": "Romania",
    "sa": "Saudi Arabia",
    "se": "Sweden",
    "sg": "Singapore",
    "th": "Thailand",
    "tr": "Turkey",
    "tw": "Taiwan",
    "ua": "Ukraine",
    "uk": "United Kingdom",
    "us": "United States",
    "vn": "Vietnam",
    "za": "South Africa",
}


def country_from_text(location: str) -> str | None:
    for pattern, label in COUNTRY_TOKENS:
        if pattern.search(location):
            return label
    lowered = location.lower()
    for name in sorted(COUNTRY_NAMES, key=len, reverse=True):
        if re.search(rf"\b{re.escape(name.lower())}\b", lowered):
            return name
    return None


def country_from_code(code: str | None) -> str | None:
    if not code:
        return None
    return ISO2.get(code.strip().lower())


def normalize_workplace(value: str | None) -> str | None:
    if not value:
        return None
    text = value.lower().replace("_", " ").replace("-", " ")
    if "remote" in text:
        return "remote"
    if "hybrid" in text:
        return "hybrid"
    if "on site" in text or "onsite" in text or "office" in text:
        return "onsite"
    return None


def classify_location(
    location: str,
    *,
    workplace: str | None = None,
    country_code: str | None = None,
    country_name: str | None = None,
    locality: str | None = None,
) -> dict:
    """Keep the posting. Set a country only when the provider states one.

    A bare remote location stays country-null. It is not marked open to India.
    """
    text = location or ""
    india = bool(INDIA_HINT.search(text)) or country_from_code(country_code) == "India" or country_name == "India"
    named = "India" if india else country_from_code(country_code) or None
    if named is None and country_name:
        named = country_from_text(country_name) or country_name.strip()[:80]
    if named is None:
        named = country_from_text(text)
    arrangement = normalize_workplace(workplace)
    if arrangement is None:
        if re.search(r"\bremote\b|\banywhere\b", text, re.I):
            arrangement = "remote"
        elif re.search(r"\bhybrid\b", text, re.I):
            arrangement = "hybrid"
        elif text.strip():
            arrangement = "onsite"
    india_city = next((label for pattern, label in INDIA_CITIES if india and re.search(pattern, text, re.I)), None)
    place = (locality or "").strip()
    if not place:
        place = text.split(",")[0].strip()
    if named and place.lower() == named.lower():
        place = ""
    if place.lower() in {"remote", "anywhere", "hybrid", "onsite", "on site"}:
        place = ""
    if india_city:
        city = india_city
    elif place:
        city = place[:80]
    elif arrangement == "remote" and india:
        city = "Remote India"
    elif arrangement == "remote":
        city = "Remote"
    elif named:
        city = named
    else:
        city = "Not stated"
    if india and arrangement == "remote":
        eligibility = "india"
    elif arrangement == "remote":
        eligibility = "not_stated"
    else:
        eligibility = None
    return {
        "city": city,
        "country": "India" if india else named,
        "work_arrangement": arrangement,
        "remote_eligibility": eligibility,
        "keep": True,
    }


def infer_experience(title: str, description: str) -> str:
    text = f"{title} {description}".lower()
    if re.search(r"fresher|new grad|\bgraduate\b|\bintern\b|0-1|0–1|\bentry\b", text):
        return "Fresher / 0-1 yr"
    if re.search(r"staff|principal|\blead\b|5\+|8\+|senior staff", text):
        return "5+ yrs"
    if re.search(r"senior|3-5|3–5|5 years|mid-senior", text):
        return "3-5 yrs"
    if re.search(r"junior|1-3|1–3|sde i|sde-1", text):
        return "1-3 yrs"
    return "Not stated"


def infer_type(title: str, employment: str | None = None) -> str:
    text = title.lower()
    kind = (employment or "").lower()
    if re.search(r"\bhackathon\b", text):
        return "hackathon"
    if re.search(r"\bresearch", text) and re.search(r"\bintern\b", text):
        return "research_internship"
    if re.search(r"\bresearch assistant\b", text):
        return "research_assistantship"
    if re.search(r"\bsummer student\b", text):
        return "research_internship"
    if re.search(r"\bapprentice(ship)?\b", text):
        return "apprenticeship"
    if re.search(r"\bgraduate program\b|\bgrad program\b", text):
        return "graduate_program"
    if re.search(r"\bdoctoral\b|\bphd\b", text):
        return "graduate_program"
    if re.search(r"\bstudentship\b|\bstudent programme\b|\bstudent program\b", text):
        return "internship"
    if re.search(r"\bintern\b", text) or re.search(r"\bintern\b", kind):
        return "internship"
    if re.search(r"\bvisiting\b", text) and re.search(r"\b(students?|programmes?|programs?)\b", text):
        return "visiting_program"
    if re.search(r"\bfellow(ship)?\b", text):
        return "fellowship"
    if re.search(r"\bscholarship\b", text):
        return "scholarship"
    return "job"


def india_eligibility(text: str) -> str | None:
    """Set only when the posting text itself states an India rule."""
    if re.search(r"not (open|eligible|available) to (candidates|applicants).{0,40}\bindia\b", text, re.I):
        return "stated_restricted"
    if re.search(
        r"(open to (candidates|applicants) (based )?in india|eligible to (work|apply) in india|applicants (from|in) india (are )?welcome)",
        text,
        re.I,
    ):
        return "stated_open"
    return None


def infer_role(title: str, description: str) -> str:
    """Conservative headline-based IT categorization; generic descriptions can mention IT in non-IT jobs."""
    text = title.casefold()
    if re.search(r"business develop|sales|recruiter|recruitment|talent acquisition|marketing manager", text):
        return "Not stated"
    rules = [
        (r"cyber.?security|security (engineer|analyst|architect|operations)|penetration test|infosec|application security", "Cybersecurity"),
        (r"\bqa\b|quality assurance engineer|software test|test engineer|test automation|\bsdet\b", "QA / Testing"),
        (r"\bit (support|analyst|engineer|administrator|specialist)\b|technical support engineer|service desk|help desk|sysadmin|system administrator|network administrator", "IT Support / Operations"),
        (r"product designer|\bux\b|\bui\b|interaction design|user experience", "Product / Design"),
        (r"machine learning|data (scien|engineer|analyst|architect)|\bml\b|\bai\b|analytics engineer|computer vision|\bnlp\b", "Data / AI / ML"),
        (r"devops|\bsre\b|site reliability|infrastructure engineer|systems engineer|cloud engineer|network engineer", "DevOps / SRE"),
        (r"frontend|front-end|full stack|full-stack|react developer|android|\bios\b|mobile developer|web developer", "Frontend / Full-Stack"),
        (r"backend|back-end|cloud|\bapi\b|distributed systems|platform engineer|database engineer", "Backend / Cloud"),
        (r"software|developer|programmer|\bsde\b|application engineer", "Software Engineering"),
    ]
    for pattern, label in rules:
        if re.search(pattern, text):
            return label
    # Generic engineering roles have insufficient title evidence. No inference from a
    # description such as 'works with software' in a finance or sales listing.
    return "Not stated"


def fingerprint(organization: str, title: str, city: str | None, deadline: str | None) -> str:
    def norm(value: str | None) -> str:
        return re.sub(r"[^a-z0-9]+", " ", (value or "").lower()).strip()

    raw = "|".join([norm(organization), norm(title), norm(city), norm(deadline), ""])
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def plain_text(value: str, limit: int = 700) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", " ", value, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", text).strip()[:limit]

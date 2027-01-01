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
    (r"navi mumbai", "Navi Mumbai"),
    (r"mumbai|bombay", "Mumbai"),
    (r"delhi|gurgaon|gurugram|noida|\bncr\b", "Delhi NCR"),
    (r"kolkata|calcutta", "Kolkata"),
    (r"ahmedabad", "Ahmedabad"),
    (r"jaipur", "Jaipur"),
    (r"\bkochi\b|\bcochin\b", "Kochi"),
    (r"lucknow", "Lucknow"),
    (r"chandigarh", "Chandigarh"),
    (r"\bindore\b", "Indore"),
    (r"bhubaneswar", "Bhubaneswar"),
    (r"visakhapatnam|\bvizag\b", "Visakhapatnam"),
    (r"\bnagpur\b", "Nagpur"),
    (r"\bsurat\b", "Surat"),
    (r"vadodara|\bbaroda\b", "Vadodara"),
    (r"mysuru|\bmysore\b", "Mysuru"),
    (r"mangaluru|\bmangalore\b", "Mangaluru"),
    (r"thiruvananthapuram|\btrivandrum\b", "Thiruvananthapuram"),
]

# Unambiguous state names. Punjab is omitted because it is also a Pakistani province.
INDIA_STATES = (
    "andhra pradesh",
    "arunachal pradesh",
    "assam",
    "bihar",
    "chhattisgarh",
    "goa",
    "gujarat",
    "haryana",
    "himachal pradesh",
    "jharkhand",
    "karnataka",
    "kerala",
    "madhya pradesh",
    "maharashtra",
    "manipur",
    "meghalaya",
    "mizoram",
    "nagaland",
    "odisha",
    "orissa",
    "rajasthan",
    "sikkim",
    "tamil nadu",
    "telangana",
    "tripura",
    "uttar pradesh",
    "uttarakhand",
    "west bengal",
)

INDIA_HINT = re.compile(
    r"\bindia\b|bengaluru|bangalore|chennai|hyderabad|\bpune\b|navi mumbai|mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|coimbatore|jaipur|kochi|cochin|indore|bhubaneswar|visakhapatnam|\bvizag\b|\bnagpur\b|\bsurat\b|vadodara|\bbaroda\b|mysuru|\bmysore\b|mangaluru|\bmangalore\b|thiruvananthapuram|\btrivandrum\b",
    re.I,
)

# A second place keeps a multi-location posting from collapsing to one country.
# A single foreign city, without a country name, does not assign that country.
OTHER_CITIES = [
    (re.compile(r"\blondon\b|\bmanchester\b", re.I), "United Kingdom"),
    (re.compile(r"\bnew york\b|\bnyc\b|\bsan francisco\b|\bseattle\b|\baustin\b", re.I), "United States"),
    (re.compile(r"\bberlin\b|\bmunich\b", re.I), "Germany"),
    (re.compile(r"\bparis\b", re.I), "France"),
    (re.compile(r"\bdublin\b", re.I), "Ireland"),
    (re.compile(r"\btoronto\b|\bvancouver\b", re.I), "Canada"),
    (re.compile(r"\bsydney\b|\bmelbourne\b", re.I), "Australia"),
    (re.compile(r"\bamsterdam\b", re.I), "Netherlands"),
    (re.compile(r"\bdubai\b", re.I), "United Arab Emirates"),
]


# Names a provider can state outright. Matching uses the location text or a
# dedicated country field. Listed Indian cities and states count as India.
# An unmatched city such as Indianapolis does not. ISO codes are read only
# from the provider country_code field.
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
    found = countries_mentioned(location)
    if not found:
        return None
    for name in sorted(COUNTRY_NAMES, key=len, reverse=True):
        if name in found:
            return name
    return sorted(found)[0]


def countries_mentioned(location: str) -> set[str]:
    found: set[str] = set()
    for pattern, label in COUNTRY_TOKENS:
        if pattern.search(location):
            found.add(label)
    lowered = location.lower()
    for name in COUNTRY_NAMES:
        if re.search(rf"\b{re.escape(name.lower())}\b", lowered):
            found.add(name)
    return found


def india_state(text: str) -> bool:
    lowered = text.lower()
    return any(re.search(rf"\b{re.escape(name)}\b", lowered) for name in INDIA_STATES)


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
    region: str | None = None,
) -> dict:
    """Keep the posting. Set a country only from explicit employer evidence.

    A bare remote location stays country-null. It is not marked open to India.
    Two countries, or an Indian city plus another place, stay unresolved.
    """
    primary = location or ""
    examined = " ".join(part.strip() for part in (primary, locality or "", region or "", country_name or "") if part and str(part).strip())
    india = bool(INDIA_HINT.search(examined)) or india_state(examined) or country_from_code(country_code) == "India" or (country_name or "").strip().lower() == "india"
    signals: set[str] = set(countries_mentioned(examined))
    coded = country_from_code(country_code)
    if coded:
        signals.add(coded)
    if india:
        signals.add("India")
    extra = [label for pattern, label in OTHER_CITIES if pattern.search(examined)]
    combined = set(signals)
    foreign = set(extra) - combined
    if signals and foreign:
        combined |= foreign
    elif len(set(extra)) >= 2:
        combined |= set(extra)
    multi = len(combined) >= 2
    named: str | None = None
    if not multi:
        if india:
            named = "India"
        elif coded:
            named = coded
        elif signals:
            named = country_from_text(examined) or next(iter(signals))
        elif country_name and country_name.strip():
            named = country_from_text(country_name) or country_name.strip()[:80]
    arrangement = normalize_workplace(workplace)
    if arrangement is None:
        if re.search(r"\bremote\b|\banywhere\b", examined, re.I):
            arrangement = "remote"
        elif re.search(r"\bhybrid\b", examined, re.I):
            arrangement = "hybrid"
        elif examined.strip():
            arrangement = "onsite"
    worldwide = bool(
        re.search(r"\b(worldwide|anywhere|work from anywhere)\b", examined, re.I)
        or re.search(r"\bremote\b.{0,40}\bglobal\b|\bglobal\b.{0,40}\bremote\b", examined, re.I)
    )
    india_city = next((label for pattern, label in INDIA_CITIES if india and not multi and re.search(pattern, examined, re.I)), None)
    place = (locality or "").strip()
    if not place:
        place = primary.split(",")[0].strip()
    if named and place.lower() == named.lower():
        place = ""
    if place.lower() in {"remote", "anywhere", "hybrid", "onsite", "on site", "worldwide"}:
        place = ""
    if multi:
        city = place[:80] if place else "Multiple"
    elif india_city:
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
    if multi:
        eligibility = "not_stated" if arrangement == "remote" else None
        location_class = "multi_country"
    elif india and arrangement == "remote":
        eligibility = "india"
        location_class = "india_remote"
    elif india and arrangement == "hybrid":
        eligibility = None
        location_class = "india_hybrid"
    elif india:
        eligibility = None
        location_class = "india_onsite"
    elif arrangement == "remote" and worldwide and named is None:
        eligibility = "not_stated"
        location_class = "worldwide_remote"
    elif arrangement == "remote" and named:
        eligibility = "not_stated"
        location_class = "restricted_remote"
    elif arrangement == "remote":
        eligibility = "not_stated"
        location_class = "unknown"
    elif named:
        eligibility = None
        location_class = "known_country"
    else:
        eligibility = None
        location_class = "unknown"
    return {
        "city": city,
        "country": None if multi else named,
        "work_arrangement": arrangement,
        "remote_eligibility": eligibility,
        "location_class": location_class,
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

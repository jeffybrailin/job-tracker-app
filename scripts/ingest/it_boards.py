"""Bounded IT employer candidates. Tokens are hypotheses, never active-source claims.

Each candidate is admitted only when the documented public board identifies the
expected employer and returns a valid listing response. No aggregators are scraped.
"""
from __future__ import annotations

# Names are the expected employers, not inferred from arbitrary board-token matches.
IT_BOARD_CANDIDATES = {
    ("greenhouse", "thoughtworks"): "Thoughtworks",
    ("greenhouse", "purestorage"): "Pure Storage",
    ("greenhouse", "nutanix"): "Nutanix",
    ("greenhouse", "docusign"): "DocuSign",
    ("greenhouse", "workato"): "Workato",
    ("greenhouse", "redis"): "Redis",
    ("greenhouse", "couchbase"): "Couchbase",
    ("greenhouse", "snyk"): "Snyk",
    ("greenhouse", "sentinelone"): "SentinelOne",
    ("greenhouse", "tenable"): "Tenable",
    ("greenhouse", "sonarsource"): "SonarSource",
    ("greenhouse", "sumologic"): "Sumo Logic",
    ("greenhouse", "cloudinary"): "Cloudinary",
    ("greenhouse", "veeamsoftware"): "Veeam Software",
    ("greenhouse", "circleci"): "CircleCI",
    ("greenhouse", "mulesoft"): "MuleSoft",
    ("greenhouse", "astronomer"): "Astronomer",
    ("greenhouse", "grafanalabs"): "Grafana Labs",
    ("greenhouse", "digitalocean"): "DigitalOcean",
    ("greenhouse", "epam"): "EPAM",
    ("greenhouse", "avalara"): "Avalara",
    ("greenhouse", "appian"): "Appian",
    ("greenhouse", "ivanti"): "Ivanti",
    ("smartrecruiters", "ServiceNow"): "ServiceNow",
    ("smartrecruiters", "Visa"): "Visa",
    ("smartrecruiters", "NielsenIQ"): "NielsenIQ",
    ("smartrecruiters", "Experian"): "Experian",
    ("smartrecruiters", "insightsoftware"): "insightsoftware",
    ("smartrecruiters", "SopraSteria"): "Sopra Steria",
    ("smartrecruiters", "Devoteam"): "Devoteam",
    ("smartrecruiters", "Endava"): "Endava",
    ("smartrecruiters", "Sutherland"): "Sutherland",
    ("smartrecruiters", "WesternDigital"): "Western Digital",
    ("smartrecruiters", "Sandisk"): "Sandisk",
}

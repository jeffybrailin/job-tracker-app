# AI providers

Resume import, tailoring and Career Coach start locally. Opt in for each feature and select Gemini, Groq, or Gemini followed by Groq. The last choice can send the same personal data to both services. Import sends extracted resume text, tailoring sends the summary, highlights and job description, and Coach sends generated notes. Pasted mail stays Gemini-only when AI is requested. Background Gmail sync has no new provider permissions.

Use server environment secrets GEMINI_API_KEY and/or GROQ_API_KEY. Never prefix them with NEXT_PUBLIC_. Deploy again after changing keys. No key is needed for local processing. Keep billing disabled if free usage is required and check quotas and data policies before sending personal information.

Models are gemini-3.1-flash-lite and openai/gpt-oss-120b. The former Groq Llama 3.3 70B model was [retired for Free and Developer tiers](https://console.groq.com/docs/deprecations); GPT-OSS is the supported replacement. Each provider gets at most one request per generation with a nine-second timeout. With both selected, missing keys, network failures, 408, 429, server errors and unusable JSON or rejected edits allow fallback. Authentication failures and explicit safety blocks stop external processing. ATS scoring remains local.

For a smoke test use a fictional resume. Check import, compare against a job description, and rephrase Coach notes for each configured provider. Confirm the reported source and check that the score for identical text is independent of provider. Remove both keys in a test deployment to verify local operation. Run npm test for mocked transport and validation tests.

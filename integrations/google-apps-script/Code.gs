/**
 * Grow Track recruitment mail sync.
 * Uses Gmail read-only access. It does not send, delete, label, or modify messages.
 * Store the credential in User Properties. Do not put a Supabase service-role key here.
 * Keep the phrase list aligned with src/lib/mail/recruiting.ts.
 */

var GROW_TRACK_PHRASES = [
  "not moving forward",
  "will not be moving forward",
  "regret to inform",
  "application was unsuccessful",
  "decided to move forward with other candidates",
  "pleased to offer",
  "delighted to offer",
  "offer letter",
  "compensation package",
  "reschedule",
  "rescheduled",
  "new interview time",
  "online assessment",
  "hackerrank",
  "hackerearth",
  "codility",
  "shl assessment",
  "coding challenge",
  "assessment link",
  "aptitude test",
  "written test",
  "coding test",
  "online test",
  "assessment round",
  "communication assessment",
  "language assessment",
  "coding assessment",
  "assessment test",
  "spoken language assessment",
  "interview",
  "phone screen",
  "technical round",
  "schedule a call",
  "hr round",
  "group discussion",
  "technical discussion",
  "placement drive",
  "campus placement",
  "campus recruitment",
  "placement cell",
  "application confirmation",
  "application received",
  "thank you for applying",
  "received your application",
  "we have received your application",
  "application submitted",
  "successfully submitted your ibm job application",
  "your ibm application",
  "application has been submitted successfully",
  "upload your",
  "submit your documents",
  "photo id",
  "transcript",
  "following up",
  "follow up",
  "just checking in",
  "wanted to check in",
  "application: next steps",
  "application next steps",
  "shortlisted",
];

var GROW_TRACK_MAX_CANDIDATES = 10;
var GROW_TRACK_SCAN_VERSION = "2";
var GROW_TRACK_MAX_MESSAGES = 10;
var GROW_TRACK_PROCESSED_LIMIT = 150;

/**
 * Hosts that may receive the Vercel automation bypass header.
 * Production aliases, including grow-track-go.vercel.app, are not in this list.
 * The bypass value lives in Script Properties, never in this file.
 */
var TRUSTED_PREVIEW_HOSTS = [
  "grow-track-git-feat-grow-track-ux-93a80d-jeffybrailins-projects.vercel.app",
  "grow-track-j50yf207o-jeffybrailins-projects.vercel.app",
  "grow-track-b7mywl02s-jeffybrailins-projects.vercel.app",
];

/**
 * Paste the endpoint and credential, run this once, then put the placeholders back.
 */
function install() {
  var endpoint = "PASTE_ENDPOINT_HERE";
  var credential = "PASTE_CREDENTIAL_HERE";
  connect(endpoint, credential);
}

function connect(endpoint, credential) {
  if (typeof endpoint !== "string" || typeof credential !== "string") {
    throw new Error("Pass the endpoint and the credential from Grow Track Settings.");
  }
  endpoint = endpoint.trim();
  credential = credential.trim();
  if (!isAllowedEndpoint_(endpoint)) {
    throw new Error("Use the Grow Track mail-ingest URL from Settings.");
  }
  var parts = credential.split(".");
  if (parts.length !== 2 || !/^[0-9a-f-]{36}$/i.test(parts[0]) || !/^[A-Za-z0-9_-]{32,128}$/.test(parts[1])) {
    throw new Error("The credential must be the value copied from Grow Track Settings.");
  }
  PropertiesService.getUserProperties().setProperties({
    GROW_TRACK_ENDPOINT: endpoint,
    GROW_TRACK_INTEGRATION_ID: parts[0],
    GROW_TRACK_SECRET: parts[1],
    GROW_TRACK_ENABLED: "true",
  });
  installTrigger_();
  Logger.log("Credential stored in user properties. Run testConnection, then syncRecruitingMail. Remove the credential from install().");
}

/**
 * Store a Vercel automation bypass in Script Properties, then delete this call from the editor.
 * The value is attached only when the endpoint host is in TRUSTED_PREVIEW_HOSTS.
 */
function setPreviewBypass(secret) {
  if (typeof secret !== "string") {
    throw new Error("Pass the Vercel automation bypass, store it, then remove it from the editor.");
  }
  secret = secret.trim();
  if (secret.length < 16 || /[\s"'<>]/.test(secret) || secret.indexOf("PASTE_") === 0) {
    throw new Error("Pass the Vercel automation bypass, store it, then remove it from the editor.");
  }
  PropertiesService.getScriptProperties().setProperty("GROW_TRACK_VERCEL_BYPASS", secret);
  Logger.log("Preview bypass stored in script properties. It is sent only to the trusted preview hosts.");
}

function clearPreviewBypass() {
  PropertiesService.getScriptProperties().deleteProperty("GROW_TRACK_VERCEL_BYPASS");
  Logger.log("Preview bypass removed from script properties.");
}

function pause() {
  PropertiesService.getUserProperties().setProperty("GROW_TRACK_ENABLED", "false");
  Logger.log("Paused. The trigger remains installed and will skip Gmail until resume().");
}

function resume() {
  PropertiesService.getUserProperties().setProperty("GROW_TRACK_ENABLED", "true");
  Logger.log("Resumed. The next trigger can read recruiting mail again.");
}

function disconnect() {
  try {
    postJson_({ kind: "disconnect" });
    Logger.log("Grow Track revoked the credential.");
  } catch (error) {
    Logger.log("Local disconnect finished. Also use Disconnect and revoke in Grow Track Settings.");
  }
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "syncRecruitingMail") {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  PropertiesService.getUserProperties().deleteAllProperties();
  Logger.log("Trigger removed and user properties cleared. Script properties were left in place. Run clearPreviewBypass() to remove a preview bypass. No Gmail messages were changed.");
}

function testConnection() {
  var response = postJson_({ kind: "test" });
  if (response.code === 200) {
    Logger.log("A signed test reached Grow Track. Gmail was not read, so Gmail is not connected yet.");
    return;
  }
  Logger.log("Test failed with status " + response.code);
}

function status() {
  var props = PropertiesService.getUserProperties();
  Logger.log(JSON.stringify({
    enabled: props.getProperty("GROW_TRACK_ENABLED") === "true",
    hasCredential: Boolean(props.getProperty("GROW_TRACK_SECRET")),
    lastSyncMs: props.getProperty("GROW_TRACK_LAST_SYNC") || "",
  }));
}

/**
 * Installable trigger entry point. Reads at most 10 recruiting messages.
 * Gmail read quota and the 6-minute Apps Script limit are why the batch stays small.
 */
function syncRecruitingMail() {
  var props = PropertiesService.getUserProperties();
  if (props.getProperty("GROW_TRACK_ENABLED") !== "true") {
    Logger.log("Sync skipped because the script is paused.");
    return;
  }
  if (!props.getProperty("GROW_TRACK_SECRET")) {
    Logger.log("Sync skipped because no credential is stored.");
    return;
  }
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) {
    Logger.log("Sync skipped because another run holds the lock.");
    return;
  }
  try {
    var started = Date.now();
    // A versioned, bounded historical scan finds older confirmations missed by
    // the previous short window. Keep the same fixed search bounds while paging.
    if (props.getProperty("GROW_TRACK_SCAN_VERSION") !== GROW_TRACK_SCAN_VERSION) {
      props.setProperty("GROW_TRACK_SCAN_VERSION", GROW_TRACK_SCAN_VERSION);
      props.setProperty("GROW_TRACK_SCAN_START", String(started - 119*24*60*60*1000));
      props.setProperty("GROW_TRACK_SCAN_END", String(started));
      props.setProperty("GROW_TRACK_SCAN_PAGE", "");
      props.setProperty("GROW_TRACK_PROCESSED", "[]");
    }
    var scanStart=Number(props.getProperty("GROW_TRACK_SCAN_START")||0);
    var scanEnd=Number(props.getProperty("GROW_TRACK_SCAN_END")||0);
    if(!scanStart||!scanEnd){
      scanStart=searchAfterDate_().getTime();scanEnd=started;
      props.setProperty("GROW_TRACK_SCAN_START",String(scanStart));
      props.setProperty("GROW_TRACK_SCAN_END",String(scanEnd));
    }
    var processed = readProcessed_();
    var pageToken=props.getProperty("GROW_TRACK_SCAN_PAGE");
    var options={q:searchQuery_(scanStart,scanEnd),maxResults:GROW_TRACK_MAX_CANDIDATES};
    if(pageToken)options.pageToken=pageToken;
    var found=Gmail.Users.Messages.list("me",options);
    var candidates=found.messages||[];
    var messages = [];
    for (var i = 0; i < candidates.length; i++) {
      if (Date.now() - started > 180000 || messages.length >= GROW_TRACK_MAX_MESSAGES) {
        break;
      }
      var messageId = candidates[i].id;
      if (processed.indexOf(messageId) !== -1) continue;
      var mail = Gmail.Users.Messages.get("me", messageId, {format:"full"});
      if(Number(mail.internalDate)<Date.now()-120*24*60*60*1000)continue;
      var headers = mail.payload.headers || [];
      var subject = header_(headers, "subject").slice(0, 180);
      var snippet = snippetFrom_(plainText_(mail.payload) || mail.snippet || "");
      if (!isRecruiting_(subject + "\n" + snippet)) continue;
      var sender = header_(headers, "from").slice(0, 240);
      messages.push({
        message_id: messageId,
        thread_id: mail.threadId,
        received_at: new Date(Number(mail.internalDate)).toISOString(),
        sender: sender,
        subject: subject,
        snippet: snippet,
      });
    }
    var response = postJson_({ kind: "sync", messages: messages });
    if (response.code !== 200) {
      Logger.log("Sync was not accepted. Status " + response.code + ". The checkpoint was left unchanged.");
      return;
    }
    messages.forEach(function (message) {
      processed.push(message.message_id);
    });
    props.setProperty("GROW_TRACK_PROCESSED", JSON.stringify(processed.slice(-GROW_TRACK_PROCESSED_LIMIT)));
    if(i>=candidates.length){
      if(found.nextPageToken)props.setProperty("GROW_TRACK_SCAN_PAGE",String(found.nextPageToken));
      else {
        props.setProperty("GROW_TRACK_LAST_SYNC",String(scanEnd));
        props.setProperty("GROW_TRACK_SCAN_START","");
        props.setProperty("GROW_TRACK_SCAN_END","");
        props.setProperty("GROW_TRACK_SCAN_PAGE","");
      }
    }
    Logger.log("Mailbox sync accepted. Messages sent: " + messages.length + ". Message text was not written to the log.");
  } catch(error) {
    props.setProperty("GROW_TRACK_SCAN_PAGE","");
    Logger.log("Recruitment sync interrupted; the next trigger retries. No mail content logged.");
  } finally {
    lock.releaseLock();
  }
}

function installTrigger_() {
  var found = false;
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() !== "syncRecruitingMail") return;
    if (found) {
      ScriptApp.deleteTrigger(trigger);
      return;
    }
    found = true;
  });
  if (!found) {
    ScriptApp.newTrigger("syncRecruitingMail").timeBased().everyMinutes(15).create();
    Logger.log("Installed one 15-minute trigger.");
    return;
  }
  Logger.log("The 15-minute trigger is already installed. No second trigger was created.");
}

function searchQuery_(fromMs,toMs) {
  var start = Math.floor((fromMs||searchAfterDate_().getTime())/1000);
  var end = Math.ceil((toMs||Date.now())/1000);
  return "-in:spam -in:trash -in:sent -in:drafts {label:GrowTrack subject:round subject:shortlisted subject:application subject:interview subject:assessment subject:aptitude subject:placement subject:recruitment subject:\"written test\" subject:\"group discussion\" subject:offer subject:rescheduled subject:transcript subject:\"following up\" subject:\"coding challenge\" subject:ibm subject:capgemini subject:tcs subject:infosys subject:zoho subject:accenture subject:cognizant subject:hackerearth subject:shl subject:superset} after:" + start + " before:" + end;
}

function searchAfterDate_() {
  var last = Number(PropertiesService.getUserProperties().getProperty("GROW_TRACK_LAST_SYNC") || 0);
  var now = Date.now();
  var start = last > 0 ? last - 24 * 60 * 60 * 1000 : now - 2 * 24 * 60 * 60 * 1000;
  var oldest = now - 7 * 24 * 60 * 60 * 1000;
  if (start < oldest) start = oldest;
  return new Date(start);
}

function header_(headers, name) {
  var item = headers.find(function (h) { return h.name.toLowerCase() === name; });
  return item ? item.value : "";
}

function plainText_(part) {
  if (part.filename || part.mimeType === "message/rfc822") return "";
  if (part.mimeType === "text/plain" && part.body && part.body.data) {
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(part.body.data)).getDataAsString();
  }
  var parts = part.parts || [];
  for (var i = 0; i < parts.length; i++) {
    var text = plainText_(parts[i]);
    if (text) return text;
  }
  return "";
}

function keepLink_(raw) {
  var trimmed = String(raw || "").replace(/[),.;]+$/, "");
  var match = trimmed.match(/^https:\/\/([^\/?#]+)([^\s]*)$/i);
  if (!match || trimmed.length > 180 || trimmed.indexOf("@") !== -1) return "[link omitted]";
  var host = match[1].toLowerCase();
  if (!/^(?:meet\.google\.com|teams\.microsoft\.com|(?:[\w-]+\.)?zoom\.us|(?:[\w-]+\.)?hackerrank\.com|(?:[\w-]+\.)?hackerearth\.com|(?:[\w-]+\.)?shl\.com|(?:[\w-]+\.)?joinsuperset\.com|(?:[\w-]+\.)?codility\.com)$/.test(host)) return "[link omitted]";
  return trimmed;
}

function snippetFrom_(plain) {
  var raw = String(plain || "");
  var text = raw.slice(0, 24000)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(?:p|div|tr|td|li|br)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/\r/g, "\n");
  var lines = text.split("\n"), kept = [], skipValue = false;
  var schedule = /\b(?:date|time|schedule|reporting|test slot|deadline|postponed|cancelled|canceled|rescheduled|today|tomorrow|IST|UTC|GMT|Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b|\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b|\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b/i;
  for(var i=0;i<lines.length;i++){
    if(/^\s*>|^\s*On .+ wrote:/i.test(lines[i]))break;
    if(/^\s*-+\s*Forwarded message/i.test(lines[i]))continue;
    if(!lines[i].trim())continue;
    if(skipValue){skipValue=false;if(!schedule.test(lines[i]))continue;}
    if(/\b(?:password|passcode|otp|access token|login id|user\s*name|candidate id|verification code|secret|pin)\b/i.test(lines[i])){skipValue=/[:=]\s*$|^\s*(?:password|passcode|otp|login id|user\s*name|candidate id|verification code|access token|secret|pin)\s*$/i.test(lines[i]);continue;}
    var clean=lines[i].replace(/https?:\/\/\S+/gi,keepLink_).replace(/\s+/g," ").trim();
    if(clean)kept.push(clean);
  }
  var all=kept.join(" ");
  if(all.length<=400&&raw.length<=24000)return all;
  var timing=kept.filter(function(line){return schedule.test(line);});
  var intro=kept.filter(function(line){return !schedule.test(line);}).join(" ").slice(0,145);
  var combined=[intro].concat(timing).filter(Boolean).join(" ");
  if(timing.length&&combined.length<=400&&raw.length<=24000)return combined;
  var marker=" [Schedule details incomplete; check email]";
  if(timing.length||raw.length>24000)return all.slice(0,400-marker.length)+marker;
  return all.slice(0,400);
}

function isRecruiting_(text) {
  var lower = String(text || "").toLowerCase();
  if (/\b(?:round\s*[-:#]?\s*\d{1,2}|(?:first|second|third|final|1st|2nd|3rd)[ -]round)\b/.test(lower) &&
      /\b(?:invited|invitation|attend|shortlisted|assessment|test|scheduled|aptitude|recruitment|hiring|selection|cancelled|canceled|postponed)\b/.test(lower)) return true;
  return GROW_TRACK_PHRASES.some(function (phrase) {
    return lower.indexOf(phrase) !== -1;
  });
}

function readProcessed_() {
  var raw = PropertiesService.getUserProperties().getProperty("GROW_TRACK_PROCESSED") || "[]";
  try {
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(function (id) { return typeof id === "string"; }).slice(-GROW_TRACK_PROCESSED_LIMIT);
  } catch (error) {
    return [];
  }
}

function postJson_(payload) {
  var props = PropertiesService.getUserProperties();
  var endpoint = props.getProperty("GROW_TRACK_ENDPOINT");
  var integrationId = props.getProperty("GROW_TRACK_INTEGRATION_ID");
  var secret = props.getProperty("GROW_TRACK_SECRET");
  if (!endpoint || !integrationId || !secret) {
    throw new Error("Run install() before testing or syncing.");
  }
  var raw = JSON.stringify(payload);
  var timestamp = String(Math.floor(Date.now() / 1000));
  var nonce = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "").slice(0, 8);
  var signatureBytes = Utilities.computeHmacSha256Signature(timestamp + "." + nonce + "." + raw, secret);
  var signature = Utilities.base64EncodeWebSafe(signatureBytes).replace(/=+$/g, "");
  var headers = {
    "x-grow-track-integration": integrationId,
    "x-grow-track-timestamp": timestamp,
    "x-grow-track-nonce": nonce,
    "x-grow-track-signature": signature,
  };
  var bypass = previewBypassFor_(endpoint);
  if (bypass) {
    headers["x-vercel-protection-bypass"] = bypass;
  }
  var response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    payload: raw,
    followRedirects: false,
    muteHttpExceptions: true,
    headers: headers,
  });
  return { code: response.getResponseCode() };
}

function previewBypassFor_(endpoint) {
  if (!isTrustedPreviewEndpoint_(endpoint)) return "";
  var scriptProperties = PropertiesService.getScriptProperties();
  var userProperties = PropertiesService.getUserProperties();
  return scriptProperties.getProperty("GROW_TRACK_VERCEL_BYPASS")
    || scriptProperties.getProperty("VERCEL_BYPASS_SECRET")
    || userProperties.getProperty("VERCEL_BYPASS_SECRET")
    || "";
}

function isTrustedPreviewEndpoint_(endpoint) {
  var match = String(endpoint || "").match(/^https:\/\/([^\/]+)\/api\/agents\/mail-ingest$/i);
  if (!match) return false;
  var host = match[1].toLowerCase();
  for (var i = 0; i < TRUSTED_PREVIEW_HOSTS.length; i++) {
    if (host === TRUSTED_PREVIEW_HOSTS[i]) return true;
  }
  return false;
}

function isAllowedEndpoint_(endpoint) {
  return /^https:\/\/[^ ]+\/api\/agents\/mail-ingest$/.test(endpoint) ||
    /^http:\/\/localhost(?::\d+)?\/api\/agents\/mail-ingest$/.test(endpoint) ||
    /^http:\/\/127\.0\.0\.1(?::\d+)?\/api\/agents\/mail-ingest$/.test(endpoint);
}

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
  "pleased to offer",
  "delighted to offer",
  "offer letter",
  "compensation package",
  "reschedule",
  "rescheduled",
  "new interview time",
  "online assessment",
  "hackerrank",
  "codility",
  "coding challenge",
  "assessment link",
  "interview",
  "phone screen",
  "technical round",
  "schedule a call",
  "application received",
  "thank you for applying",
  "received your application",
  "we have received your application",
  "upload your",
  "submit your documents",
  "photo id",
  "transcript",
  "following up",
  "follow up",
  "just checking in",
  "wanted to check in",
];

var GROW_TRACK_MAX_THREADS = 8;
var GROW_TRACK_MAX_MESSAGES = 10;
var GROW_TRACK_PROCESSED_LIMIT = 150;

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
  Logger.log("Trigger removed and user properties cleared. No Gmail messages were changed.");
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
    var processed = readProcessed_();
    var threads = GmailApp.search(searchQuery_(), 0, GROW_TRACK_MAX_THREADS);
    var messages = [];
    for (var i = 0; i < threads.length; i++) {
      if (Date.now() - started > 180000 || messages.length >= GROW_TRACK_MAX_MESSAGES) {
        break;
      }
      var newest = threads[i].getMessages().pop();
      if (!newest) continue;
      var messageId = newest.getId();
      if (processed.indexOf(messageId) !== -1) continue;
      var subject = String(newest.getSubject() || "").slice(0, 180);
      var snippet = snippetFrom_(newest);
      if (!isRecruiting_(subject + "\n" + snippet)) continue;
      var sender = String(newest.getFrom() || "").slice(0, 240);
      messages.push({
        message_id: messageId,
        received_at: newest.getDate().toISOString(),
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
    props.setProperty("GROW_TRACK_LAST_SYNC", String(Date.now()));
    Logger.log("Mailbox sync accepted. Messages sent: " + messages.length + ". Message text was not written to the log.");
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
  }
}

function searchQuery_() {
  var day = Utilities.formatDate(searchAfterDate_(), Session.getScriptTimeZone(), "yyyy/MM/dd");
  return "(label:GrowTrack OR subject:application OR subject:interview OR subject:assessment OR subject:offer OR subject:rescheduled OR subject:transcript OR subject:\"following up\" OR subject:\"coding challenge\") after:" + day;
}

function searchAfterDate_() {
  var last = Number(PropertiesService.getUserProperties().getProperty("GROW_TRACK_LAST_SYNC") || 0);
  var now = Date.now();
  var start = last > 0 ? last - 24 * 60 * 60 * 1000 : now - 2 * 24 * 60 * 60 * 1000;
  var oldest = now - 7 * 24 * 60 * 60 * 1000;
  if (start < oldest) start = oldest;
  return new Date(start);
}

function snippetFrom_(message) {
  var plain = "";
  try {
    plain = message.getPlainBody() || "";
  } catch (error) {
    plain = "";
  }
  var lines = String(plain).replace(/\r/g, "\n").split("\n");
  var kept = [];
  for (var i = 0; i < lines.length; i++) {
    if (/^>/.test(lines[i]) || /^On .+ wrote:$/.test(lines[i])) break;
    kept.push(lines[i]);
    if (kept.join(" ").length > 500) break;
  }
  return kept.join(" ").replace(/\s+/g, " ").trim().slice(0, 400);
}

function isRecruiting_(text) {
  var lower = String(text || "").toLowerCase();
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
  var response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    payload: raw,
    followRedirects: false,
    muteHttpExceptions: true,
    headers: {
      "x-grow-track-integration": integrationId,
      "x-grow-track-timestamp": timestamp,
      "x-grow-track-nonce": nonce,
      "x-grow-track-signature": signature,
    },
  });
  return { code: response.getResponseCode() };
}

function isAllowedEndpoint_(endpoint) {
  return /^https:\/\/[^ ]+\/api\/agents\/mail-ingest$/.test(endpoint) ||
    /^http:\/\/localhost(?::\d+)?\/api\/agents\/mail-ingest$/.test(endpoint) ||
    /^http:\/\/127\.0\.0\.1(?::\d+)?\/api\/agents\/mail-ingest$/.test(endpoint);
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";

const settingsPath = process.env.PHASE2J_LOCAL_SETTINGS_FILE;
const dbContainer = process.env.PHASE2J_DB_CONTAINER;
const mode = process.env.PHASE2J_MODE ?? "full";

assert.ok(settingsPath, "PHASE2J_LOCAL_SETTINGS_FILE is required");
assert.ok(dbContainer, "PHASE2J_DB_CONTAINER is required");
assert.match(dbContainer, /^supabase_db_[a-z0-9-]+$/i);
assert.ok(["full", "missing-hmac"].includes(mode), "Unsupported PHASE2J_MODE");

const settings = JSON.parse(await readFile(settingsPath, "utf8"));
const apiUrl = requireLocalUrl(settings.apiUrl, "Supabase API");
const appUrl = requireLocalUrl(
  process.env.PHASE2J_APP_URL
    ?? (mode === "missing-hmac" ? settings.noHmacAppUrl : settings.appUrl),
  "Next.js app",
);
const fixtureDir = path.dirname(settingsPath);

const cookieJar = new Map();
const supabase = createServerClient(apiUrl, settings.anonKey, {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
  cookies: {
    getAll() {
      return [...cookieJar].map(([name, value]) => ({ name, value }));
    },
    setAll(cookies) {
      for (const cookie of cookies) cookieJar.set(cookie.name, cookie.value);
    },
  },
});

const { error: signInError } = await supabase.auth.signInWithPassword({
  email: settings.qaEmail,
  password: settings.qaPassword,
});
assert.ifError(signInError);
assert.ok(cookieJar.size > 0, "Authenticated SSR cookies were not created");

if (mode === "full") {
  await runFullFlow();
  console.log("PHASE2J_APP_FLOW=PASS");
} else {
  await runMissingHmacFlow();
  console.log("PHASE2J_MISSING_HMAC=PASS");
}

async function runFullFlow() {
  assert.equal(queryPhotoUrl(), null, "QA person must start without a photo");
  assert.equal(queryObjectCountForPerson(), 0, "QA person must start without Storage objects");

  const firstBytes = await readFile(path.join(fixtureDir, "qa-photo-1.png"));
  const firstPath = await prepareAndUpload(firstBytes);
  const firstConfirmation = await appJson("POST", photoEndpoint(), {
    filePath: firstPath,
    expectedPhotoUrl: null,
  });
  assert.equal(firstConfirmation.status, 200, firstConfirmation.text);
  assert.equal(queryPhotoUrl(), firstPath);
  assert.equal(queryIntentStatus(firstPath), "active");
  assert.equal(queryStorageObjectCount(firstPath), 1);

  const pageResponse = await appFetch(`/pessoas/${settings.personId}`);
  assert.equal(pageResponse.status, 200);
  const pageHtml = await pageResponse.text();
  assert.match(pageHtml, /Pessoa QA Foto Final/);
  assert.ok(
    pageHtml.includes("profile-photos") || pageHtml.includes(firstPath),
    "Person page did not render photo data",
  );

  const { data: signedData, error: signedError } = await supabase.storage
    .from("profile-photos")
    .createSignedUrl(firstPath, 60);
  assert.ifError(signedError);
  const signedResponse = await fetch(signedData.signedUrl);
  assert.equal(signedResponse.status, 200);
  assert.match(signedResponse.headers.get("content-type") ?? "", /^image\/png/);
  assert.ok((await signedResponse.arrayBuffer()).byteLength > 0);

  const retryConfirmation = await appJson("POST", photoEndpoint(), {
    filePath: firstPath,
    expectedPhotoUrl: null,
  });
  assert.equal(retryConfirmation.status, 200, retryConfirmation.text);
  assert.equal(queryPhotoUrl(), firstPath);
  assert.equal(queryIntentStatus(firstPath), "active");

  const secondBytes = await readFile(path.join(fixtureDir, "qa-photo-2.png"));
  const secondPath = await prepareAndUpload(secondBytes);
  const replacement = await appJson("POST", photoEndpoint(), {
    filePath: secondPath,
    expectedPhotoUrl: firstPath,
  });
  assert.equal(replacement.status, 200, replacement.text);
  assert.equal(queryPhotoUrl(), secondPath);
  assert.equal(queryIntentStatus(secondPath), "active");
  assert.equal(queryIntentStatus(firstPath), "obsolete");
  assert.equal(queryStorageObjectCount(firstPath), 0, "Previous object was not deleted");
  assert.equal(queryStorageObjectCount(secondPath), 1);

  const truncatedBytes = await readFile(path.join(fixtureDir, "qa-photo-truncated.png"));
  const truncatedPath = await prepareAndUpload(truncatedBytes);
  const truncatedConfirmation = await appJson("POST", photoEndpoint(), {
    filePath: truncatedPath,
    expectedPhotoUrl: secondPath,
  });
  assert.equal(truncatedConfirmation.status, 400, truncatedConfirmation.text);
  assert.match(truncatedConfirmation.text, /corrompido|truncado/i);
  assert.equal(queryPhotoUrl(), secondPath, "Truncated image changed the person pointer");
  assert.equal(queryIntentStatus(secondPath), "active");
  assert.equal(queryIntentStatus(truncatedPath), "pending");
  assert.equal(queryStorageObjectCount(truncatedPath), 1);

  const removal = await appJson("DELETE", photoEndpoint(), {
    expectedPhotoUrl: secondPath,
  });
  assert.equal(removal.status, 200, removal.text);
  assert.equal(queryPhotoUrl(), null);
  assert.equal(queryIntentStatus(secondPath), "obsolete");
  assert.equal(queryStorageObjectCount(secondPath), 0, "Removed photo still exists physically");

  console.log("VALID_UPLOAD_CONFIRMATION=PASS");
  console.log("SIGNED_IMAGE_DOWNLOAD=PASS");
  console.log("CONFIRMATION_RETRY=PASS");
  console.log("REPLACEMENT_AND_OLD_OBJECT_CLEANUP=PASS");
  console.log("TRUNCATED_IMAGE_REJECTION_WITHOUT_LINK=PASS");
  console.log("REMOVAL_AND_PHYSICAL_DELETE=PASS");
}

async function runMissingHmacFlow() {
  assert.equal(queryPhotoUrl(), null, "QA person must have no active photo before missing-HMAC test");
  const bytes = await readFile(path.join(fixtureDir, "qa-photo-1.png"));
  const filePath = await prepareAndUpload(bytes);
  const confirmation = await appJson("POST", photoEndpoint(), {
    filePath,
    expectedPhotoUrl: null,
  });
  assert.equal(confirmation.status, 500, confirmation.text);
  assert.match(confirmation.text, /HMAC ausente|Configura.*ausente/i);
  assert.equal(queryPhotoUrl(), null, "Missing HMAC configuration changed the person pointer");
  assert.equal(queryIntentStatus(filePath), "pending");
  assert.equal(queryStorageObjectCount(filePath), 1);
}

async function prepareAndUpload(bytes) {
  const prepared = await appJson("POST", `${photoEndpoint()}/prepare`, { ext: "png" });
  assert.equal(prepared.status, 200, prepared.text);
  assert.match(
    prepared.body.filePath,
    new RegExp(`^${settings.churchId}/${settings.personId}/[0-9a-f-]+\\.png$`, "i"),
  );

  const { error } = await supabase.storage.from("profile-photos").upload(
    prepared.body.filePath,
    bytes,
    { contentType: "image/png", upsert: false },
  );
  assert.ifError(error);
  return prepared.body.filePath;
}

function photoEndpoint() {
  return `/api/pessoas/${settings.personId}/photo`;
}

async function appJson(method, pathname, body) {
  const response = await appFetch(pathname, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = {};
  }
  return { status: response.status, text, body: parsed };
}

function appFetch(pathname, init = {}) {
  const headers = new Headers(init.headers);
  headers.set(
    "cookie",
    [...cookieJar].map(([name, value]) => `${name}=${value}`).join("; "),
  );
  return fetch(`${appUrl}${pathname}`, { ...init, headers, redirect: "manual" });
}

function queryPhotoUrl() {
  const value = queryScalar(
    `select coalesce(photo_url, '') from public.people where id = '${sql(settings.personId)}'::uuid`,
  );
  return value || null;
}

function queryIntentStatus(filePath) {
  return queryScalar(
    `select status from public.person_photo_intents where file_path = '${sql(filePath)}'`,
  );
}

function queryStorageObjectCount(filePath) {
  return Number(queryScalar(
    `select count(*) from storage.objects where bucket_id = 'profile-photos' and name = '${sql(filePath)}'`,
  ));
}

function queryObjectCountForPerson() {
  const prefix = `${settings.churchId}/${settings.personId}/%`;
  return Number(queryScalar(
    `select count(*) from storage.objects where bucket_id = 'profile-photos' and name like '${sql(prefix)}'`,
  ));
}

function queryScalar(statement) {
  return execFileSync(
    "docker",
    [
      "exec",
      dbContainer,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      statement,
    ],
    { encoding: "utf8", windowsHide: true },
  ).trim();
}

function requireLocalUrl(value, label) {
  const parsed = new URL(value);
  assert.ok(
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost",
    `${label} must be local`,
  );
  return parsed.origin;
}

function sql(value) {
  return String(value).replaceAll("'", "''");
}

// api/entry.ts
import dotenv from "dotenv";
import path2 from "path";

// server/app.ts
import path from "path";
import { readFileSync } from "node:fs";
import { getFirestore } from "firebase-admin/firestore";
import { ZodError as ZodError2 } from "zod";
import express from "express";
import { GoogleGenAI } from "@google/genai";
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "gen-lang-client-0316658005",
  appId: "1:228872921462:web:b2842482ad9cf929e15a57",
  apiKey: "AIzaSyB15peQtu_Gt0XzcIKBPI7fIdEW6tkZtw4",
  authDomain: "gen-lang-client-0316658005.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-shonchoyinvoicem-18188bda-30f1-4b0c-bb42-3736728ee62f",
  storageBucket: "gen-lang-client-0316658005.firebasestorage.app",
  messagingSenderId: "228872921462",
  measurementId: "",
  oAuthClientId: "228872921462-h18c7vggddrog2ana6ibtuokisi7kh5n.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// services/firebaseTarget.ts
var HOSTED_PROJECT_ID = "gen-lang-client-0316658005";
var STAGING_MARKER_FILE = "shonchoy-staging-target.json";
var PRODUCTION_MARKER_FILE = "shonchoy-production-target.json";
var DEMO_PROJECT_ID = "demo-shonchoy";
var DEFAULT_FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
var DEFAULT_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
var HOSTED_OPT_IN = "1";
var BLOCKED_EMULATOR_HOST_MARKERS = [
  "googleapis.com",
  "firebaseio.com",
  "firebaseapp.com",
  "firebasestorage.app",
  HOSTED_PROJECT_ID
];
function resolveFirebaseTarget(env) {
  const production = env.NODE_ENV === "production";
  const allowHosted = env.SHONCHOY_ALLOW_HOSTED_FIREBASE === HOSTED_OPT_IN;
  const deployTarget = env.SHONCHOY_FIREBASE_TARGET;
  if (deployTarget && deployTarget !== "staging" && deployTarget !== "production") {
    throw new Error("Invalid SHONCHOY_FIREBASE_TARGET.");
  }
  const stagingConfigured = env.SHONCHOY_STAGING_PROJECT_ID || env.SHONCHOY_STAGING_DATABASE_ID || env.SHONCHOY_STAGING_CLIENT_CONFIG;
  if (deployTarget === "staging") {
    if (!production || allowHosted || present(env.FIRESTORE_EMULATOR_HOST) || present(env.FIREBASE_AUTH_EMULATOR_HOST)) {
      throw new Error("Staging Firebase requires a production build/runtime without emulator hosts or hosted opt-in.");
    }
    return resolveStagingFirebaseTarget(env);
  }
  if (stagingConfigured || env.VERCEL_ENV === "preview") {
    throw new Error("A staging/preview build must explicitly select SHONCHOY_FIREBASE_TARGET=staging.");
  }
  if (production) return hostedTarget(false);
  const firestoreHost = present(env.FIRESTORE_EMULATOR_HOST);
  const authHost = present(env.FIREBASE_AUTH_EMULATOR_HOST);
  if (allowHosted) {
    if (firestoreHost || authHost) {
      throw new Error(
        "SHONCHOY_ALLOW_HOSTED_FIREBASE=1 cannot be combined with FIRESTORE_EMULATOR_HOST or FIREBASE_AUTH_EMULATOR_HOST. Unset the emulator variables to use the hosted Firebase project, or unset SHONCHOY_ALLOW_HOSTED_FIREBASE to stay on the local emulators."
      );
    }
    return hostedTarget(true);
  }
  const firestoreEmulatorHost = assertEmulatorHost(
    firestoreHost ?? DEFAULT_FIRESTORE_EMULATOR_HOST,
    "FIRESTORE_EMULATOR_HOST"
  );
  const authEmulatorHost = assertEmulatorHost(
    authHost ?? DEFAULT_AUTH_EMULATOR_HOST,
    "FIREBASE_AUTH_EMULATOR_HOST"
  );
  const demoProjectId = DEMO_PROJECT_ID;
  if (demoProjectId === HOSTED_PROJECT_ID || demoProjectId === firebase_applet_config_default.projectId) {
    throw new Error("The local Firebase project must not be the hosted project.");
  }
  return {
    mode: "emulator",
    projectId: DEMO_PROJECT_ID,
    firestoreEmulatorHost,
    authEmulatorHost,
    explicitHostedOptIn: false,
    clientConfig: {
      apiKey: "demo-shonchoy-api-key",
      appId: "demo-shonchoy",
      authDomain: "localhost",
      projectId: DEMO_PROJECT_ID
    }
  };
}
function applyEmulatorEnvironment(env, target) {
  if (target.mode !== "emulator") return;
  const firestoreEmulatorHost = target.firestoreEmulatorHost;
  const authEmulatorHost = target.authEmulatorHost;
  env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;
  env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
  env.GCLOUD_PROJECT = target.projectId;
  env.GOOGLE_CLOUD_PROJECT = target.projectId;
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  delete env.FIREBASE_CONFIG;
  if (env.GCLOUD_PROJECT === HOSTED_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT === firebase_applet_config_default.projectId || firestoreEmulatorHost.includes(HOSTED_PROJECT_ID) || authEmulatorHost.includes(HOSTED_PROJECT_ID)) {
    throw new Error(
      "Refusing to start a non-production process against the hosted Firebase project. Use the local emulators, or set SHONCHOY_ALLOW_HOSTED_FIREBASE=1."
    );
  }
}
function splitEmulatorHost(hostPort) {
  const match = /^([^:/\s]+):(\d+)$/.exec(hostPort.trim());
  const port = match ? Number(match[2]) : NaN;
  if (!match || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${hostPort} is not a valid emulator host:port value.`);
  }
  return { host: match[1], port };
}
function hostedTarget(explicitHostedOptIn) {
  return {
    mode: "hosted",
    projectId: firebase_applet_config_default.projectId,
    firestoreDatabaseId: firebase_applet_config_default.firestoreDatabaseId,
    explicitHostedOptIn,
    clientConfig: firebase_applet_config_default
  };
}
function present(value) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : void 0;
}
function assertEmulatorHost(hostPort, name) {
  const { host } = splitEmulatorHost(hostPort);
  const lowered = host.toLowerCase();
  if (BLOCKED_EMULATOR_HOST_MARKERS.some((marker) => lowered.includes(marker))) {
    throw new Error(
      `${name} points at a hosted Firebase endpoint. Non-production Shonchoy stays on the local emulators unless SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
    );
  }
  return hostPort;
}
function resolveStagingFirebaseTarget(env) {
  const projectId = env.SHONCHOY_STAGING_PROJECT_ID;
  const databaseId = env.SHONCHOY_STAGING_DATABASE_ID;
  if (!projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || [HOSTED_PROJECT_ID, firebase_applet_config_default.projectId, DEMO_PROJECT_ID].includes(projectId)) {
    throw new Error("Staging requires a distinct, valid Firebase project ID.");
  }
  if (!databaseId || !/^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(databaseId)) {
    throw new Error("Staging requires an explicit Firestore database ID.");
  }
  let config;
  try {
    config = JSON.parse(env.SHONCHOY_STAGING_CLIENT_CONFIG ?? "");
  } catch {
    throw new Error("Staging Firebase public web config is missing or invalid JSON.");
  }
  if (!config || config.projectId !== projectId || config.authDomain !== `${projectId}.firebaseapp.com` || typeof config.apiKey !== "string" || !config.apiKey.trim() || config.apiKey === firebase_applet_config_default.apiKey || typeof config.appId !== "string" || !/^1:\d+:web:[a-z0-9]+$/i.test(config.appId) || config.appId === firebase_applet_config_default.appId || Object.keys(config).some((key) => !["projectId", "authDomain", "apiKey", "appId"].includes(key))) {
    throw new Error("Staging web config must match the isolated project and contain only projectId, authDomain, apiKey and appId.");
  }
  return {
    mode: "hosted",
    staging: true,
    explicitHostedOptIn: false,
    projectId,
    firestoreDatabaseId: databaseId,
    clientConfig: { projectId, authDomain: config.authDomain, apiKey: config.apiKey, appId: config.appId }
  };
}

// server/productionFirebase.ts
function resolveProductionRuntime(target, env, readBuildMarker) {
  let marker;
  try {
    marker = readBuildMarker();
  } catch (err) {
    if (err.code !== "ENOENT") {
      throw new Error("Unable to read Shonchoy Firebase production build marker.", { cause: err });
    }
  }
  const isProductionHosted = target.mode === "hosted" && !target.staging && target.projectId === HOSTED_PROJECT_ID;
  if (!isProductionHosted) {
    if (env.SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON) {
      throw new Error("Refusing production Admin credentials outside a production runtime.");
    }
    return null;
  }
  let built;
  try {
    built = JSON.parse(marker ?? "");
  } catch {
    throw new Error("Production requires a matching browser build marker. Rebuild with the production target.");
  }
  const expectedDatabaseId = target.firestoreDatabaseId ?? firebase_applet_config_default.firestoreDatabaseId;
  if (built?.projectId !== target.projectId || built?.databaseId !== expectedDatabaseId) {
    throw new Error("Production browser and Admin Firebase project/database do not match.");
  }
  for (const key of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT"]) {
    if (env[key] && env[key] !== target.projectId) {
      throw new Error("Production Firebase conflicts with the runtime project environment.");
    }
  }
  if (env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON) {
    throw new Error("Refusing staging Admin credentials on the production runtime.");
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(env.SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON ?? "");
  } catch {
    throw new Error("Dedicated production Admin credential is missing or invalid JSON.");
  }
  if (serviceAccount?.type !== "service_account" || serviceAccount?.project_id !== HOSTED_PROJECT_ID || serviceAccount.project_id !== target.projectId || typeof serviceAccount.client_email !== "string" || !serviceAccount.client_email.endsWith(`@${HOSTED_PROJECT_ID}.iam.gserviceaccount.com`) || typeof serviceAccount.private_key !== "string" || !serviceAccount.private_key.startsWith("-----BEGIN PRIVATE KEY-----")) {
    throw new Error("Production Admin credential must belong to the production Firebase project.");
  }
  return {
    projectId: target.projectId,
    clientEmail: serviceAccount.client_email,
    privateKey: serviceAccount.private_key
  };
}

// server/stagingFirebase.ts
function resolveStagingRuntime(target, env, readBuildMarker) {
  let marker;
  try {
    marker = readBuildMarker();
  } catch (err) {
    if (err.code !== "ENOENT") {
      throw new Error("Unable to read Shonchoy Firebase build marker.", { cause: err });
    }
  }
  if (target.mode !== "hosted" || !target.staging) {
    if (marker !== void 0 || env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON) {
      throw new Error("Refusing staging assets or Admin credentials outside a staging runtime.");
    }
    return null;
  }
  let built;
  try {
    built = JSON.parse(marker ?? "");
  } catch {
    throw new Error("Staging requires a matching browser build marker. Rebuild with the staging target.");
  }
  if (built?.projectId !== target.projectId || built?.databaseId !== target.firestoreDatabaseId) {
    throw new Error("Staging browser and Admin Firebase project/database do not match.");
  }
  for (const key of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT"]) {
    if (env[key] && env[key] !== target.projectId) {
      throw new Error("Staging Firebase conflicts with the runtime project environment.");
    }
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON ?? "");
  } catch {
    throw new Error("Dedicated staging Admin credential is missing or invalid JSON.");
  }
  if (serviceAccount?.type !== "service_account" || serviceAccount?.project_id !== target.projectId || typeof serviceAccount.client_email !== "string" || !serviceAccount.client_email.endsWith(`@${target.projectId}.iam.gserviceaccount.com`) || typeof serviceAccount.private_key !== "string" || !serviceAccount.private_key.startsWith("-----BEGIN PRIVATE KEY-----")) {
    throw new Error("Staging Admin credential must belong to the dedicated staging Firebase project.");
  }
  const privateKey = serviceAccount.private_key.includes("\\n") ? serviceAccount.private_key.replace(/\\n/g, "\n") : serviceAccount.private_key;
  return { projectId: target.projectId, clientEmail: serviceAccount.client_email, privateKey };
}

// server/restoreLedger.ts
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";

// domain/money.ts
function toPoisha(taka) {
  return Math.round(Number(taka) * 100);
}
function fromPoisha(poisha) {
  return Number(poisha) / 100;
}

// domain/invoiceMath.ts
function normalizeVatRate(vatRate) {
  const num = Number(vatRate);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.min(100, Math.max(0, num)) * 100) / 100;
}
function lineTotalPoisha(quantity, unitPriceTaka) {
  const qty = Math.trunc(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return qty * toPoisha(unitPriceTaka);
}
function computeInvoiceTotals(lines, vatRatePercent = 0) {
  const subtotalPoisha = lines.reduce(
    (sum2, line) => sum2 + lineTotalPoisha(line.quantity, line.price),
    0
  );
  const vatRate = normalizeVatRate(vatRatePercent);
  const subtotal = fromPoisha(subtotalPoisha);
  const vat = Math.round(subtotal * (vatRate / 100) * 100) / 100;
  const vatPoisha = toPoisha(vat);
  const totalPoisha = subtotalPoisha + vatPoisha;
  return {
    subtotalPoisha,
    vatPoisha,
    totalPoisha,
    subtotal,
    vat,
    vatRate,
    total: fromPoisha(totalPoisha)
  };
}
function collectedTaka(invoice2) {
  if (typeof invoice2.amountPaid === "number") return invoice2.amountPaid;
  return invoice2.paid ? Number(invoice2.total || 0) : 0;
}

// server/restoreLedger.ts
import { z } from "zod";
var id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
var text = (max) => z.string().min(1).max(max);
var date = z.iso.datetime({ offset: true }).transform((value) => Timestamp.fromDate(new Date(value)));
var method = z.enum(["cash", "bkash", "nagad"]);
var amount = z.number().min(0).max(2e9);
var invoiceLine = z.object({
  itemId: id,
  name: text(160),
  sku: text(64),
  quantity: z.int().positive().max(1e7),
  price: amount.positive()
});
var item = z.object({
  id,
  name: text(160),
  sku: text(64),
  category: text(80),
  quantity: z.int().min(0).max(1e7),
  price: amount.positive(),
  lowStockThreshold: z.int().min(1).max(1e6),
  updatedAt: date,
  archived: z.boolean().optional()
});
var customer = z.object({
  id,
  name: text(160),
  phone: z.string().max(40),
  email: z.string().max(254).optional(),
  currentAddress: z.string().max(300),
  addressHistory: z.array(z.object({
    address: z.string().max(300),
    recordedAt: z.iso.datetime({ offset: true }),
    note: z.string().optional()
  })).max(50),
  createdAt: date,
  updatedAt: date,
  archived: z.boolean().optional()
});
var invoice = z.object({
  id,
  invoiceNumber: text(64),
  customerId: id,
  customerName: text(160),
  customerPhone: z.string().max(40).default(""),
  customerAddress: z.string().max(300).default(""),
  items: z.array(invoiceLine).min(1).max(50),
  subtotal: amount,
  vatRate: z.number().min(0).max(100),
  vat: amount,
  total: amount,
  paid: z.boolean(),
  amountPaid: amount.optional(),
  paymentMethod: z.union([method, z.literal("")]).default(""),
  cancelled: z.boolean().optional(),
  cancelledAt: date.optional(),
  creditNoteNumber: z.string().max(64).optional(),
  createdAt: date
});
var payment = z.object({
  id,
  invoiceId: id,
  invoiceNumber: text(64),
  customerName: text(160),
  method,
  transactionId: text(64),
  amount: amount.positive(),
  status: z.enum(["completed", "pending", "failed"]),
  createdAt: date,
  // An export may include the listener's unclassified-row marker. Do not let
  // Zod strip it and silently restore the row using fallback method/status.
  needsReview: z.literal(false).optional()
});
var creditNote = z.object({
  id,
  number: text(64),
  invoiceId: id,
  invoiceNumber: text(64),
  customerName: text(160),
  total: amount,
  collected: amount,
  refundMethod: z.union([method, z.null()]).optional(),
  reason: z.string().max(300).optional(),
  lines: z.array(invoiceLine).min(1).max(50).optional(),
  createdAt: date
});
var backup = z.object({
  // v1 backups omit version; v2 carries credit notes and opening movements.
  version: z.union([z.literal(1), z.literal(2)]).optional().default(1),
  businessProfile: z.object({ uid: id }),
  exportedAt: date,
  items: z.array(item),
  customers: z.array(customer),
  invoices: z.array(invoice),
  payments: z.array(payment),
  creditNotes: z.array(creditNote).optional().default([])
});
var RestoreConflict = class extends Error {
};
function assertUnique(values, label) {
  const seen = /* @__PURE__ */ new Set();
  for (const value of values) {
    const key = value.trim().toUpperCase();
    if (!key || seen.has(key)) {
      throw new RestoreConflict(`The backup contains a duplicate or empty ${label}.`);
    }
    seen.add(key);
  }
}
function sameLines(left, right) {
  return left.length === right.length && left.every((line, index) => {
    const other = right[index];
    return line.itemId === other.itemId && line.name === other.name && line.sku === other.sku && line.quantity === other.quantity && toPoisha(line.price) === toPoisha(other.price);
  });
}
function validateBackupIntegrity(data) {
  assertUnique(data.items.map((row) => row.id), "item ids");
  assertUnique(data.customers.map((row) => row.id), "customer ids");
  assertUnique(data.invoices.map((row) => row.id), "invoice ids");
  assertUnique(data.invoices.map((row) => row.invoiceNumber), "invoice numbers");
  assertUnique(data.payments.map((row) => row.id), "payment ids");
  assertUnique(data.creditNotes.map((row) => row.id), "credit-note ids");
  assertUnique(data.creditNotes.map((row) => row.number), "credit-note numbers");
  const itemIds = new Set(data.items.map((row) => row.id));
  const customerIds = new Set(data.customers.map((row) => row.id));
  const invoiceById = new Map(data.invoices.map((row) => [row.id, row]));
  const completedByInvoice = /* @__PURE__ */ new Map();
  const paymentHistoryByInvoice = /* @__PURE__ */ new Set();
  for (const payment2 of data.payments) {
    const invoice2 = invoiceById.get(payment2.invoiceId);
    if (!invoice2) throw new RestoreConflict("A receipt refers to a missing invoice.");
    if (payment2.invoiceNumber !== invoice2.invoiceNumber || payment2.customerName !== invoice2.customerName) {
      throw new RestoreConflict(`A receipt does not match invoice ${invoice2.invoiceNumber}.`);
    }
    paymentHistoryByInvoice.add(payment2.invoiceId);
    if (payment2.status === "completed") {
      completedByInvoice.set(
        payment2.invoiceId,
        (completedByInvoice.get(payment2.invoiceId) || 0) + toPoisha(payment2.amount)
      );
    }
  }
  const collectedByInvoice = /* @__PURE__ */ new Map();
  for (const invoice2 of data.invoices) {
    if (!customerIds.has(invoice2.customerId)) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} refers to a missing customer.`);
    }
    for (const line of invoice2.items) {
      if (!itemIds.has(line.itemId)) {
        throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} refers to a missing inventory item.`);
      }
    }
    const totals = computeInvoiceTotals(invoice2.items, invoice2.vatRate);
    if (toPoisha(invoice2.subtotal) !== totals.subtotalPoisha || toPoisha(invoice2.vat) !== totals.vatPoisha || toPoisha(invoice2.total) !== totals.totalPoisha) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} totals do not match its line items.`);
    }
    const receiptSum = completedByInvoice.get(invoice2.id) || 0;
    const hasPaymentHistory = paymentHistoryByInvoice.has(invoice2.id);
    const collected = invoice2.amountPaid === void 0 ? hasPaymentHistory ? receiptSum : invoice2.paid ? totals.totalPoisha : 0 : toPoisha(invoice2.amountPaid);
    if (receiptSum > collected) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} completed receipts exceed its recorded collected amount.`);
    }
    if (collected < 0 || collected > totals.totalPoisha) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} has an invalid collected amount.`);
    }
    if (invoice2.paid !== (collected === totals.totalPoisha)) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} paid status does not match its receipts.`);
    }
    invoice2.amountPaid = fromPoisha(collected);
    collectedByInvoice.set(invoice2.id, collected);
  }
  const creditNoteByInvoice = /* @__PURE__ */ new Map();
  for (const note of data.creditNotes) {
    const invoice2 = invoiceById.get(note.invoiceId);
    if (!invoice2) throw new RestoreConflict("A credit note refers to a missing invoice.");
    if (invoice2.cancelled !== true || invoice2.creditNoteNumber !== note.number || note.invoiceNumber !== invoice2.invoiceNumber || note.customerName !== invoice2.customerName) {
      throw new RestoreConflict(`Credit note ${note.number} does not match its cancelled invoice.`);
    }
    if (creditNoteByInvoice.has(note.invoiceId)) {
      throw new RestoreConflict(`Invoice ${invoice2.invoiceNumber} has multiple credit notes.`);
    }
    const collected = collectedByInvoice.get(invoice2.id) || 0;
    if (toPoisha(note.total) !== toPoisha(invoice2.total) || toPoisha(note.collected) !== collected) {
      throw new RestoreConflict(`Credit note ${note.number} amounts do not match its invoice.`);
    }
    if (collected > 0 && !note.refundMethod) {
      throw new RestoreConflict(`Credit note ${note.number} is missing its refund method.`);
    }
    if (note.lines && !sameLines(note.lines, invoice2.items)) {
      throw new RestoreConflict(`Credit note ${note.number} lines do not match its invoice.`);
    }
    note.lines = invoice2.items.map((line) => ({ ...line }));
    creditNoteByInvoice.set(note.invoiceId, note);
  }
  for (const invoice2 of data.invoices) {
    if ((invoice2.cancelled === true || invoice2.creditNoteNumber) && !creditNoteByInvoice.has(invoice2.id)) {
      throw new RestoreConflict(`Cancelled invoice ${invoice2.invoiceNumber} is missing its credit note.`);
    }
  }
}
async function restoreLedger(db, uid, raw) {
  const parsed = backup.safeParse(raw);
  if (!parsed.success) {
    if (parsed.error.issues.some(({ path: path3 }) => path3[0] === "payments" && path3[2] === "needsReview")) {
      throw new RestoreConflict("This backup contains payments that need review. No records were restored. Keep this file for review, and use a verified backup for a full restore.");
    }
    throw parsed.error;
  }
  const data = parsed.data;
  if (data.businessProfile.uid !== uid) throw new RestoreConflict("Choose a backup belonging to this shop.");
  validateBackupIntegrity(data);
  const writes = [];
  const add = (collection, row, extra = {}) => {
    const { id: id3, ...fields } = row;
    writes.push({ path: collection + "/" + id3, fields: { ...fields, ...extra, ownerId: uid } });
  };
  for (const row of data.items) add("items", row, { createdAt: row.updatedAt });
  for (const row of data.customers) add("customers", row);
  for (const row of data.invoices) add("invoices", row, { updatedAt: row.createdAt });
  const invoices = new Set(data.invoices.map((row) => row.id));
  for (const row of data.payments) {
    if (!invoices.has(row.invoiceId)) throw new RestoreConflict("A receipt refers to a missing invoice.");
    const { needsReview: _needsReview, ...paymentRecord } = row;
    add("payments", paymentRecord);
    if (row.status === "completed") {
      const key = createHash("sha256").update(row.transactionId.trim().toUpperCase()).digest("hex");
      writes.push({ path: `users/${uid}/paymentKeys/${key}`, fields: {
        invoiceId: row.invoiceId,
        amount: row.amount,
        method: row.method,
        paymentId: row.id
      } });
    }
  }
  for (const row of data.creditNotes) {
    if (!invoices.has(row.invoiceId)) {
      throw new RestoreConflict("A credit note refers to a missing invoice.");
    }
    add("creditNotes", row);
  }
  for (const row of data.items) {
    const movementId = createHash("sha256").update(`restore-opening:${uid}:${row.id}`).digest("hex").slice(0, 32);
    writes.push({
      path: `stockMovements/mov-${movementId}`,
      fields: {
        ownerId: uid,
        itemId: row.id,
        kind: "opening",
        from: 0,
        to: row.quantity,
        delta: row.quantity,
        ref: null,
        reason: "opening",
        createdAt: data.exportedAt
      }
    });
  }
  const maxSequence = data.invoices.reduce((max, row) => {
    const match = /(\d+)$/.exec(row.invoiceNumber);
    const sequence = match ? Number(match[1]) - 1e3 : 0;
    return Number.isFinite(sequence) && sequence > max ? sequence : max;
  }, 0);
  const counterPath = `users/${uid}/counters/invoice`;
  writes.push({
    path: counterPath,
    // Deterministic so an identical backup keeps the same restore fingerprint.
    fields: { value: maxSequence, updatedAt: data.exportedAt }
  });
  if (new Set(writes.map((w) => w.path)).size !== writes.length)
    throw new RestoreConflict("The backup contains duplicate record or payment identifiers.");
  const MAX_TRANSACTION_WRITES = 500;
  if (writes.length + 1 > MAX_TRANSACTION_WRITES) {
    throw new RestoreConflict(
      `This backup needs ${writes.length + 1} writes, above Firestore's ${MAX_TRANSACTION_WRITES}-write transaction limit. Split the export or contact support before restoring.`
    );
  }
  const fingerprint2 = createHash("sha256").update(JSON.stringify(writes)).digest("hex");
  const receipt = db.doc(`users/${uid}/restores/${fingerprint2}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(receipt)).exists) return { restored: false };
    for (const collection of ["items", "customers", "invoices", "payments", "creditNotes"]) {
      const records = await tx.get(db.collection(collection).where("ownerId", "==", uid).limit(1));
      if (!records.empty) throw new RestoreConflict("Full restore requires an empty shop ledger.");
    }
    const keyWrites = writes.filter((write) => write.path.includes("/paymentKeys/"));
    const existingKeys = /* @__PURE__ */ new Set();
    if (keyWrites.length) {
      const snapshots = await tx.getAll(...keyWrites.map((write) => db.doc(write.path)));
      for (const [index, snap] of snapshots.entries()) {
        if (!snap.exists) continue;
        const write = keyWrites[index];
        if (Object.entries(write.fields).some(([field, value]) => snap.get(field) !== value)) {
          throw new RestoreConflict("A payment retry key conflicts with this backup.");
        }
        existingKeys.add(write.path);
      }
    }
    const counterRef = db.doc(counterPath);
    const leftover = await tx.get(counterRef);
    for (const write of writes) {
      if (existingKeys.has(write.path) || write.path === counterPath) continue;
      tx.create(db.doc(write.path), write.fields);
    }
    const leftoverValue = Number(leftover.get("value"));
    const counter = writes.find((write) => write.path === counterPath).fields;
    if (!leftover.exists) {
      tx.create(counterRef, counter);
    } else if (!(Number.isInteger(leftoverValue) && leftoverValue >= Number(counter.value))) {
      tx.set(counterRef, counter);
    }
    tx.create(receipt, { restoredAt: Timestamp.now() });
    return { restored: true };
  });
}

// server/httpGuards.ts
function bucketId(uid, scope, bucket) {
  const raw = `${uid}_${scope}_${bucket}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 700);
}
function createMemoryRateLimitStore() {
  const hits = /* @__PURE__ */ new Map();
  return {
    async consume({ uid, scope, windowMs, max, now }) {
      const bucket = Math.floor(now / windowMs);
      const id3 = bucketId(uid, scope, bucket);
      if (hits.size >= 1e4) {
        for (const [key, value] of hits) if (value.expiresAt <= now) hits.delete(key);
      }
      if (!hits.has(id3) && hits.size >= 1e4) {
        throw new Error("Rate limit memory store capacity exceeded");
      }
      const entry = hits.get(id3);
      const count = entry && entry.expiresAt > now ? entry.count : 0;
      if (count >= max) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1e3)) };
      }
      hits.set(id3, { count: count + 1, expiresAt: (bucket + 1) * windowMs });
      return { ok: true };
    }
  };
}
function createFirestoreRateLimitStore(db) {
  return {
    async consume({ uid, scope, windowMs, max, now }) {
      const bucket = Math.floor(now / windowMs);
      const ref = db.collection("rateLimits").doc(bucketId(uid, scope, bucket));
      const expiresAt = new Date((bucket + 1) * windowMs);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const count = snap.exists ? Number(snap.data()?.count || 0) : 0;
        if (count >= max) {
          return {
            ok: false,
            retryAfterSec: Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1e3))
          };
        }
        tx.set(ref, { count: count + 1, expiresAt, scope, uid }, { merge: true });
        return { ok: true };
      });
    }
  };
}
function createRateLimiter(options) {
  const store = options.store ?? createMemoryRateLimitStore();
  const now = options.now ?? Date.now;
  const localStore = options.localStore;
  const onStoreError = options.onStoreError ?? "fail-closed";
  const reject = (res, retryAfterSec) => {
    res.setHeader("Retry-After", String(retryAfterSec));
    return res.status(429).json({
      error: "Too many requests. Please wait and try again.",
      code: "shonchoy/rate-limited"
    });
  };
  return async (req, res, next) => {
    const uid = options.key(req);
    if (!uid) return next();
    const input = {
      uid,
      scope: options.scope,
      windowMs: options.windowMs,
      max: options.max,
      now: now()
    };
    if (localStore) {
      let localDecision;
      try {
        localDecision = await localStore.consume(input);
      } catch (error) {
        (options.onStoreFailure ?? defaultRateLimitFailureLog)(error, {
          uid,
          scope: options.scope
        });
        return res.status(503).json({
          error: "Rate limit service unavailable. Please try again.",
          code: "shonchoy/rate-limit-unavailable"
        });
      }
      if (localDecision.ok === false) return reject(res, localDecision.retryAfterSec);
    }
    store.consume(input).then((decision) => {
      if (decision.ok === false) return reject(res, decision.retryAfterSec);
      return next();
    }).catch((error) => {
      if (onStoreError === "fail-open") {
        (options.onStoreFailure ?? defaultRateLimitFailureLog)(error, {
          uid,
          scope: options.scope
        });
        return next();
      }
      if (onStoreError === "fail-closed") {
        return res.status(503).json({
          error: "Rate limit service unavailable. Please try again.",
          code: "shonchoy/rate-limit-unavailable"
        });
      }
      const _exhaustive = onStoreError;
      return next(_exhaustive);
    });
  };
}
function defaultRateLimitFailureLog(_error, meta) {
  console.warn(
    JSON.stringify({
      type: "ratelimit-unavailable",
      scope: meta.scope,
      uid: meta.uid
    })
  );
}
var contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com",
  "frame-src https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://docs.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Violations are posted to the API and logged, so the report-only period
  // produces evidence before enforcement is switched on.
  "report-uri /api/v1/csp-reports"
].join("; ");
function securityHeaders(options) {
  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (options.production) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      res.setHeader(
        options.enforceCsp ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
        contentSecurityPolicy
      );
    }
    next();
  };
}

// server/ledger/adminStore.ts
import {
  FieldPath,
  FieldValue as FieldValue6,
  Timestamp as Timestamp2
} from "firebase-admin/firestore";

// domain/ledgerKeys.ts
import { createHash as createHash2 } from "node:crypto";
function sha256Hex(value) {
  return createHash2("sha256").update(value, "utf8").digest("hex");
}
function invoiceRequestKey(requestId2) {
  return sha256Hex(requestId2.trim().slice(0, 128));
}
function paymentTransactionKey(transactionId) {
  return sha256Hex(transactionId.trim().slice(0, 64).toUpperCase());
}
function normalizeTransactionId(transactionId) {
  return transactionId.trim().slice(0, 64).toUpperCase();
}

// services/paymentCollections.ts
var PAYMENT_METHODS = ["cash", "bkash", "nagad"];
function hasRecognizedPaymentFields(status, method2) {
  return (status === "completed" || status === "pending" || status === "failed") && (method2 === "cash" || method2 === "bkash" || method2 === "nagad");
}
function completedReceipts(payments) {
  const seen = /* @__PURE__ */ new Set();
  return payments.filter((payment2) => {
    if (payment2.needsReview || payment2.status !== "completed" || !hasRecognizedPaymentFields(payment2.status, payment2.method) || seen.has(payment2.id)) return false;
    seen.add(payment2.id);
    return true;
  });
}
function sumCollectedByMethod(receipts) {
  const cents = { cash: 0, bkash: 0, nagad: 0 };
  for (const p of completedReceipts(receipts)) cents[p.method] += Math.round(p.amount * 100);
  return { cash: cents.cash / 100, bkash: cents.bkash / 100, nagad: cents.nagad / 100 };
}
function sumRefundedByMethod(creditNotes) {
  const cents = { cash: 0, bkash: 0, nagad: 0 };
  const seen = /* @__PURE__ */ new Set();
  for (const note of creditNotes) {
    if (seen.has(note.id)) continue;
    seen.add(note.id);
    const collected = Math.round(Number(note.collected || 0) * 100);
    if (note.refundMethod && PAYMENT_METHODS.includes(note.refundMethod) && collected > 0) {
      cents[note.refundMethod] += collected;
    }
  }
  return { cash: cents.cash / 100, bkash: cents.bkash / 100, nagad: cents.nagad / 100 };
}
function toMethodCents(values) {
  return {
    cash: Math.round(values.cash * 100),
    bkash: Math.round(values.bkash * 100),
    nagad: Math.round(values.nagad * 100)
  };
}
function collectionSummaryFromCents(collected, refunded) {
  const net = {
    cash: collected.cash - refunded.cash,
    bkash: collected.bkash - refunded.bkash,
    nagad: collected.nagad - refunded.nagad
  };
  const total = (c) => (c.cash + c.bkash + c.nagad) / 100;
  return {
    collectedByMethod: {
      cash: collected.cash / 100,
      bkash: collected.bkash / 100,
      nagad: collected.nagad / 100
    },
    refundedByMethod: {
      cash: refunded.cash / 100,
      bkash: refunded.bkash / 100,
      nagad: refunded.nagad / 100
    },
    netByMethod: {
      cash: net.cash / 100,
      bkash: net.bkash / 100,
      nagad: net.nagad / 100
    },
    collectedTotal: total(collected),
    refundedTotal: total(refunded),
    netTotal: total(net)
  };
}

// services/invoiceBalance.ts
function due(invoice2) {
  if (invoice2.cancelled) return 0;
  return Math.max(0, Math.round((invoice2.total - collectedTaka(invoice2)) * 100) / 100);
}

// services/dayEndReport.ts
var REPORT_TIME_ZONE = "Asia/Dhaka";
var dhakaParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});
function parts(d) {
  return Object.fromEntries(dhakaParts.formatToParts(d).map((p) => [p.type, p.value]));
}
function dhakaDay(d) {
  const p = parts(typeof d === "string" ? new Date(d) : d);
  return `${p.year}-${p.month}-${p.day}`;
}
function dhakaDayRange(day) {
  const start = /* @__PURE__ */ new Date(`${day}T00:00:00+06:00`);
  const end = new Date(start.getTime() + 864e5);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}
var toCents = (amount2) => Math.round((Number(amount2) || 0) * 100);
var fromCents = (cents) => cents / 100;
var sum = (list, pick) => fromCents(list.reduce((s, x) => s + toCents(pick(x)), 0));
function buildDayEndReport(day, invoices, payments, creditNotes = []) {
  const dayInvoices = invoices.filter((inv) => dhakaDay(inv.createdAt) === day).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const dayCreditNotes = creditNotes.filter((cn) => dhakaDay(cn.createdAt) === day).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const dayPayments = completedReceipts(
    payments.filter(
      (p) => !p.needsReview && p.status === "completed" && dhakaDay(p.createdAt) === day
    )
  ).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const grossByMethod = sumCollectedByMethod(dayPayments);
  const refundedByMethod = sumRefundedByMethod(dayCreditNotes);
  const collectedByMethod = {
    cash: fromCents(toCents(grossByMethod.cash) - toCents(refundedByMethod.cash)),
    bkash: fromCents(toCents(grossByMethod.bkash) - toCents(refundedByMethod.bkash)),
    nagad: fromCents(toCents(grossByMethod.nagad) - toCents(refundedByMethod.nagad))
  };
  const salesTotal = sum(dayInvoices, (inv) => inv.total);
  const creditNotesTotal = sum(dayCreditNotes, (cn) => cn.total);
  const grossCollected = sum(dayPayments, (p) => p.amount);
  const refundedTotal = toCents(refundedByMethod.cash) + toCents(refundedByMethod.bkash) + toCents(refundedByMethod.nagad);
  return {
    day,
    salesTotal,
    creditNotesTotal,
    netSalesTotal: fromCents(toCents(salesTotal) - toCents(creditNotesTotal)),
    invoiceCount: dayInvoices.length,
    creditNoteCount: dayCreditNotes.length,
    collectedTotal: fromCents(toCents(grossCollected) - refundedTotal),
    collectedByMethod,
    refundedByMethod,
    paymentCount: dayPayments.length,
    remainingOnDayInvoices: sum(dayInvoices, due),
    invoices: dayInvoices,
    payments: dayPayments,
    creditNotes: dayCreditNotes
  };
}

// services/ledgerRecords.ts
function toIsoString(value, fallbackIso) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  return fallbackIso || (/* @__PURE__ */ new Date()).toISOString();
}
function invoiceFromRecord(id3, data) {
  const method2 = String(data.paymentMethod || "");
  return {
    id: id3,
    invoiceNumber: String(data.invoiceNumber || ""),
    customerId: data.customerId ? String(data.customerId) : void 0,
    customerName: String(data.customerName || ""),
    customerPhone: data.customerPhone ? String(data.customerPhone) : void 0,
    customerAddress: data.customerAddress ? String(data.customerAddress) : void 0,
    items: Array.isArray(data.items) ? data.items.map((line) => ({
      itemId: String(line.itemId || ""),
      name: String(line.name || ""),
      sku: String(line.sku || ""),
      quantity: Number(line.quantity || 0),
      price: Number(line.price || 0)
    })) : [],
    subtotal: Number(data.subtotal || 0),
    vatRate: Number(data.vatRate || 0),
    vat: Number(data.vat || 0),
    total: Number(data.total || 0),
    paid: Boolean(data.paid),
    amountPaid: typeof data.amountPaid === "number" ? data.amountPaid : void 0,
    paymentMethod: method2 === "bkash" || method2 === "nagad" || method2 === "cash" ? method2 : void 0,
    cancelled: data.cancelled === true,
    cancelledAt: data.cancelledAt ? toIsoString(data.cancelledAt) : void 0,
    creditNoteNumber: data.creditNoteNumber ? String(data.creditNoteNumber) : void 0,
    createdAt: toIsoString(data.createdAt)
  };
}
function paymentFromRecord(id3, data) {
  const method2 = String(data.method || "cash");
  const status = String(data.status || "completed");
  return {
    ...hasRecognizedPaymentFields(data.status, data.method) ? {} : { needsReview: true },
    id: id3,
    invoiceId: String(data.invoiceId || ""),
    invoiceNumber: String(data.invoiceNumber || ""),
    customerName: String(data.customerName || ""),
    method: method2 === "bkash" || method2 === "nagad" || method2 === "cash" ? method2 : "cash",
    transactionId: String(data.transactionId || ""),
    amount: Number(data.amount || 0),
    status: status === "completed" || status === "pending" || status === "failed" ? status : "completed",
    createdAt: toIsoString(data.createdAt)
  };
}
function creditNoteFromRecord(id3, data) {
  const method2 = String(data.refundMethod || "");
  return {
    id: id3,
    number: String(data.number || ""),
    invoiceId: String(data.invoiceId || ""),
    invoiceNumber: String(data.invoiceNumber || ""),
    customerName: String(data.customerName || ""),
    total: Number(data.total || 0),
    collected: Number(data.collected || 0),
    lines: Array.isArray(data.lines) ? data.lines.map((line) => ({
      itemId: String(line.itemId || ""),
      name: String(line.name || ""),
      sku: String(line.sku || ""),
      quantity: Number(line.quantity || 0),
      price: Number(line.price || 0)
    })) : void 0,
    refundMethod: method2 === "bkash" || method2 === "nagad" || method2 === "cash" ? method2 : null,
    reason: data.reason ? String(data.reason) : void 0,
    createdAt: toIsoString(data.createdAt)
  };
}

// server/ledger/errors.ts
var LedgerError = class extends Error {
  constructor(code, message, status = 409, details) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
};
function isLedgerError(error) {
  return error instanceof LedgerError;
}
function assertNever(value, message = "Unhandled union member") {
  throw new Error(`${message}: ${String(value)}`);
}

// server/ledger/txHelpers.ts
import {
  FieldValue
} from "firebase-admin/firestore";

// server/ledger/recordHelpers.ts
import { createHash as createHash3, randomUUID } from "node:crypto";
var INVOICE_SEQUENCE_BASE = 1e3;
var INVOICE_SEQUENCE_MAX = 1e7;
var CREDIT_NOTE_SEQUENCE_BASE = 1e3;
function makeId(prefix) {
  return `${prefix}-${randomUUID()}`;
}
function fingerprint(parts2) {
  return createHash3("sha256").update(JSON.stringify(parts2)).digest("hex");
}
function sanitizeInvoicePrefix(value) {
  const cleaned = String(value || "").trim().replace(/\s+/g, "-").slice(0, 24);
  return cleaned || "INV-2026";
}
function safeInt(val, min, max) {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
function maxInvoiceSequence(invoiceNumbers) {
  let maxSeq = 0;
  for (const value of invoiceNumbers) {
    const match = /(\d+)$/.exec(String(value || ""));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (invoiceNumbers.length ? INVOICE_SEQUENCE_BASE + invoiceNumbers.length : 0)) - INVOICE_SEQUENCE_BASE
  );
}
function maxCreditNoteSequence(numbers) {
  let maxSeq = 0;
  for (const value of numbers) {
    const match = /^CN-(\d+)$/i.exec(String(value || "").trim());
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (numbers.length ? CREDIT_NOTE_SEQUENCE_BASE + numbers.length : 0)) - CREDIT_NOTE_SEQUENCE_BASE
  );
}
function customerFromSnap(id3, data) {
  const history = Array.isArray(data.addressHistory) ? data.addressHistory.map((h) => ({
    address: String(h.address || ""),
    recordedAt: String(h.recordedAt || (/* @__PURE__ */ new Date()).toISOString()),
    note: h.note ? String(h.note) : void 0
  })) : [];
  return {
    id: id3,
    name: String(data.name || ""),
    phone: String(data.phone || ""),
    email: typeof data.email === "string" && data.email.trim() ? data.email.trim() : void 0,
    currentAddress: String(data.currentAddress || ""),
    addressHistory: history,
    createdAt: String(data.createdAt || ""),
    updatedAt: String(data.updatedAt || "")
  };
}
function remapCustomerError(error) {
  const err = error;
  if (err && typeof err.code === "string" && err.code.startsWith("shonchoy/customer-")) {
    throw new LedgerError(
      err.code,
      err.message ?? "Customer conflict.",
      409,
      err.customerId ? { customerId: err.customerId } : void 0
    );
  }
  throw error;
}
function movementKindForAdjust(reason) {
  switch (reason) {
    case "opening":
      return "opening";
    case "count":
    case "damage":
    case "received":
      return "adjust";
    default: {
      const _exhaustive = reason;
      return assertNever(_exhaustive);
    }
  }
}

// server/ledger/txHelpers.ts
async function validatePersistedInvoiceState(tx, db, ownerId, invoiceId, invoice2) {
  const invalid = (reason) => {
    throw new LedgerError(
      "shonchoy/invalid-invoice-state",
      `This invoice has inconsistent financial data (${reason}). Resolve it before retrying.`,
      409
    );
  };
  if (typeof invoice2.invoiceNumber !== "string" || !invoice2.invoiceNumber.trim() || typeof invoice2.customerName !== "string" || !invoice2.customerName.trim()) {
    return invalid("invoice identity fields are missing");
  }
  if (!Array.isArray(invoice2.items) || invoice2.items.length < 1 || invoice2.items.length > 50) {
    return invalid("line items are missing or outside supported limits");
  }
  const lines = invoice2.items.map((raw) => {
    if (!raw || typeof raw !== "object") return invalid("a line item is malformed");
    const line = raw;
    if (typeof line.itemId !== "string" || !line.itemId.trim() || typeof line.name !== "string" || !line.name.trim() || line.sku !== void 0 && typeof line.sku !== "string" || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > 1e7 || typeof line.price !== "number" || !Number.isFinite(line.price) || line.price <= 0 || line.price > 2e9 || !Number.isSafeInteger(toPoisha(line.price))) {
      return invalid("a line item has an invalid id, quantity, or price");
    }
    return {
      itemId: line.itemId,
      name: line.name,
      sku: typeof line.sku === "string" ? line.sku : "",
      quantity: line.quantity,
      price: line.price
    };
  });
  const vatRate = invoice2.vatRate === void 0 ? 0 : invoice2.vatRate;
  if (typeof vatRate !== "number" || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    return invalid("VAT rate is outside supported limits");
  }
  const totals = computeInvoiceTotals(lines, vatRate);
  const maxPoisha = toPoisha(2e9);
  if (!Number.isSafeInteger(totals.subtotalPoisha) || !Number.isSafeInteger(totals.vatPoisha) || !Number.isSafeInteger(totals.totalPoisha) || totals.totalPoisha <= 0 || totals.totalPoisha > maxPoisha) {
    return invalid("computed invoice total is outside supported limits");
  }
  for (const [field, expected] of [
    ["subtotal", totals.subtotalPoisha],
    ["vat", totals.vatPoisha],
    ["total", totals.totalPoisha]
  ]) {
    const value = invoice2[field];
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isSafeInteger(toPoisha(value)) || toPoisha(value) !== expected) {
      return invalid(`${field} does not match the immutable line snapshot`);
    }
  }
  if (typeof invoice2.paid !== "boolean") return invalid("paid status is not boolean");
  const paymentSnap = await tx.get(
    db.collection("payments").where("invoiceId", "==", invoiceId)
  );
  let recordedCompletedPoisha = 0;
  for (const paymentDoc of paymentSnap.docs) {
    const payment2 = paymentDoc.data();
    if (payment2.ownerId !== ownerId || payment2.invoiceId !== invoiceId || payment2.invoiceNumber !== invoice2.invoiceNumber || payment2.customerName !== invoice2.customerName) {
      return invalid("a payment record does not match its invoice");
    }
    if (!["completed", "pending", "failed"].includes(String(payment2.status))) {
      return invalid("a payment record has an unsupported status");
    }
    if (payment2.status === "completed") {
      if (!["bkash", "nagad", "cash"].includes(String(payment2.method)) || typeof payment2.amount !== "number" || !Number.isFinite(payment2.amount) || payment2.amount <= 0 || payment2.amount > 2e9 || !Number.isSafeInteger(toPoisha(payment2.amount))) {
        return invalid("a completed payment has an invalid amount or method");
      }
      recordedCompletedPoisha += toPoisha(payment2.amount);
      if (!Number.isSafeInteger(recordedCompletedPoisha)) {
        return invalid("completed payment total exceeds safe arithmetic limits");
      }
    }
  }
  let collectedPoisha;
  if (invoice2.amountPaid !== void 0) {
    if (typeof invoice2.amountPaid !== "number" || !Number.isFinite(invoice2.amountPaid) || invoice2.amountPaid < 0 || invoice2.amountPaid > 2e9 || !Number.isSafeInteger(toPoisha(invoice2.amountPaid))) {
      return invalid("amountPaid is outside supported financial limits");
    }
    collectedPoisha = toPoisha(invoice2.amountPaid);
  } else {
    collectedPoisha = invoice2.paid ? totals.totalPoisha : 0;
  }
  if (collectedPoisha > totals.totalPoisha || recordedCompletedPoisha > collectedPoisha) {
    return invalid("completed payments exceed the invoice collected amount");
  }
  if (invoice2.paid !== (collectedPoisha === totals.totalPoisha)) {
    return invalid("paid status does not match the recorded collected amount");
  }
  return {
    lines,
    totalPoisha: totals.totalPoisha,
    collectedPoisha
  };
}
function writeMovement(tx, db, input) {
  const id3 = makeId("mov");
  tx.set(db.collection("stockMovements").doc(id3), {
    ownerId: input.ownerId,
    itemId: input.itemId,
    kind: input.kind,
    from: input.from,
    to: input.to,
    delta: input.to - input.from,
    ref: input.ref,
    reason: input.reason ?? null,
    createdAt: FieldValue.serverTimestamp()
  });
}
function seedOpeningIfNeeded(tx, db, input) {
  if (input.hasMovement) return;
  writeMovement(tx, db, {
    ownerId: input.ownerId,
    itemId: input.itemId,
    kind: "opening",
    from: 0,
    to: input.currentQuantity,
    ref: null,
    reason: "opening"
  });
}
async function itemHasMovement(tx, db, itemId) {
  const snap = await tx.get(
    db.collection("stockMovements").where("itemId", "==", itemId).limit(1)
  );
  return !snap.empty;
}
function writeAudit(tx, db, input) {
  const id3 = makeId("aud");
  tx.set(db.collection("auditEvents").doc(id3), {
    ownerId: input.ownerId,
    action: input.action,
    ref: input.ref,
    summary: input.summary,
    createdAt: FieldValue.serverTimestamp()
  });
}
function requireOwnerDoc(snap, ownerId, missingMessage) {
  if (!snap.exists) {
    throw new LedgerError("shonchoy/not-found", missingMessage, 404);
  }
  const data = snap.data();
  if (data.ownerId !== ownerId) {
    throw new LedgerError("shonchoy/not-found", missingMessage, 404);
  }
  return data;
}
function checkKeyReplay(marker, expectedFingerprint, conflictCode, conflictMessage) {
  if (!marker.exists) return { replay: false };
  const data = marker.data();
  if (data.payloadHash && data.payloadHash !== expectedFingerprint) {
    throw new LedgerError(conflictCode, conflictMessage, 409);
  }
  return { replay: true, data };
}

// server/ledger/sale.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  FieldValue as FieldValue2
} from "firebase-admin/firestore";

// domain/phone.ts
function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("880") && digits.length === 13) return "0" + digits.slice(3);
  return digits;
}

// services/customerMatch.ts
var CustomerMatchError = class extends Error {
  constructor(code, message, customerId) {
    super(message);
    this.name = "CustomerMatchError";
    this.code = code;
    this.customerId = customerId;
  }
};
var WALK_IN_CUSTOMER_NAME = "Walk-in cash sale (Quick Sale)";
var sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function resolveInvoiceCustomer(customers, input) {
  if (input.customerId) {
    const chosen = customers.find((c) => c.id === input.customerId);
    if (!chosen) {
      throw new CustomerMatchError(
        "shonchoy/customer-missing",
        "The selected customer no longer exists. Choose the customer again."
      );
    }
    return chosen;
  }
  const phone = normalizePhone(input.phone);
  if (phone) {
    const byPhone = customers.find((c) => normalizePhone(c.phone) === phone);
    if (byPhone) {
      if (!sameName(byPhone.name, input.name)) {
        throw new CustomerMatchError(
          "shonchoy/customer-phone-conflict",
          `This phone number belongs to ${byPhone.name}. Choose them from the customer list, or check the number.`,
          byPhone.id
        );
      }
      return byPhone;
    }
  }
  const email = input.email.trim().toLowerCase();
  if (email) {
    const byEmail = customers.find((c) => (c.email || "").trim().toLowerCase() === email);
    if (byEmail) {
      if (!sameName(byEmail.name, input.name)) {
        throw new CustomerMatchError(
          "shonchoy/customer-email-conflict",
          `This email belongs to ${byEmail.name}. Choose them from the customer list, or check the address.`,
          byEmail.id
        );
      }
      return byEmail;
    }
  }
  if (sameName(input.name, WALK_IN_CUSTOMER_NAME) && !phone && !email) {
    return customers.find((c) => sameName(c.name, WALK_IN_CUSTOMER_NAME) && !c.phone && !c.email);
  }
  const byName = customers.find(
    (c) => sameName(c.name, input.name) && !(phone && normalizePhone(c.phone))
  );
  if (byName) {
    throw new CustomerMatchError(
      "shonchoy/customer-name-ambiguous",
      `A customer named ${byName.name} already exists. Choose them from the customer list, or add a phone number to record a different customer.`,
      byName.id
    );
  }
  return void 0;
}

// server/ledger/sale.ts
async function createSale(db, uid, input) {
  const cleanName = input.customerName.trim().slice(0, 160);
  if (!cleanName || input.items.length === 0 || input.items.length > 50) {
    throw new LedgerError(
      "shonchoy/invalid-request",
      "Customer name and 1\u201350 line items are required.",
      400
    );
  }
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${uid}/invoiceKeys/${retryKey}`);
  const payloadHash = fingerprint({
    customerId: input.customerId ?? null,
    customerName: cleanName,
    customerPhone: (input.customerPhone || "").trim().slice(0, 40),
    customerEmail: (input.customerEmail || "").trim().toLowerCase().slice(0, 254),
    customerAddress: (input.customerAddress || "").trim().slice(0, 300),
    items: input.items.map((line) => ({
      itemId: line.itemId,
      quantity: line.quantity
    })),
    // VAT is server-owned (launch: always 0; body vatRate is ignored).
    vatRate: 0,
    paid: Boolean(input.paid),
    paymentMethod: input.paymentMethod ?? null,
    transactionId: input.transactionId ? normalizeTransactionId(input.transactionId) : null,
    expectedTotal: input.expectedTotal === void 0 ? null : toPoisha(input.expectedTotal)
  });
  const requestedTotals = /* @__PURE__ */ new Map();
  for (const line of input.items) {
    const qty = line.quantity;
    if (typeof line.itemId !== "string" || !line.itemId.trim()) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "Each sale line requires a valid inventory item id.",
        400
      );
    }
    if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 1e7) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "Each line item requires a valid item and supported positive integer quantity.",
        400
      );
    }
    const combined = (requestedTotals.get(line.itemId) || 0) + qty;
    if (!Number.isSafeInteger(combined) || combined > 1e7) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "The combined quantity for an item exceeds the supported limit.",
        400
      );
    }
    requestedTotals.set(line.itemId, combined);
  }
  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      "shonchoy/key-conflict",
      "This request id was already used for a different sale."
    );
    if (prior.replay) {
      return {
        invoiceId: String(prior.data.invoiceId),
        invoiceNumber: String(prior.data.invoiceNumber || ""),
        replayed: true,
        total: Number(prior.data.total || 0),
        paid: Boolean(prior.data.paid)
      };
    }
    const profileSnap = await tx.get(db.doc(`users/${uid}`));
    const prefix = sanitizeInvoicePrefix(profileSnap.data()?.invoicePrefix);
    const counterRef = db.doc(`users/${uid}/counters/invoice`);
    const counterSnap = await tx.get(counterRef);
    const inventory = /* @__PURE__ */ new Map();
    for (const [itemId, requested] of requestedTotals) {
      const snap = await tx.get(db.collection("items").doc(itemId));
      const data = requireOwnerDoc(snap, uid, "Inventory item no longer exists.");
      if (data.archived === true) {
        throw new LedgerError(
          "shonchoy/item-archived",
          `Archived item ${data.name} cannot be sold.`,
          409
        );
      }
      const quantity = data.quantity;
      const price = data.price;
      if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 0 || quantity > 1e7 || typeof price !== "number" || !Number.isFinite(price) || price <= 0 || price > 2e9 || !Number.isSafeInteger(toPoisha(price)) || typeof data.name !== "string" || !data.name.trim() || data.sku !== void 0 && typeof data.sku !== "string") {
        throw new LedgerError(
          "shonchoy/invalid-inventory-state",
          "This inventory item has an invalid quantity, name, SKU, or price. Correct it before selling.",
          409,
          { itemId }
        );
      }
      if (quantity < requested) {
        throw new LedgerError(
          "shonchoy/insufficient-stock",
          `Insufficient stock for ${data.name} (available: ${quantity}).`,
          409,
          { itemId, available: quantity, requested }
        );
      }
      inventory.set(itemId, {
        id: itemId,
        quantity,
        name: data.name,
        sku: typeof data.sku === "string" ? data.sku : "",
        price
      });
    }
    const customersSnap = await tx.get(
      db.collection("customers").where("ownerId", "==", uid)
    );
    const customers = customersSnap.docs.filter((docSnap) => docSnap.data().archived !== true).map((docSnap) => customerFromSnap(docSnap.id, docSnap.data()));
    let matchedCustomer;
    try {
      matchedCustomer = resolveInvoiceCustomer(customers, {
        customerId: input.customerId,
        name: cleanName,
        phone: (input.customerPhone || "").trim(),
        email: (input.customerEmail || "").trim()
      });
    } catch (error) {
      remapCustomerError(error);
    }
    const invoicesSnap = await tx.get(
      db.collection("invoices").where("ownerId", "==", uid)
    );
    const storedSequence = maxInvoiceSequence(
      invoicesSnap.docs.map((d) => String(d.data().invoiceNumber || ""))
    );
    const cleanPhone = (input.customerPhone || "").trim().slice(0, 40);
    const cleanEmail = (input.customerEmail || "").trim().toLowerCase().slice(0, 254);
    const cleanAddress = (input.customerAddress || "").trim().slice(0, 300);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const resolvedLines = input.items.map((line) => {
      const invItem = inventory.get(line.itemId);
      return {
        itemId: invItem.id,
        name: invItem.name,
        sku: invItem.sku,
        quantity: line.quantity,
        price: invItem.price
      };
    });
    const totals = computeInvoiceTotals(resolvedLines, 0);
    if (!Number.isSafeInteger(totals.subtotalPoisha) || !Number.isSafeInteger(totals.vatPoisha) || !Number.isSafeInteger(totals.totalPoisha) || totals.totalPoisha <= 0 || totals.totalPoisha > toPoisha(2e9)) {
      throw new LedgerError(
        "shonchoy/sale-total-limit",
        "The calculated sale total is outside supported financial limits.",
        400
      );
    }
    if (input.expectedTotal !== void 0) {
      if (!Number.isFinite(input.expectedTotal) || input.expectedTotal <= 0 || input.expectedTotal > 2e9 || toPoisha(input.expectedTotal) !== totals.totalPoisha) {
        throw new LedgerError(
          "shonchoy/quick-sale-total-changed",
          "Quick Sale total changed.",
          409
        );
      }
    }
    const counterValue = counterSnap.exists ? safeInt(Number(counterSnap.data()?.value), 0, INVOICE_SEQUENCE_MAX) : 0;
    let sequence = Math.max(counterValue, storedSequence) + 1;
    const numberTaken = (n) => invoicesSnap.docs.some(
      (d) => d.data().invoiceNumber === `${prefix}-${INVOICE_SEQUENCE_BASE + n}`
    );
    if (numberTaken(sequence)) {
      sequence = Math.max(sequence, storedSequence) + 1;
      if (numberTaken(sequence)) {
        throw new LedgerError(
          "shonchoy/invalid-request",
          "Could not allocate a free invoice number. Please try again.",
          409
        );
      }
    }
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "This shop has reached the invoice number limit.",
        409
      );
    }
    const invoiceNumber = `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`;
    const invoiceId = makeId("inv");
    const isPaid = Boolean(input.paid);
    const paymentMethod2 = isPaid ? input.paymentMethod || "cash" : "";
    let txnId = "";
    let paymentId = "";
    let payKeyRef = null;
    if (isPaid && paymentMethod2) {
      txnId = input.transactionId?.trim() ? normalizeTransactionId(input.transactionId) : `${paymentMethod2.slice(0, 3).toUpperCase()}-${randomUUID2().slice(0, 8).toUpperCase()}`;
      paymentId = makeId("pay");
      payKeyRef = db.doc(`users/${uid}/paymentKeys/${paymentTransactionKey(txnId)}`);
      const existingPayKey = await tx.get(payKeyRef);
      if (existingPayKey.exists) {
        throw new LedgerError(
          "shonchoy/payment-conflict",
          "A payment with this Transaction ID already exists.",
          409
        );
      }
    }
    const movementSeeded = /* @__PURE__ */ new Map();
    for (const itemId of requestedTotals.keys()) {
      movementSeeded.set(itemId, await itemHasMovement(tx, db, itemId));
    }
    for (const [itemId, requested] of requestedTotals) {
      const current = inventory.get(itemId);
      const nextQty = current.quantity - requested;
      seedOpeningIfNeeded(tx, db, {
        ownerId: uid,
        itemId,
        currentQuantity: current.quantity,
        hasMovement: Boolean(movementSeeded.get(itemId))
      });
      tx.update(db.collection("items").doc(itemId), {
        quantity: nextQty,
        updatedAt: FieldValue2.serverTimestamp()
      });
      writeMovement(tx, db, {
        ownerId: uid,
        itemId,
        kind: "sale",
        from: current.quantity,
        to: nextQty,
        ref: invoiceId,
        reason: "sale"
      });
    }
    let resolvedCustomerId;
    let resolvedPhone = cleanPhone;
    let resolvedAddress = cleanAddress;
    if (matchedCustomer) {
      resolvedCustomerId = matchedCustomer.id;
      resolvedPhone = cleanPhone || matchedCustomer.phone;
      const resolvedEmail = cleanEmail || (matchedCustomer.email || "");
      resolvedAddress = cleanAddress || matchedCustomer.currentAddress;
      const needsAddressUpdate = Boolean(cleanAddress) && cleanAddress.toLowerCase() !== matchedCustomer.currentAddress.trim().toLowerCase();
      const needsPhoneUpdate = Boolean(cleanPhone) && !matchedCustomer.phone;
      const needsEmailUpdate = Boolean(cleanEmail) && cleanEmail.toLowerCase() !== (matchedCustomer.email || "").trim().toLowerCase();
      if (needsAddressUpdate || needsPhoneUpdate || needsEmailUpdate) {
        const nextHistory = [...matchedCustomer.addressHistory];
        if (needsAddressUpdate) {
          nextHistory.push({
            address: cleanAddress,
            recordedAt: nowIso,
            note: "Updated via invoice"
          });
        }
        tx.update(db.collection("customers").doc(matchedCustomer.id), {
          phone: resolvedPhone,
          email: resolvedEmail,
          currentAddress: resolvedAddress,
          addressHistory: nextHistory.slice(-50),
          updatedAt: FieldValue2.serverTimestamp()
        });
      }
    } else {
      resolvedCustomerId = makeId("cust");
      const history = cleanAddress ? [
        {
          address: cleanAddress,
          recordedAt: nowIso,
          note: "Recorded on first invoice"
        }
      ] : [];
      tx.set(db.collection("customers").doc(resolvedCustomerId), {
        ownerId: uid,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        currentAddress: cleanAddress,
        addressHistory: history,
        createdAt: FieldValue2.serverTimestamp(),
        updatedAt: FieldValue2.serverTimestamp()
      });
    }
    tx.set(counterRef, { value: sequence, updatedAt: FieldValue2.serverTimestamp() });
    const invoiceFields = {
      ownerId: uid,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone,
      customerAddress: resolvedAddress,
      items: resolvedLines,
      subtotal: totals.subtotal,
      vatRate: totals.vatRate,
      vat: totals.vat,
      total: totals.total,
      paid: isPaid,
      amountPaid: isPaid ? totals.total : 0,
      paymentMethod: paymentMethod2,
      cancelled: false,
      createdAt: FieldValue2.serverTimestamp(),
      updatedAt: FieldValue2.serverTimestamp()
    };
    if (isPaid && paymentMethod2 && paymentId) {
      invoiceFields.lastPaymentId = paymentId;
    }
    tx.set(db.collection("invoices").doc(invoiceId), invoiceFields);
    if (isPaid && paymentMethod2 && payKeyRef && paymentId) {
      tx.set(payKeyRef, {
        invoiceId,
        method: paymentMethod2,
        amount: totals.total,
        paymentId,
        payloadHash: fingerprint({
          invoiceId,
          method: paymentMethod2,
          amount: totals.totalPoisha,
          transactionId: txnId
        })
      });
      tx.set(db.collection("payments").doc(paymentId), {
        ownerId: uid,
        invoiceId,
        invoiceNumber,
        customerName: cleanName,
        method: paymentMethod2,
        transactionId: txnId,
        amount: totals.total,
        status: "completed",
        createdAt: FieldValue2.serverTimestamp()
      });
    }
    tx.set(keyRef, {
      invoiceId,
      invoiceNumber,
      total: totals.total,
      paid: isPaid,
      payloadHash
    });
    writeAudit(tx, db, {
      ownerId: uid,
      action: "sale",
      ref: invoiceId,
      summary: `Sale ${invoiceNumber} total ${totals.total}`
    });
    return {
      invoiceId,
      invoiceNumber,
      replayed: false,
      total: totals.total,
      paid: isPaid
    };
  });
}

// server/ledger/payment.ts
import { FieldValue as FieldValue3 } from "firebase-admin/firestore";
async function recordPayment(db, uid, input) {
  const cleanTxn = normalizeTransactionId(input.transactionId);
  if (!cleanTxn) {
    throw new LedgerError("shonchoy/invalid-request", "Transaction ID is required.", 400);
  }
  if (typeof input.amount !== "number" || !Number.isFinite(input.amount) || !["bkash", "nagad", "cash"].includes(input.method)) {
    throw new LedgerError(
      "shonchoy/invalid-request",
      "A valid positive payment amount and method are required.",
      400
    );
  }
  const amountPoisha = toPoisha(input.amount);
  if (!Number.isSafeInteger(amountPoisha) || amountPoisha <= 0 || amountPoisha > toPoisha(2e9)) {
    throw new LedgerError(
      "shonchoy/invalid-request",
      "Enter a positive payment amount.",
      400
    );
  }
  const amount2 = fromPoisha(amountPoisha);
  const key = paymentTransactionKey(cleanTxn);
  const marker = db.doc(`users/${uid}/paymentKeys/${key}`);
  const invoiceRef = db.collection("invoices").doc(input.invoiceId);
  const paymentId = makeId("pay");
  const payloadHash = fingerprint({
    invoiceId: input.invoiceId,
    method: input.method,
    amount: amountPoisha,
    transactionId: cleanTxn
  });
  return db.runTransaction(async (tx) => {
    const prior = await tx.get(marker);
    if (prior.exists) {
      const receipt = prior.data();
      if (receipt.invoiceId !== input.invoiceId || toPoisha(Number(receipt.amount)) !== amountPoisha || receipt.method !== input.method) {
        throw new LedgerError(
          "shonchoy/payment-conflict",
          "A different payment already uses this Transaction ID.",
          409
        );
      }
      const invoiceSnap = await tx.get(invoiceRef);
      const invoice3 = invoiceSnap.exists ? invoiceSnap.data() : {};
      return {
        paymentId: String(receipt.paymentId || ""),
        invoiceId: input.invoiceId,
        replayed: true,
        amount: amount2,
        amountPaid: Number(invoice3.amountPaid ?? amount2),
        paid: Boolean(invoice3.paid)
      };
    }
    const snap = await tx.get(invoiceRef);
    const invoice2 = requireOwnerDoc(snap, uid, "Invoice not found.");
    if (invoice2.cancelled === true) {
      throw new LedgerError(
        "shonchoy/invoice-cancelled",
        "This invoice is cancelled and cannot take payments.",
        409
      );
    }
    if (invoice2.paid) {
      throw new LedgerError(
        "shonchoy/invoice-settled",
        "This invoice is already marked as paid.",
        409
      );
    }
    const financial = await validatePersistedInvoiceState(tx, db, uid, input.invoiceId, invoice2);
    const remaining = financial.totalPoisha - financial.collectedPoisha;
    if (amountPoisha > remaining) {
      throw new LedgerError(
        "shonchoy/payment-exceeds-due",
        `The payment is more than the \u09F3${fromPoisha(remaining).toFixed(2)} still due on this invoice.`,
        409,
        { due: fromPoisha(remaining) }
      );
    }
    const amountPaidPoisha = financial.collectedPoisha + amountPoisha;
    const amountPaid = fromPoisha(amountPaidPoisha);
    const paid = amountPaidPoisha === financial.totalPoisha;
    tx.update(invoiceRef, {
      amountPaid,
      paid,
      lastPaymentId: paymentId,
      paymentMethod: paid ? input.method : "",
      updatedAt: FieldValue3.serverTimestamp()
    });
    tx.set(marker, {
      invoiceId: input.invoiceId,
      method: input.method,
      amount: amount2,
      paymentId,
      payloadHash
    });
    tx.set(db.collection("payments").doc(paymentId), {
      ownerId: uid,
      invoiceId: input.invoiceId,
      invoiceNumber: invoice2.invoiceNumber,
      customerName: invoice2.customerName,
      method: input.method,
      transactionId: cleanTxn,
      amount: amount2,
      status: "completed",
      createdAt: FieldValue3.serverTimestamp()
    });
    writeAudit(tx, db, {
      ownerId: uid,
      action: "payment",
      ref: paymentId,
      summary: `Payment on ${invoice2.invoiceNumber} amount ${amount2}`
    });
    return {
      paymentId,
      invoiceId: input.invoiceId,
      replayed: false,
      amount: amount2,
      amountPaid,
      paid
    };
  });
}

// server/ledger/cancel.ts
import { FieldValue as FieldValue4 } from "firebase-admin/firestore";
async function cancelInvoice(db, uid, input) {
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${uid}/cancelKeys/${retryKey}`);
  const invoiceRef = db.collection("invoices").doc(input.invoiceId);
  const payloadHash = fingerprint({
    invoiceId: input.invoiceId,
    reason: (input.reason || "").trim().slice(0, 300),
    refundMethod: input.refundMethod ?? null
  });
  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      "shonchoy/key-conflict",
      "This cancel request id was already used for a different cancellation."
    );
    if (prior.replay) {
      return {
        invoiceId: input.invoiceId,
        creditNoteId: String(prior.data.creditNoteId),
        creditNoteNumber: String(prior.data.creditNoteNumber),
        replayed: true
      };
    }
    const snap = await tx.get(invoiceRef);
    const invoice2 = requireOwnerDoc(snap, uid, "Invoice not found.");
    if (invoice2.cancelled === true) {
      throw new LedgerError(
        "shonchoy/invoice-cancelled",
        "This invoice is already cancelled.",
        409
      );
    }
    const financial = await validatePersistedInvoiceState(tx, db, uid, input.invoiceId, invoice2);
    const collectedPoisha = financial.collectedPoisha;
    const collected = fromPoisha(collectedPoisha);
    if (collectedPoisha > 0 && !input.refundMethod) {
      throw new LedgerError(
        "shonchoy/refund-method-required",
        "A refund method is required when money was collected on this invoice.",
        400
      );
    }
    const counterRef = db.doc(`users/${uid}/counters/creditNote`);
    const counterSnap = await tx.get(counterRef);
    const creditNotesSnap = await tx.get(
      db.collection("creditNotes").where("ownerId", "==", uid)
    );
    const storedSequence = maxCreditNoteSequence(
      creditNotesSnap.docs.map((d) => String(d.data().number || ""))
    );
    const counterValue = counterSnap.exists ? safeInt(Number(counterSnap.data()?.value), 0, INVOICE_SEQUENCE_MAX) : 0;
    const sequence = Math.max(counterValue, storedSequence) + 1;
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "This shop has reached the credit note number limit.",
        409
      );
    }
    const creditNoteNumber = `CN-${CREDIT_NOTE_SEQUENCE_BASE + sequence}`;
    const creditNoteId = makeId("cn");
    const restoreByItem = /* @__PURE__ */ new Map();
    const lines = financial.lines;
    for (const line of lines) {
      const itemId = line.itemId;
      const qty = line.quantity;
      const restored = (restoreByItem.get(itemId) || 0) + qty;
      if (!Number.isSafeInteger(restored) || restored > 1e7) {
        throw new LedgerError(
          "shonchoy/invalid-invoice-state",
          "This invoice would restore an unsupported stock quantity.",
          409
        );
      }
      restoreByItem.set(itemId, restored);
    }
    const inventory = /* @__PURE__ */ new Map();
    const movementSeeded = /* @__PURE__ */ new Map();
    for (const itemId of restoreByItem.keys()) {
      const itemSnap = await tx.get(db.collection("items").doc(itemId));
      const item2 = requireOwnerDoc(
        itemSnap,
        uid,
        "An inventory item from this invoice is missing, so stock cannot be restored."
      );
      const current = item2.quantity;
      if (typeof current !== "number" || !Number.isSafeInteger(current) || current < 0 || current > 1e7 || current + restoreByItem.get(itemId) > 1e7) {
        throw new LedgerError(
          "shonchoy/invalid-invoice-state",
          "Stock for a restored item is outside supported quantity limits.",
          409
        );
      }
      inventory.set(itemId, current);
      movementSeeded.set(itemId, await itemHasMovement(tx, db, itemId));
    }
    for (const [itemId, restore] of restoreByItem) {
      const from = inventory.get(itemId);
      const to = from + restore;
      seedOpeningIfNeeded(tx, db, {
        ownerId: uid,
        itemId,
        currentQuantity: from,
        hasMovement: Boolean(movementSeeded.get(itemId))
      });
      tx.update(db.collection("items").doc(itemId), {
        quantity: to,
        updatedAt: FieldValue4.serverTimestamp()
      });
      writeMovement(tx, db, {
        ownerId: uid,
        itemId,
        kind: "cancel",
        from,
        to,
        ref: creditNoteId,
        reason: "cancel"
      });
    }
    tx.set(counterRef, { value: sequence, updatedAt: FieldValue4.serverTimestamp() });
    tx.set(db.collection("creditNotes").doc(creditNoteId), {
      ownerId: uid,
      number: creditNoteNumber,
      invoiceId: input.invoiceId,
      invoiceNumber: invoice2.invoiceNumber,
      customerName: invoice2.customerName,
      total: fromPoisha(financial.totalPoisha),
      collected,
      refundMethod: collectedPoisha > 0 ? input.refundMethod : null,
      reason: (input.reason || "").trim().slice(0, 300),
      lines,
      createdAt: FieldValue4.serverTimestamp()
    });
    tx.update(invoiceRef, {
      cancelled: true,
      cancelledAt: FieldValue4.serverTimestamp(),
      creditNoteNumber,
      amountPaid: collected,
      updatedAt: FieldValue4.serverTimestamp()
    });
    tx.set(keyRef, {
      invoiceId: input.invoiceId,
      creditNoteId,
      creditNoteNumber,
      payloadHash
    });
    writeAudit(tx, db, {
      ownerId: uid,
      action: "cancel",
      ref: creditNoteId,
      summary: `Cancel ${invoice2.invoiceNumber} as ${creditNoteNumber}`
    });
    return {
      invoiceId: input.invoiceId,
      creditNoteId,
      creditNoteNumber,
      replayed: false
    };
  });
}

// server/ledger/stock.ts
import { FieldValue as FieldValue5 } from "firebase-admin/firestore";
async function adjustStock(db, uid, input) {
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${uid}/stockKeys/${retryKey}`);
  const kind = movementKindForAdjust(input.reason);
  let payloadHash;
  switch (input.reason) {
    case "damage":
    case "received":
      payloadHash = fingerprint({
        itemId: input.itemId,
        reason: input.reason,
        delta: Math.trunc(input.delta)
      });
      break;
    case "count":
    case "opening":
      payloadHash = fingerprint({
        itemId: input.itemId,
        reason: input.reason,
        expectedFrom: Math.trunc(input.expectedFrom),
        quantity: Math.trunc(input.quantity)
      });
      break;
    default: {
      const _exhaustive = input;
      return assertNever(_exhaustive);
    }
  }
  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      "shonchoy/key-conflict",
      "This stock request id was already used for a different adjustment."
    );
    if (prior.replay) {
      return {
        itemId: input.itemId,
        from: Number(prior.data.from),
        to: Number(prior.data.to),
        replayed: true
      };
    }
    const itemRef = db.collection("items").doc(input.itemId);
    const snap = await tx.get(itemRef);
    const item2 = requireOwnerDoc(snap, uid, "Inventory item not found.");
    const from = Math.trunc(Number(item2.quantity));
    if (!Number.isFinite(from) || from < 0) {
      throw new LedgerError(
        "shonchoy/invalid-request",
        "Stock for this item is not a valid quantity.",
        409
      );
    }
    let to;
    switch (input.reason) {
      case "damage":
      case "received": {
        const delta = Math.trunc(input.delta);
        if (input.reason === "damage" && delta >= 0) {
          throw new LedgerError(
            "shonchoy/invalid-request",
            "Damage adjustments require a negative delta.",
            400
          );
        }
        if (input.reason === "received" && delta <= 0) {
          throw new LedgerError(
            "shonchoy/invalid-request",
            "Received adjustments require a positive delta.",
            400
          );
        }
        to = from + delta;
        if (to < 0) {
          throw new LedgerError(
            "shonchoy/insufficient-stock",
            `Insufficient stock for adjustment (available: ${from}).`,
            409,
            { available: from, delta }
          );
        }
        break;
      }
      case "count":
      case "opening": {
        const expectedFrom = Math.trunc(input.expectedFrom);
        if (from !== expectedFrom) {
          throw new LedgerError(
            "shonchoy/stock-conflict",
            `Stock changed since this count (expected ${expectedFrom}, found ${from}).`,
            409,
            { expectedFrom, actual: from }
          );
        }
        to = safeInt(input.quantity, 0, 1e7);
        break;
      }
      default: {
        const _exhaustive = input;
        return assertNever(_exhaustive);
      }
    }
    const hasMovement = await itemHasMovement(tx, db, input.itemId);
    seedOpeningIfNeeded(tx, db, {
      ownerId: uid,
      itemId: input.itemId,
      currentQuantity: from,
      hasMovement
    });
    tx.update(itemRef, {
      quantity: to,
      updatedAt: FieldValue5.serverTimestamp()
    });
    writeMovement(tx, db, {
      ownerId: uid,
      itemId: input.itemId,
      kind,
      from,
      to,
      ref: null,
      reason: input.reason
    });
    tx.set(keyRef, { itemId: input.itemId, from, to, payloadHash });
    writeAudit(tx, db, {
      ownerId: uid,
      action: "stock-adjust",
      ref: input.itemId,
      summary: `Stock ${input.reason} ${from}\u2192${to}`
    });
    return { itemId: input.itemId, from, to, replayed: false };
  });
}

// server/ledger/adminStore.ts
var COLLECTIONS_PAGE = 1e3;
async function* eachOwnerPage(db, collectionName, uid) {
  let after;
  for (; ; ) {
    let query = db.collection(collectionName).where("ownerId", "==", uid).orderBy(FieldPath.documentId()).limit(COLLECTIONS_PAGE);
    if (after) query = query.startAfter(after);
    const page = await query.get();
    if (page.empty) return;
    yield page.docs;
    if (page.size < COLLECTIONS_PAGE) return;
    after = page.docs[page.size - 1];
  }
}
function createAdminLedgerStore(db) {
  return {
    createSale: (uid, input) => createSale(db, uid, input),
    recordPayment: (uid, input) => recordPayment(db, uid, input),
    cancelInvoice: (uid, input) => cancelInvoice(db, uid, input),
    adjustStock: (uid, input) => adjustStock(db, uid, input),
    async createItem(uid, input) {
      const cleanName = input.name.trim().slice(0, 160);
      const cleanSku = input.sku.trim().slice(0, 64).toUpperCase();
      const cleanCategory = ((input.category || "General").trim() || "General").slice(0, 80);
      const quantity = safeInt(input.quantity, 0, 1e7);
      const price = fromPoisha(toPoisha(input.price));
      const lowStockThreshold = safeInt(input.lowStockThreshold ?? 5, 1, 1e6);
      if (!cleanName || !cleanSku) {
        throw new LedgerError(
          "shonchoy/invalid-request",
          "Item name and SKU are required.",
          400
        );
      }
      const retryKey = invoiceRequestKey(input.requestId);
      const keyRef = db.doc(`users/${uid}/stockKeys/${retryKey}`);
      const payloadHash = fingerprint({
        name: cleanName,
        sku: cleanSku,
        category: cleanCategory,
        quantity,
        price: toPoisha(price),
        lowStockThreshold
      });
      return db.runTransaction(async (tx) => {
        const marker = await tx.get(keyRef);
        const prior = checkKeyReplay(
          marker,
          payloadHash,
          "shonchoy/key-conflict",
          "This item request id was already used for a different create."
        );
        if (prior.replay) {
          return { itemId: String(prior.data.itemId), replayed: true };
        }
        const existing = await tx.get(db.collection("items").where("ownerId", "==", uid));
        if (existing.docs.some(
          (docSnap) => String(docSnap.data().sku || "").toUpperCase() === cleanSku
        )) {
          throw new LedgerError(
            "shonchoy/sku-conflict",
            "An inventory item with this SKU already exists.",
            409
          );
        }
        const itemId = makeId("itm");
        const itemRef = db.collection("items").doc(itemId);
        tx.set(itemRef, {
          ownerId: uid,
          name: cleanName,
          sku: cleanSku,
          category: cleanCategory,
          quantity,
          price,
          lowStockThreshold,
          archived: false,
          createdAt: FieldValue6.serverTimestamp(),
          updatedAt: FieldValue6.serverTimestamp()
        });
        writeMovement(tx, db, {
          ownerId: uid,
          itemId,
          kind: "opening",
          from: 0,
          to: quantity,
          ref: null,
          reason: "opening"
        });
        tx.set(keyRef, { itemId, payloadHash });
        writeAudit(tx, db, {
          ownerId: uid,
          action: "item-create",
          ref: itemId,
          summary: `Create item ${cleanSku} qty ${quantity}`
        });
        return { itemId, replayed: false };
      });
    },
    async archiveItem(uid, input) {
      return archiveEntity(db, {
        uid,
        collection: "items",
        id: input.id,
        requestId: input.requestId,
        action: "item-archive",
        summary: (id3) => `Archive item ${id3}`
      });
    },
    async archiveCustomer(uid, input) {
      return archiveEntity(db, {
        uid,
        collection: "customers",
        id: input.id,
        requestId: input.requestId,
        action: "customer-archive",
        summary: (id3) => `Archive customer ${id3}`
      });
    },
    async dayEnd(uid, day) {
      const { startIso, endIso } = dhakaDayRange(day);
      const start = Timestamp2.fromDate(new Date(startIso));
      const end = Timestamp2.fromDate(new Date(endIso));
      const dayScoped = (collectionName) => db.collection(collectionName).where("ownerId", "==", uid).where("createdAt", ">=", start).where("createdAt", "<", end).get();
      const [invoices, payments, creditNotes] = await Promise.all([
        dayScoped("invoices"),
        dayScoped("payments"),
        dayScoped("creditNotes")
      ]);
      return {
        invoices: invoices.docs.map((d) => invoiceFromRecord(d.id, d.data())),
        payments: payments.docs.map((d) => paymentFromRecord(d.id, d.data())),
        creditNotes: creditNotes.docs.map(
          (d) => creditNoteFromRecord(d.id, d.data())
        )
      };
    },
    // All-time totals must not depend on the client's capped listener window.
    async collections(uid) {
      const collected = { cash: 0, bkash: 0, nagad: 0 };
      const refunded = { cash: 0, bkash: 0, nagad: 0 };
      const add = (into, addend) => {
        into.cash += addend.cash;
        into.bkash += addend.bkash;
        into.nagad += addend.nagad;
      };
      for await (const docs of eachOwnerPage(db, "payments", uid)) {
        add(
          collected,
          toMethodCents(
            sumCollectedByMethod(
              docs.map((d) => paymentFromRecord(d.id, d.data() ?? {}))
            )
          )
        );
      }
      for await (const docs of eachOwnerPage(db, "creditNotes", uid)) {
        add(
          refunded,
          toMethodCents(
            sumRefundedByMethod(
              docs.map((d) => creditNoteFromRecord(d.id, d.data() ?? {}))
            )
          )
        );
      }
      return collectionSummaryFromCents(collected, refunded);
    }
  };
}
async function archiveEntity(db, input) {
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${input.uid}/cancelKeys/${retryKey}`);
  const payloadHash = fingerprint({
    collection: input.collection,
    id: input.id,
    action: input.action
  });
  const ref = db.collection(input.collection).doc(input.id);
  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      "shonchoy/key-conflict",
      "This archive request id was already used for a different archive."
    );
    if (prior.replay) {
      return { id: input.id, replayed: true };
    }
    const snap = await tx.get(ref);
    const data = requireOwnerDoc(snap, input.uid, "Record not found.");
    if (data.archived === true) {
      tx.set(keyRef, { id: input.id, payloadHash, alreadyArchived: true });
      return { id: input.id, replayed: true };
    }
    tx.update(ref, {
      archived: true,
      archivedAt: FieldValue6.serverTimestamp(),
      updatedAt: FieldValue6.serverTimestamp()
    });
    tx.set(keyRef, { id: input.id, payloadHash });
    writeAudit(tx, db, {
      ownerId: input.uid,
      action: input.action,
      ref: input.id,
      summary: input.summary(input.id)
    });
    return { id: input.id, replayed: false };
  });
}

// server/ledger/log.ts
function createLedgerLogger(write = (line) => console.info(line)) {
  return (event) => {
    write(
      JSON.stringify({
        type: "shonchoy.ledger",
        route: event.route,
        uid: event.uid ?? null,
        requestId: event.requestId ?? null,
        outcome: event.outcome,
        ms: Math.max(0, Math.round(event.ms)),
        code: event.code ?? null
      })
    );
  };
}
function outcomeForStatus(status, replayed = false) {
  if (replayed) return "replay";
  if (status >= 200 && status < 300) return "ok";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 429) return "rate-limited";
  if (status === 409) return "conflict";
  if (status >= 400 && status < 500) return "client-error";
  return "error";
}

// domain/legal.ts
var LEGAL_VERSION = "2026-12-11-draft";
function isLegalLocale(value) {
  return value === "en" || value === "bn";
}

// server/observability.ts
import { randomUUID as randomUUID3 } from "node:crypto";
var MAX_MESSAGE = 500;
var MAX_STACK = 4e3;
function parseSentryDsn(dsn) {
  const raw = (dsn ?? "").trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const publicKey = decodeURIComponent(url.username);
  const segments = url.pathname.split("/").filter(Boolean);
  const projectId = segments.pop();
  if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
  const prefix = segments.length ? `/${segments.join("/")}` : "";
  return {
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
    publicKey,
    dsn: raw
  };
}
function resolveObservabilityConfig(env) {
  const rate = Number(env.SHONCHOY_CLIENT_ERROR_SAMPLE_RATE ?? "1");
  return {
    release: env.SHONCHOY_RELEASE || env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || "dev",
    environment: env.SHONCHOY_ENVIRONMENT || env.VERCEL_ENV || (env.NODE_ENV === "production" ? "production" : "development"),
    sentry: parseSentryDsn(env.SENTRY_DSN),
    clientSampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1
  };
}
var SCRUBBERS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]"],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, "[jwt]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]"],
  // Bangladeshi and international phone numbers: 8 or more digits, optional + and separators.
  [/\+?\d[\d\s-]{7,}\d/g, "[number]"],
  [/([?&](?:token|key|code|auth|apikey|api_key|access_token|id_token)=)[^&\s]+/gi, "$1[redacted]"]
];
function scrubText(value, max) {
  let text2 = String(value ?? "");
  for (const [pattern, replacement] of SCRUBBERS) text2 = text2.replace(pattern, replacement);
  return text2.length > max ? `${text2.slice(0, max)}\u2026` : text2;
}
function scrubUrl(value) {
  const text2 = String(value ?? "").slice(0, 300);
  return text2.split(/[?#]/)[0];
}
function toErrorReport(error, context) {
  const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-error value thrown");
  return {
    ...context,
    name: scrubText(context.name ?? err.name ?? "Error", 80),
    message: scrubText(err.message, MAX_MESSAGE),
    stack: err.stack ? scrubText(err.stack, MAX_STACK) : void 0,
    route: context.route ? scrubUrl(context.route) : void 0
  };
}
function parseStack(stack) {
  if (!stack) return void 0;
  const frames = stack.split("\n").slice(1, 40).map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = /^at\s+(?:(.*?)\s+\()?(.*?):(\d+):(\d+)\)?$/.exec(line) || /^(.*?)@(.*?):(\d+):(\d+)$/.exec(line);
    if (!match) return { function: line.slice(0, 200) };
    return {
      function: match[1] || "?",
      filename: scrubUrl(match[2]),
      lineno: Number(match[3]),
      colno: Number(match[4])
    };
  }).reverse();
  return frames.length ? { frames } : void 0;
}
function buildSentryEnvelope(report, config, eventId, now) {
  const sentAt = now.toISOString();
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1e3,
    platform: report.source === "client" ? "javascript" : "node",
    level: "error",
    logger: `shonchoy.${report.source}`,
    release: report.release || config.release,
    environment: config.environment,
    transaction: report.route,
    // Sentry groups by user id; we send only the opaque Firebase uid, never email or name.
    user: report.uid ? { id: report.uid } : void 0,
    tags: {
      source: report.source,
      ...report.status ? { status: String(report.status) } : {},
      ...report.requestId ? { request_id: report.requestId } : {},
      ...report.tags ?? {}
    },
    exception: {
      values: [
        {
          type: report.name,
          value: report.message,
          stacktrace: parseStack(report.stack)
        }
      ]
    }
  };
  const header = { event_id: eventId, sent_at: sentAt, dsn: config.sentry?.dsn };
  const itemHeader = { type: "event", content_type: "application/json" };
  return `${JSON.stringify(header)}
${JSON.stringify(itemHeader)}
${JSON.stringify(event)}
`;
}
function createErrorReporter(options) {
  const { config } = options;
  const write = options.write ?? ((line) => console.error(line));
  const doFetch = options.fetch ?? (typeof fetch === "function" ? fetch : void 0);
  const random = options.random ?? Math.random;
  const timeoutMs = options.timeoutMs ?? 2500;
  async function report(input) {
    const eventId = randomUUID3().replace(/-/g, "");
    write(
      JSON.stringify({
        type: "shonchoy.error",
        eventId,
        source: input.source,
        name: input.name,
        message: input.message,
        route: input.route ?? null,
        status: input.status ?? null,
        requestId: input.requestId ?? null,
        uid: input.uid ?? null,
        release: input.release ?? config.release,
        stack: input.stack ?? null
      })
    );
    if (!config.sentry || !doFetch) return;
    if (input.source === "client" && random() >= config.clientSampleRate) return;
    const controller = typeof AbortController === "function" ? new AbortController() : void 0;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : void 0;
    try {
      const response = await doFetch(config.sentry.envelopeUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${config.sentry.publicKey}, sentry_client=shonchoy/1.0`
        },
        body: buildSentryEnvelope(input, config, eventId, /* @__PURE__ */ new Date()),
        signal: controller?.signal
      });
      if (!response.ok) {
        write(JSON.stringify({ type: "shonchoy.error-forward", ok: false, status: response.status }));
      }
    } catch {
      write(JSON.stringify({ type: "shonchoy.error-forward", ok: false, status: 0 }));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    config,
    report,
    captureException: (error, context) => report(toErrorReport(error, context))
  };
}
var activeReporter = createErrorReporter({
  config: resolveObservabilityConfig({}),
  fetch: void 0
});
function setErrorReporter(reporter) {
  activeReporter = reporter;
}
function getErrorReporter() {
  return activeReporter;
}
function captureServerError(error, context = {}) {
  void activeReporter.captureException(error, { source: "server", ...context }).catch(() => void 0);
}
var REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
function requestContext(options = {}) {
  const write = options.write ?? ((line) => console.info(line));
  const now = options.now ?? (() => Date.now());
  return (req, res, next) => {
    const observed = req;
    const incoming = String(req.headers["x-request-id"] ?? req.headers["x-vercel-id"] ?? "");
    const requestId2 = REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID3();
    observed.requestId = requestId2;
    res.setHeader("X-Request-Id", requestId2);
    const started = now();
    const path3 = scrubUrl(req.originalUrl ?? req.url);
    if (path3.startsWith("/api/")) {
      res.on("finish", () => {
        write(
          JSON.stringify({
            type: "shonchoy.http",
            method: req.method,
            path: path3,
            status: res.statusCode,
            ms: Math.max(0, Math.round(now() - started)),
            requestId: requestId2,
            uid: observed.user?.uid ?? null
          })
        );
      });
    }
    next();
  };
}
function errorHandler() {
  return (error, req, res, next) => {
    const observed = req;
    const rawStatus = Number(error?.status ?? error?.statusCode);
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    if (status >= 500) {
      captureServerError(error, {
        route: observed.originalUrl ?? observed.url,
        status,
        requestId: observed.requestId,
        uid: observed.user?.uid
      });
    }
    if (res.headersSent) return next(error);
    const message = status === 413 ? "The request is too large." : status >= 500 ? "Something went wrong on the server. Please try again." : "The request could not be read.";
    return res.status(status).json({ error: message, requestId: observed.requestId });
  };
}
var CLIENT_KINDS = /* @__PURE__ */ new Set(["error", "unhandledrejection", "react"]);
function parseClientErrorPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const raw = body;
  const message = scrubText(raw.message, MAX_MESSAGE).trim();
  if (!message) return null;
  const kind = CLIENT_KINDS.has(String(raw.kind)) ? String(raw.kind) : "error";
  if (/ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:/i.test(`${message} ${String(raw.stack ?? "")}`)) {
    return null;
  }
  return {
    kind,
    name: scrubText(raw.name || "Error", 80),
    message,
    stack: raw.stack ? scrubText(raw.stack, MAX_STACK) : void 0,
    url: raw.url ? scrubUrl(raw.url) : void 0,
    release: raw.release ? scrubText(raw.release, 40) : void 0
  };
}
function createIntakeLimiter(options) {
  const now = options.now ?? (() => Date.now());
  const hits = /* @__PURE__ */ new Map();
  return (key) => {
    const t = now();
    if (hits.size > 5e3) {
      for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    }
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      hits.set(key, { count: 1, resetAt: t + options.windowMs });
      return true;
    }
    if (entry.count >= options.max) return false;
    entry.count += 1;
    return true;
  };
}
function clientIp(req) {
  const header = (name) => {
    const value = req.headers[name];
    return (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();
  };
  return (header("x-vercel-forwarded-for") || header("x-real-ip") || req.socket?.remoteAddress || header("x-forwarded-for") || "unknown").slice(0, 64);
}
function clientErrorIntake(options = {}) {
  const reporter = options.reporter ?? getErrorReporter;
  const allow = options.allow ?? createIntakeLimiter({ windowMs: 6e4, max: 20 });
  return (req, res) => {
    if (!allow(clientIp(req))) {
      return res.status(429).json({ error: "Too many error reports." });
    }
    const payload = parseClientErrorPayload(req.body);
    if (payload) {
      void reporter().report({
        source: "client",
        name: payload.name,
        message: payload.message,
        stack: payload.stack,
        route: payload.url,
        release: payload.release,
        requestId: req.requestId,
        tags: { kind: payload.kind }
      }).catch(() => void 0);
    }
    return res.status(202).json({ ok: true });
  };
}
var processHandlersInstalled = false;
function installProcessHandlers(proc = process) {
  if (processHandlersInstalled) return;
  processHandlersInstalled = true;
  proc.on("unhandledRejection", (reason) => {
    captureServerError(reason, { route: "process:unhandledRejection" });
  });
  proc.on("uncaughtException", (error) => {
    void getErrorReporter().captureException(error, { source: "server", route: "process:uncaughtException" }).finally(() => proc.exit(1));
  });
}
function originOnly(value) {
  const text2 = String(value ?? "").slice(0, 300);
  if (!text2) return "";
  if (/^(inline|eval|data|blob|self|wasm-eval|trusted-types-sink)$/i.test(text2)) return text2.toLowerCase();
  try {
    return new URL(text2).origin;
  } catch {
    return scrubUrl(text2).slice(0, 100);
  }
}
function parseCspReports(body) {
  const raw = [];
  if (Array.isArray(body)) {
    for (const entry of body.slice(0, 20)) {
      if (entry && typeof entry === "object" && entry.type === "csp-violation") {
        const b = entry.body;
        if (b && typeof b === "object") raw.push(b);
      }
    }
  } else if (body && typeof body === "object") {
    const legacy = body["csp-report"];
    if (legacy && typeof legacy === "object") raw.push(legacy);
  }
  return raw.map((r) => ({
    directive: scrubText(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "", 60),
    blocked: originOnly(r["blocked-uri"] ?? r.blockedURL ?? ""),
    page: scrubUrl(String(r["document-uri"] ?? r.documentURL ?? "").replace(/^https?:\/\/[^/]+/, "")),
    disposition: scrubText(r.disposition ?? "report", 10)
  })).filter((v) => v.directive);
}
function cspReportIntake(options = {}) {
  const write = options.write ?? ((line) => console.warn(line));
  const allow = options.allow ?? createIntakeLimiter({ windowMs: 6e4, max: 30 });
  return (req, res) => {
    if (allow(clientIp(req))) {
      for (const violation of parseCspReports(req.body)) {
        write(JSON.stringify({ type: "shonchoy.csp", ...violation }));
      }
    }
    return res.status(204).end();
  };
}

// server/legal.ts
function toIso(value) {
  if (value && typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}
function createFirestoreConsentStore(db) {
  const ref = (uid, version) => db.collection("users").doc(uid).collection("legalConsents").doc(version);
  const read = (data) => ({
    version: String(data.version),
    locale: isLegalLocale(data.locale) ? data.locale : "en",
    acceptedAt: toIso(data.acceptedAt)
  });
  return {
    async get(uid, version) {
      const snap = await ref(uid, version).get();
      return snap.exists ? read(snap.data()) : null;
    },
    async accept(uid, version, locale, now) {
      const doc = ref(uid, version);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(doc);
        if (snap.exists) return read(snap.data());
        tx.create(doc, { version, locale, acceptedAt: now, uid });
        return { version, locale, acceptedAt: now.toISOString() };
      });
    }
  };
}
function requireVerifiedOwner(req, res, next) {
  if (!req.user?.uid) {
    return res.status(401).json({ error: "Unauthorized: Missing authentication token.", code: "shonchoy/unauthorized" });
  }
  if (!req.user.email_verified) {
    return res.status(403).json({ error: "A verified owner account is required.", code: "shonchoy/forbidden" });
  }
  return next();
}
function requireLegalConsent(store, version = LEGAL_VERSION) {
  return async (req, res, next) => {
    const uid = req.user?.uid;
    try {
      const record = await store.get(uid, version);
      if (record) return next();
      return res.status(403).json({
        error: "Please read and accept the Terms of Service and Privacy Policy before continuing.",
        code: "shonchoy/consent-required",
        version
      });
    } catch (error) {
      captureServerError(error, {
        route: req.path,
        status: 503,
        requestId: req.requestId,
        uid
      });
      return res.status(503).json({ error: "Could not reach the account service. Please try again.", code: "shonchoy/unavailable" });
    }
  };
}
function mountLegalRoutes(deps) {
  const { app: app2, requireAuth, limiter, store } = deps;
  const version = deps.version ?? LEGAL_VERSION;
  const now = deps.now ?? (() => /* @__PURE__ */ new Date());
  const failed = (res, error, req) => {
    captureServerError(error, {
      route: "/api/v1/legal/consent",
      status: 503,
      requestId: req.requestId,
      uid: req.user?.uid
    });
    return res.status(503).json({ error: "Could not reach the account service. Please try again.", code: "shonchoy/unavailable" });
  };
  app2.get("/api/v1/legal/consent", requireAuth, requireVerifiedOwner, limiter, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const record = await store.get(req.user.uid, version);
      return res.json({ version, accepted: Boolean(record), acceptedAt: record?.acceptedAt ?? null });
    } catch (error) {
      return failed(res, error, req);
    }
  });
  app2.post("/api/v1/legal/consent", requireAuth, requireVerifiedOwner, limiter, async (req, res) => {
    const body = req.body ?? {};
    if (typeof body.version !== "string" || !isLegalLocale(body.locale)) {
      return res.status(400).json({ error: "Invalid request.", code: "shonchoy/invalid-request" });
    }
    if (body.version !== version) {
      return res.status(409).json({
        error: "The terms have changed. Please read the new version.",
        code: "shonchoy/legal-version-changed",
        version
      });
    }
    try {
      const record = await store.accept(req.user.uid, version, body.locale, now());
      return res.json({ version, accepted: true, acceptedAt: record.acceptedAt });
    } catch (error) {
      return failed(res, error, req);
    }
  });
}

// server/ledger/routes.ts
import { ZodError } from "zod";

// server/ledger/schemas.ts
import { z as z2 } from "zod";
var id2 = z2.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
var requestId = z2.string().trim().min(1).max(256);
var paymentMethod = z2.enum(["cash", "bkash", "nagad"]);
var money = z2.number().finite().gt(0).max(2e9);
var nonNegInt = z2.number().int().min(0).max(1e7);
var positiveInt = z2.number().int().positive().max(1e7);
var saleBodySchema = z2.object({
  requestId,
  customerId: id2.optional(),
  customerName: z2.string().trim().min(1).max(160),
  customerPhone: z2.string().max(40).optional(),
  customerEmail: z2.string().max(254).optional(),
  customerAddress: z2.string().max(300).optional(),
  items: z2.array(
    z2.object({
      itemId: id2,
      quantity: positiveInt
    })
  ).min(1).max(50),
  // Client vatRate is ignored; the server owns VAT (launch: always 0).
  paid: z2.boolean(),
  paymentMethod: paymentMethod.optional(),
  transactionId: z2.string().max(64).optional(),
  expectedTotal: money.optional()
});
var paymentBodySchema = z2.object({
  invoiceId: id2,
  method: paymentMethod,
  transactionId: z2.string().trim().min(1).max(64),
  amount: money
});
var cancelBodySchema = z2.object({
  requestId,
  reason: z2.string().trim().max(300).optional(),
  refundMethod: paymentMethod.optional()
});
var stockCountSchema = z2.object({
  requestId,
  itemId: id2,
  reason: z2.enum(["count", "opening"]),
  expectedFrom: nonNegInt,
  quantity: nonNegInt
});
var stockDeltaSchema = z2.object({
  requestId,
  itemId: id2,
  reason: z2.enum(["damage", "received"]),
  delta: z2.number().int().min(-1e7).max(1e7).refine((n) => n !== 0, {
    message: "delta must be non-zero"
  })
});
var stockAdjustBodySchema = z2.union([stockCountSchema, stockDeltaSchema]);
var createItemBodySchema = z2.object({
  requestId,
  name: z2.string().trim().min(1).max(160),
  sku: z2.string().trim().min(1).max(64),
  category: z2.string().trim().max(80).optional(),
  quantity: nonNegInt,
  price: money,
  lowStockThreshold: z2.number().int().min(1).max(1e6).optional().default(5)
});
var archiveBodySchema = z2.object({
  requestId
});
var calendarDay = z2.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => !Number.isNaN((/* @__PURE__ */ new Date(`${value}T00:00:00Z`)).getTime()) && (/* @__PURE__ */ new Date(`${value}T00:00:00Z`)).toISOString().slice(0, 10) === value,
  "day must be a real calendar date"
);
var dayEndQuerySchema = z2.object({
  day: calendarDay
});

// server/ledger/routes.ts
function requireVerifiedOwner2(req, res, next) {
  if (!req.user?.uid) {
    return res.status(401).json({
      error: "Unauthorized: Missing authentication token.",
      code: "shonchoy/unauthorized"
    });
  }
  if (!req.user.email_verified) {
    return res.status(403).json({
      error: "A verified owner account is required.",
      code: "shonchoy/forbidden"
    });
  }
  return next();
}
function sendError(res, error) {
  if (error instanceof ZodError) {
    const path3 = error.issues[0]?.path?.join(".") || "";
    return res.status(400).json({
      error: path3 ? `Invalid request at ${path3}` : "Invalid request.",
      code: "shonchoy/invalid-request"
    });
  }
  if (error instanceof CustomerMatchError) {
    return res.status(409).json({
      error: error.message,
      code: error.code,
      customerId: error.customerId
    });
  }
  if (isLedgerError(error)) {
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      details: error.details
    });
  }
  return res.status(500).json({
    error: "The ledger request could not be completed.",
    code: "shonchoy/invalid-request"
  });
}
function mountLedgerRoutes(deps) {
  const { app: app2, requireAuth, store, limiters, requireConsent } = deps;
  const log = deps.log ?? createLedgerLogger();
  const wrap = (route, requestIdOf, handler) => async (req, res) => {
    const started = Date.now();
    const authReq = req;
    try {
      const body = await handler(authReq, res);
      if (res.headersSent) return;
      const replayed = body && typeof body === "object" && "replayed" in body ? Boolean(body.replayed) : false;
      log({
        route,
        uid: authReq.user?.uid,
        requestId: requestIdOf(req),
        outcome: outcomeForStatus(200, replayed),
        ms: Date.now() - started
      });
      return res.json(body);
    } catch (error) {
      const response = sendError(res, error);
      const status = response.statusCode || 500;
      if (status >= 500) {
        captureServerError(error, {
          route,
          status,
          requestId: req.requestId,
          uid: authReq.user?.uid
        });
      }
      const code = error instanceof LedgerError ? error.code : error instanceof CustomerMatchError ? error.code : error instanceof ZodError ? "shonchoy/invalid-request" : void 0;
      log({
        route,
        uid: authReq.user?.uid,
        requestId: requestIdOf(req),
        outcome: outcomeForStatus(status),
        ms: Date.now() - started,
        code
      });
    }
  };
  const gate = (limiter) => [requireAuth, requireVerifiedOwner2, limiter];
  const writeGate = (limiter) => [...gate(limiter), requireConsent];
  app2.post(
    "/api/v1/ledger/sales",
    ...writeGate(limiters.sale),
    wrap(
      "/api/v1/ledger/sales",
      (req) => req.body?.requestId,
      async (req) => {
        const body = saleBodySchema.parse(req.body);
        return store.createSale(req.user.uid, body);
      }
    )
  );
  app2.post(
    "/api/v1/ledger/payments",
    ...writeGate(limiters.payment),
    wrap(
      "/api/v1/ledger/payments",
      (req) => req.body?.transactionId,
      async (req) => {
        const body = paymentBodySchema.parse(req.body);
        return store.recordPayment(req.user.uid, body);
      }
    )
  );
  app2.post(
    "/api/v1/ledger/invoices/:id/cancel",
    ...writeGate(limiters.correction),
    wrap(
      "/api/v1/ledger/invoices/:id/cancel",
      (req) => req.body?.requestId,
      async (req) => {
        const body = cancelBodySchema.parse(req.body);
        const invoiceId = String(req.params.id || "");
        return store.cancelInvoice(req.user.uid, { ...body, invoiceId });
      }
    )
  );
  app2.post(
    "/api/v1/ledger/stock-adjustments",
    ...writeGate(limiters.correction),
    wrap(
      "/api/v1/ledger/stock-adjustments",
      (req) => req.body?.requestId,
      async (req) => {
        const body = stockAdjustBodySchema.parse(req.body);
        return store.adjustStock(req.user.uid, body);
      }
    )
  );
  app2.post(
    "/api/v1/ledger/items",
    ...writeGate(limiters.itemCreate),
    wrap(
      "/api/v1/ledger/items",
      (req) => req.body?.requestId,
      async (req) => {
        const body = createItemBodySchema.parse(req.body);
        return store.createItem(req.user.uid, body);
      }
    )
  );
  app2.post(
    "/api/v1/ledger/items/:id/archive",
    ...writeGate(limiters.correction),
    wrap(
      "/api/v1/ledger/items/:id/archive",
      (req) => req.body?.requestId,
      async (req) => {
        const body = archiveBodySchema.parse(req.body);
        return store.archiveItem(req.user.uid, {
          requestId: body.requestId,
          id: String(req.params.id || "")
        });
      }
    )
  );
  app2.post(
    "/api/v1/ledger/customers/:id/archive",
    ...writeGate(limiters.correction),
    wrap(
      "/api/v1/ledger/customers/:id/archive",
      (req) => req.body?.requestId,
      async (req) => {
        const body = archiveBodySchema.parse(req.body);
        return store.archiveCustomer(req.user.uid, {
          requestId: body.requestId,
          id: String(req.params.id || "")
        });
      }
    )
  );
  app2.get(
    "/api/v1/ledger/reports/day-end",
    ...gate(limiters.report),
    wrap(
      "/api/v1/ledger/reports/day-end",
      () => void 0,
      async (req) => {
        const { day } = dayEndQuerySchema.parse(req.query);
        const { invoices, payments, creditNotes } = await store.dayEnd(
          req.user.uid,
          day
        );
        return buildDayEndReport(day, invoices, payments, creditNotes);
      }
    )
  );
  app2.get(
    "/api/v1/ledger/reports/collections",
    ...gate(limiters.report),
    wrap(
      "/api/v1/ledger/reports/collections",
      () => void 0,
      async (req) => store.collections(req.user.uid)
    )
  );
}

// server/app.ts
function sanitizeText(value, maxLen = 200) {
  return String(value ?? "").trim().slice(0, maxLen);
}
function safeFinite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function sanitizeSnapshot(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const unpaidCustomers = Array.isArray(s.unpaidCustomers) ? s.unpaidCustomers.slice(0, 20).map((c) => {
    const row = c && typeof c === "object" ? c : {};
    return {
      invoiceNumber: sanitizeText(row.invoiceNumber, 64),
      customerName: sanitizeText(row.customerName, 160),
      total: safeFinite(row.total)
    };
  }) : [];
  const lowStockItems = Array.isArray(s.lowStockItems) ? s.lowStockItems.slice(0, 25).map((it) => {
    const row = it && typeof it === "object" ? it : {};
    return {
      name: sanitizeText(row.name, 160),
      sku: sanitizeText(row.sku, 64),
      quantity: safeFinite(row.quantity),
      threshold: safeFinite(row.threshold),
      price: safeFinite(row.price)
    };
  }) : [];
  const recentPaymentMethods = Array.isArray(s.recentPaymentMethods) ? s.recentPaymentMethods.slice(0, 10).map((p) => {
    const row = p && typeof p === "object" ? p : {};
    return {
      method: sanitizeText(row.method, 32),
      amount: safeFinite(row.amount)
    };
  }) : [];
  return {
    currency: "BDT (\u09F3)",
    totalRevenue: safeFinite(s.totalRevenue),
    unpaidCount: safeFinite(s.unpaidCount),
    unpaidTotal: safeFinite(s.unpaidTotal),
    unpaidCustomers,
    lowStockItems,
    inventoryCount: safeFinite(s.inventoryCount),
    recentPaymentMethods
  };
}
function initFirebase(env) {
  const target = resolveFirebaseTarget(env);
  if (target.mode === "emulator") {
    applyEmulatorEnvironment(env, target);
  }
  const staging = resolveStagingRuntime(
    target,
    env,
    () => readFileSync(path.resolve(process.cwd(), "dist", STAGING_MARKER_FILE), "utf8")
  );
  const production = staging ? null : resolveProductionRuntime(
    target,
    env,
    () => readFileSync(path.resolve(process.cwd(), "dist", PRODUCTION_MARKER_FILE), "utf8")
  );
  let adminApp;
  if (staging) {
    try {
      adminApp = initializeApp(
        { projectId: target.projectId, credential: cert(staging) },
        "shonchoy-staging"
      );
    } catch (cause) {
      throw new Error("Unable to initialize Firebase Admin with the dedicated staging service account.", { cause });
    }
  } else if (production) {
    try {
      adminApp = initializeApp(
        { projectId: target.projectId, credential: cert(production) },
        "shonchoy-production"
      );
    } catch (cause) {
      throw new Error("Unable to initialize Firebase Admin with the dedicated production service account.", { cause });
    }
  } else {
    adminApp = getApps().length ? getApp() : initializeApp({ projectId: target.projectId });
  }
  const database = target.mode === "hosted" && target.firestoreDatabaseId ? getFirestore(adminApp, target.firestoreDatabaseId) : getFirestore(adminApp);
  return { target, adminApp, adminAuth: getAuth(adminApp), database };
}
async function createApp(options = {}) {
  const env = options.env ?? process.env;
  const boot = options.adminApp && options.adminAuth && options.database ? {
    target: resolveFirebaseTarget(env),
    adminApp: options.adminApp,
    adminAuth: options.adminAuth,
    database: options.database
  } : initFirebase(env);
  if (!options.adminApp && boot.target.mode === "emulator") {
    console.log(
      `Shonchoy local Firebase: emulator project ${boot.target.projectId}, Firestore ${boot.target.firestoreEmulatorHost}, Auth ${boot.target.authEmulatorHost}. Set SHONCHOY_ALLOW_HOSTED_FIREBASE=1 to use the hosted project instead.`
    );
  } else if (!options.adminApp && env.NODE_ENV !== "production" && boot.target.mode === "hosted") {
    console.warn(
      `Shonchoy local Firebase: using hosted project ${boot.target.projectId} because SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
    );
  }
  setErrorReporter(
    options.errorReporter ?? createErrorReporter({ config: resolveObservabilityConfig(env) })
  );
  const app2 = express();
  app2.disable("x-powered-by");
  app2.use(requestContext());
  app2.use(
    securityHeaders({
      production: env.NODE_ENV === "production",
      enforceCsp: env.SHONCHOY_CSP_ENFORCE === "1"
    })
  );
  const requireAuth = async (req, res, next) => {
    const authReq = req;
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized: Missing authentication token." });
    }
    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      return res.status(401).json({ error: "Unauthorized: Empty authentication token." });
    }
    try {
      authReq.user = await boot.adminAuth.verifyIdToken(token);
      return next();
    } catch (err) {
      const code = typeof err.code === "string" ? err.code : "auth/unknown";
      console.warn(JSON.stringify({ type: "shonchoy.auth", outcome: "rejected", code }));
      return res.status(401).json({ error: "Unauthorized: Invalid or expired session." });
    }
  };
  const rateLimits = options.rateLimitStore ?? createFirestoreRateLimitStore(boot.database);
  const localRateLimits = createMemoryRateLimitStore();
  const limiterOutageReportedAt = /* @__PURE__ */ new Map();
  const onLimiterStoreFailure = (error, meta) => {
    console.warn(JSON.stringify({ type: "ratelimit-unavailable", scope: meta.scope, uid: meta.uid }));
    const last = limiterOutageReportedAt.get(meta.scope) ?? 0;
    if (Date.now() - last < 6e4) return;
    limiterOutageReportedAt.set(meta.scope, Date.now());
    captureServerError(error, { route: `rate-limit:${meta.scope}` });
  };
  const perOwner = (windowMs, max, scope, onStoreError) => createRateLimiter({
    windowMs,
    max,
    scope,
    store: rateLimits,
    now: options.rateLimitNow,
    onStoreError,
    localStore: localRateLimits,
    onStoreFailure: onLimiterStoreFailure,
    key: (req) => req.user?.uid
  });
  app2.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, release: getErrorReporter().config.release });
  });
  app2.get("/api/health/ready", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const started = Date.now();
    let timer;
    try {
      await Promise.race([
        boot.database.collection("_health").doc("ready").get(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Firestore readiness check timed out")), 3e3);
        })
      ]);
      return res.json({ ok: true, firestore: "ok", ms: Date.now() - started, release: getErrorReporter().config.release });
    } catch (error) {
      captureServerError(error, { route: "/api/health/ready", status: 503 });
      return res.status(503).json({ ok: false, firestore: "unreachable", ms: Date.now() - started });
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
  app2.post("/api/v1/client-errors", express.json({ limit: "16kb" }), clientErrorIntake());
  app2.post(
    "/api/v1/csp-reports",
    express.json({ limit: "16kb", type: ["application/csp-report", "application/reports+json", "application/json"] }),
    cspReportIntake()
  );
  const consentStore = options.consentStore ?? createFirestoreConsentStore(boot.database);
  app2.post(
    "/api/v1/restore",
    requireAuth,
    perOwner(10 * 6e4, 5, "restore", "fail-closed"),
    requireLegalConsent(consentStore),
    express.json({ limit: "4mb" }),
    async (req, res) => {
      if (!req.user?.email_verified) {
        return res.status(403).json({ error: "A verified owner account is required." });
      }
      try {
        return res.json(await restoreLedger(boot.database, req.user.uid, req.body));
      } catch (error) {
        if (error instanceof ZodError2) {
          return res.status(400).json({ error: "Invalid backup at " + error.issues[0].path.join(".") });
        }
        if (error instanceof RestoreConflict) {
          return res.status(409).json({ error: error.message });
        }
        captureServerError(error, { route: "/api/v1/restore", status: 409, uid: req.user.uid });
        return res.status(409).json({ error: "Restore could not commit. Check database access, backup size and record conflicts." });
      }
    }
  );
  app2.use(express.json({ limit: "100kb" }));
  mountLegalRoutes({
    app: app2,
    requireAuth,
    limiter: perOwner(6e4, 30, "legal", "fail-closed"),
    store: consentStore
  });
  mountLedgerRoutes({
    app: app2,
    requireAuth,
    requireConsent: requireLegalConsent(consentStore),
    store: createAdminLedgerStore(boot.database),
    log: createLedgerLogger(),
    limiters: {
      sale: perOwner(6e4, 120, "sale", "fail-open"),
      payment: perOwner(6e4, 120, "payment", "fail-open"),
      correction: perOwner(6e4, 60, "correction", "fail-open"),
      itemCreate: perOwner(10 * 6e4, 300, "item-create", "fail-open"),
      // Both reports walk the owner's full history, so they share one bucket.
      report: perOwner(6e4, 60, "report", "fail-open")
    }
  });
  const advisorEnabled = env.SHONCHOY_ENABLE_ADVISOR === "1";
  app2.post(
    "/api/v1/assistant",
    requireAuth,
    perOwner(60 * 6e4, 20, "advisor", "fail-closed"),
    async (req, res) => {
      if (!advisorEnabled) {
        return res.status(503).json({ error: "The business advisor is turned off for this shop." });
      }
      if (!req.user?.email_verified) {
        return res.status(403).json({ error: "A verified owner account is required." });
      }
      const { question, locale = "en", snapshot: rawSnapshot } = req.body ?? {};
      const cleanQuestion = sanitizeText(question, 1e3);
      if (!cleanQuestion) {
        return res.status(400).json({ error: "Please enter a question for the business advisor." });
      }
      const safeLocale = locale === "bn" ? "bn" : "en";
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey || apiKey === "PLACEHOLDER_API_KEY") {
        return res.status(503).json({
          error: "Gemini API key is not configured. Please set GEMINI_API_KEY in Settings > Secrets."
        });
      }
      try {
        const snapshot = sanitizeSnapshot(rawSnapshot);
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } }
        });
        const languageRule = safeLocale === "bn" ? "Respond in clear, natural Bengali (\u09AC\u09BE\u0982\u09B2\u09BE) using \u09F3 for Taka amounts." : "Respond in clear, concise English using \u09F3 for Taka amounts.";
        const response = await ai.models.generateContent({
          model: "gemini-2.0-flash",
          contents: `STORE DATA SNAPSHOT:
${JSON.stringify(snapshot, null, 2)}

SHOP OWNER QUESTION:
${cleanQuestion}`,
          config: {
            systemInstruction: `You are Shonchoy AI Business Advisor for a retail/wholesale business in Bangladesh. ${languageRule} Give direct, actionable recommendations grounded strictly in the store snapshot numbers (inventory levels, unpaid invoices, bKash/Nagad/Cash payments, and sales figures). Keep responses concise and practical.`
          }
        });
        return res.json({ answer: response.text ?? "" });
      } catch (err) {
        console.error("Gemini assistant error:", err);
        return res.status(502).json({
          error: "Unable to generate AI insights right now. Please try again shortly."
        });
      }
    }
  );
  app2.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });
  const serveSpa = options.serveSpa !== false;
  if (serveSpa) {
    if (env.NODE_ENV !== "production") {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa"
      });
      app2.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), "dist");
      app2.use(express.static(distPath));
      app2.get("/{*path}", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }
  app2.use(errorHandler());
  return app2;
}

// api/entry.ts
dotenv.config({ path: path2.resolve(process.cwd(), ".env.local") });
dotenv.config();
installProcessHandlers();
var app = await createApp({
  // On Vercel, static assets are served from public/** by the platform.
  // Keep SPA fallback off here so the function only owns /api/* rewrites.
  serveSpa: false
});
var entry_default = app;
export {
  entry_default as default
};

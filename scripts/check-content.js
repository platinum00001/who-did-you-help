/* Validate content JSON and keep js/content-data.js in step with it.
   node scripts/check-content.js --write
   node scripts/check-content.js --check
*/
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const contentDir = path.join(root, "content");
const names = fs.readdirSync(contentDir).filter((name) => name.endsWith(".json")).sort();
const bundle = {};

names.forEach((name) => {
  const raw = fs.readFileSync(path.join(contentDir, name), "utf8");
  try {
    bundle[name.replace(/\.json$/, "")] = JSON.parse(raw);
  } catch (error) {
    console.error(name + " is not valid JSON");
    console.error(error.message);
    process.exit(1);
  }
});

const selfSite = (bundle.sites || []).find((item) => item.here);
const parentSite = (bundle.sites || []).find((item) => item.href === "https://healthandwellnessmaps.com/");
if (!selfSite || selfSite.href !== "https://healthandwellnessmaps.com/who-did-you-help/") {
  console.error("sites.json self URL must be https://healthandwellnessmaps.com/who-did-you-help/");
  process.exit(1);
}
if (!parentSite) {
  console.error("sites.json must link back to https://healthandwellnessmaps.com/");
  process.exit(1);
}
const facebookPage = (bundle.sites || []).find((item) => item.href === "https://www.facebook.com/profile.php?id=61597095371663");
if (!facebookPage || facebookPage.name !== "Who Did I Help Cape Cod") {
  console.error("sites.json must link to the Who Did I Help Cape Cod Facebook Page.");
  process.exit(1);
}
if (bundle.config && bundle.config.facebookLogin !== false) {
  console.error("content/config.json must keep facebookLogin false.");
  process.exit(1);
}

const golf = (bundle["deed-types"] || []).find((item) => item.id === "golf-clubs");
if (!golf || golf.peoplePer !== 1 || golf.href !== "https://clubsforlove.com/") {
  console.error("deed-types.json must include golf-clubs: 1 person per set, linking to Clubs for Love.");
  process.exit(1);
}
const gave = (bundle["deed-types"] || []).find((item) => item.id === "gave-items");
if (!gave || gave.peoplePer !== 1 || gave.label !== "Gave items" || gave.defaultNote !== "Gave a usable item a new home." || gave.href !== "https://platinum00001.github.io/give-and-get-cape-cod/") {
  console.error("deed-types.json must include gave-items for Give & Get Cape Cod.");
  process.exit(1);
}
const giveGet = (bundle.sites || []).find((item) => item.href === "https://platinum00001.github.io/give-and-get-cape-cod/");
if (!giveGet) {
  console.error("sites.json must link Give & Get Cape Cod next to Clubs for Love.");
  process.exit(1);
}

const points = bundle.points || {};
if (!(points.perDeed > points.perPerson)) {
  console.error("points.json must weigh a separate deed higher than a person helped.");
  process.exit(1);
}

(bundle.sponsors && bundle.sponsors.sponsors || []).forEach((slot) => {
  if (slot.status === "placeholder" && (slot.name || slot.amount || slot.dollars || slot.funder)) {
    console.error("A placeholder sponsor must not include a name or an amount.");
    process.exit(1);
  }
});

if (!bundle["impact-ladder"] || bundle["impact-ladder"].giveUrl !== "https://roottorisema.org/give/?ref=wdyh") {
  console.error("impact-ladder.json Give URL must be the Root to Rise page with ref=wdyh.");
  process.exit(1);
}

const themes = JSON.parse(fs.readFileSync(path.join(root, "theme", "themes.json"), "utf8"));
const tokens = fs.readFileSync(path.join(root, "theme", "tokens.css"), "utf8");
if (themes.default !== "rtr" || !themes.themes.rtr || themes.themes.rtr.moss !== "#2f5c40") {
  console.error("themes.json default palette must be rtr moss #2f5c40.");
  process.exit(1);
}
Object.keys(themes.themes).forEach((id) => {
  if (!tokens.includes('[data-theme="' + id + '"]') && id !== "rtr") {
    console.error("tokens.css is missing theme " + id);
    process.exit(1);
  }
  Object.values(themes.themes[id]).forEach((value) => {
    if (typeof value === "string" && value.startsWith("#") && !tokens.toLowerCase().includes(value.toLowerCase())) {
      console.error("tokens.css is missing " + value + " from theme " + id);
      process.exit(1);
    }
  });
});

const schemaPath = path.join(root, "supabase", "schema.sql");
if (fs.existsSync(schemaPath)) {
  const schema = fs.readFileSync(schemaPath, "utf8");
  if (schema.includes("public.wdyh_")) {
    console.error("schema.sql must use the wdyh schema, not public.wdyh_* tables.");
    process.exit(1);
  }
  (bundle.profanity.terms || []).forEach((term) => {
    if (!schema.includes("'" + term + "'")) {
      console.error("schema.sql is missing blocked term: " + term);
      process.exit(1);
    }
  });
}

const text = "/* Generated from content/*.json. Do not edit by hand.\n   Refresh with: node scripts/check-content.js --write */\nwindow.WDYH_CONTENT = " + JSON.stringify(bundle, null, 2) + ";\n";
const out = path.join(root, "js", "content-data.js");

if (process.argv.includes("--check")) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
  if (current !== text) {
    console.error("js/content-data.js does not match content/*.json. Run: node scripts/check-content.js --write");
    process.exit(1);
  }
  console.log("content ok (" + names.length + " files)");
} else {
  fs.writeFileSync(out, text);
  console.log("wrote " + out);
}

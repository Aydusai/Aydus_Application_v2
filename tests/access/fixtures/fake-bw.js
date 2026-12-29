// A stand-in for the Bitwarden CLI, for tests/access/bitwarden-vault.test.ts.
// Keeps its state in $BITWARDENCLI_APPDATA_DIR/fake.json and logs each call
// (args, and whether a password was on the command line) to calls.jsonl.
const fs = require("fs");
const path = require("path");
const dir = process.env.BITWARDENCLI_APPDATA_DIR;
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, "fake.json");
const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { loggedIn: false, collections: [{ id: "11111111-1111-1111-1111-111111111111", name: "Framer" }], items: {} };
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify({ args, session: process.env.BW_SESSION || null }) + "\n");
const stdin = () => { try { return fs.readFileSync(0, "utf8"); } catch { return ""; } };
const decode = () => JSON.parse(Buffer.from(stdin().trim(), "base64").toString("utf8"));
const out = (v) => process.stdout.write(typeof v === "string" ? v : JSON.stringify(v));
const ORG = "99999999-9999-9999-9999-999999999999";
const uid = () => "aaaaaaaa-0000-4000-8000-" + String(Math.floor(Math.random() * 1e12)).padStart(12, "0");
const unlocked = process.env.BW_SESSION === "sess-1";

switch (args.slice(0, 2).join(" ")) {
  case "status": out({ serverUrl: null, status: !st.loggedIn ? "unauthenticated" : unlocked ? "unlocked" : "locked", userEmail: "admin@aydus.co" }); break;
  case "login --apikey":
    if (!process.env.BW_CLIENTID?.startsWith("user.")) { process.stderr.write("invalid_client"); process.exit(1); }
    st.loggedIn = true; save(); out("You are logged in!"); break;
  case "unlock --passwordenv": if (process.env.BW_PASSWORD !== "pw-test") { process.stderr.write("Invalid master password."); process.exit(1); } out("sess-1"); break;
  case "sync": out("Syncing complete."); break;
  case "logout": st.loggedIn = false; save(); out("You have logged out."); break;
  case "list organizations": out([{ id: ORG, name: "Aydus" }]); break;
  case "list org-collections": out(st.collections); break;
  case "list org-members": out([{ id: "m-1", email: "admin@aydus.co" }]); break;
  case "create org-collection": { const c = decode(); const col = { id: uid(), name: c.name, users: c.users }; st.collections.push(col); save(); out(col); break; }
  case "create item": { const it = decode(); it.id = uid(); st.items[it.id] = it; save(); out(it); break; }
  case "get item": { const it = st.items[args[2]]; if (!it) { process.stderr.write("Not found."); process.exit(1); } out(it); break; }
  case "edit item": { const it = decode(); st.items[args[2]] = it; save(); out(it); break; }
  case "delete item": if (!st.items[args[2]]) { process.stderr.write("Not found."); process.exit(1); } st.items[args[2]].deletedDate = "now"; save(); break;
  case "delete org-collection": st.collections = st.collections.filter((c) => c.id !== args[2]); save(); break;
  default: process.stderr.write("unknown command " + args.join(" ")); process.exit(1);
}

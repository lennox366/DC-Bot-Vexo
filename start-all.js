// =====================================================
// 🚀 LUNEX START-ALL – Bot + Dashboard auf einen Klick
//   npm run start1
// =====================================================
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");

const ROOT = __dirname;
const DASH_URL = "http://127.0.0.1:3210";

const children = [];

function start(name, cmd, args, cwd) {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    children.push(child);
    const tag = `[${name}]`;
    const pipe = (stream, prefix) => {
        let buf = "";
        stream.on("data", d => {
            buf += d.toString();
            const lines = buf.split(/\r?\n/);
            buf = lines.pop();
            for (const line of lines) if (line.trim()) console.log(`${prefix} ${line}`);
        });
    };
    pipe(child.stdout, `🤖${tag}`);
    pipe(child.stderr, `⚠️${tag}`);
    child.on("exit", code => {
        console.log(`\n${tag} beendet (Code ${code}). Stoppe auch den anderen Prozess.`);
    });
    return child;
}

function openDashboardWhenReady(tries = 0) {
    http.get(DASH_URL, res => {
        if (res.statusCode < 500) {
            console.log(`\n🌐 Dashboard bereit: ${DASH_URL}`);
            console.log("🌐 Öffne Dashboard im Browser …");
            const opener = process.platform === "win32" ? "cmd" : "open";
            const args = process.platform === "win32" ? ["/c", "start", "", DASH_URL] : [DASH_URL];
            spawn(opener, args, { detached: true, stdio: "ignore" }).unref();
            return;
        }
        retry();
    }).on("error", retry);
    function retry() {
        if (tries++ < 60) setTimeout(() => openDashboardWhenReady(tries), 1000);
        else console.log("⚠️ Dashboard nicht erreichbar – bitte manuell öffnen:", DASH_URL);
    }
}

function shutdown() {
    console.log("\n🛑 Stoppe Bot + Dashboard …");
    for (const c of children) { try { c.kill(); } catch {} }
    setTimeout(() => process.exit(0), 800);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log("====================================");
console.log("🚀 LUNEX – starte Bot + Dashboard …");
console.log("====================================\n");

// Dashboard-Backend (Lunex-Cloud/server.mjs)
start("Dashboard", process.execPath, [path.join(ROOT, "Lunex-Cloud", "server.mjs")], path.join(ROOT, "Lunex-Cloud"));

// Discord-Bot
start("Bot", process.execPath, [path.join(ROOT, "index.js")], ROOT);

// Browser-Öffnung sobald Dashboard antwortet
setTimeout(() => openDashboardWhenReady(), 1500);

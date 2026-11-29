
<script>
/* ===== LUNEX CLOUD — Bot-Verbindung (Discord OAuth2 + lokale Lunex-API) ===== */
(function () {
"use strict";
var API = localStorage.getItem("lx_api_base") || (location.protocol === "file:" ? "http://localhost:3100/api/lunex" : location.origin + "/api/lunex");
var LX = {
  session: localStorage.getItem("lx_session") || "",
  key: localStorage.getItem("lx_key") || "",
  order: [], gid: null, clientId: "", icons: {},
  channels: [], roles: [],
  chId: {}, roId: {},
  settings: null, modules: null, detail: null, invite: "", settingsFor: null,
  guildsLoaded: false, guildLoadedFor: null, busy: false
};

/* Session-Token aus URL-Hash uebernehmen (nach OAuth-Redirect) */
(function bootHash() {
  var m = location.hash.match(/[#&]s=([a-f0-9]{20,})/);
  if (m) {
    LX.session = m[1];
    localStorage.setItem("lx_session", m[1]);
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }
})();

function authHeaders() {
  var h = { "Content-Type": "application/json" };
  if (LX.session) h["x-lunex-session"] = LX.session;
  else if (LX.key) h["x-lunex-api-key"] = LX.key;
  return h;
}
function api(p, m, b) {
  return fetch(API + p, {
    method: m || "GET",
    headers: authHeaders(),
    body: b ? JSON.stringify(b) : undefined
  }).then(function (r) {
    if (r.status === 401) { lxLoggedOut(); }
    return r.json().then(function (j) {
      if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
      return j;
    });
  });
}
function lxLoggedOut() {
  localStorage.removeItem("lx_session");
  LX.session = ""; LX.guildsLoaded = false; LX.guildLoadedFor = null;
  if (S.view === "dash" || S.view === "servers") { S.view = "login"; render(); }
}

/* ---------- Login: Discord OAuth2 (primär) / API-Key (Fallback) ---------- */
function discordModal() {
  document.querySelectorAll(".lxkey").forEach(function (x) { x.remove(); });
  var o = document.createElement("div");
  o.className = "ov lxkey";
  o.innerHTML =
    '<div class="dlg" style="max-width:430px;width:100%;text-align:center">' +
    '<h2 style="margin:0 0 8px">Mit Discord anmelden</h2>' +
    '<p style="color:var(--mu)">Du siehst nur Server, auf denen du Admin- oder Verwaltungsrechte hast.</p>' +
    '<a class="btn" style="display:block;text-decoration:none;margin:14px 0" href="' + API + '/oauth/start?next=/dashboard&ret=' + encodeURIComponent((location.origin !== "null" ? location.origin + location.pathname : "")) + '">Discord-OAuth2 starten</a>' +
    '<button class="btn ghost" id="lxkc" style="width:100%;margin-top:8px">Abbrechen</button></div>';
  document.body.appendChild(o);
  o.querySelector("#lxkc").onclick = function () { o.remove(); };
}
function keyModal() {
  document.querySelectorAll(".lxkey").forEach(function (x) { x.remove(); });
  var o = document.createElement("div");
  o.className = "ov lxkey";
  o.innerHTML =
    '<div class="dlg" style="max-width:430px;width:100%">' +
    '<h2 style="margin:0 0 8px">API-Key (Bot-Owner)</h2>' +
    '<p style="color:var(--mu)">Der Schlüssel steht in der <code>.env</code> deines Bots als <code>LUNEX_API_KEY</code>.</p>' +
    '<label class="f"><span>API-Key</span><input type="password" id="lxk" placeholder="Key einfügen …" autocomplete="off"></label>' +
    '<div id="lxkerr" style="color:#ff6b81;font-size:13px;min-height:18px"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">' +
    '<button class="btn ghost" id="lxkc">Abbrechen</button>' +
    '<button class="btn" id="lxkv">Verbinden</button></div></div>';
  document.body.appendChild(o);
  var inp = o.querySelector("#lxk");
  function go() {
    var k = inp.value.trim();
    if (!k) { o.querySelector("#lxkerr").textContent = "Bitte einen Key eingeben."; return; }
    LX.key = k; localStorage.setItem("lx_key", k); o.remove();
    lxGuilds();
  }
  o.querySelector("#lxkv").onclick = go;
  inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
  o.querySelector("#lxkc").onclick = function () { o.remove(); };
  setTimeout(function () { inp.focus(); }, 50);
}

/* ---------- Serverliste laden ---------- */
function lxGuilds() {
  if (LX.busy) return; LX.busy = true;
  if (!LX.session) { discordModal(); LX.busy = false; return; }
  S.load = true; render();
  Promise.all([
    api("/guilds"),
    api("/meta").catch(function () { return {}; })
  ]).then(function (r) {
    var gs = r[0].guilds || [];
    LX.order = []; SRV.length = 0;
    gs.forEach(function (g) {
      LX.order.push(g.id);
      SRV.push([g.name, g.memberCount || 0, g.botInstalled === false ? 0 : 1, 0]);
    });
    LX.invite = r[1].inviteUrl || "";
    LX.clientId = r[1].clientId || LX.clientId;
    if (r[0].user) {
      S.user = {
        name: r[0].user.globalName || r[0].user.username || "User",
        id: r[0].user.id,
        avatar: r[0].user.avatarUrl || null
      };
    }
    LX.guildsLoaded = true; LX.busy = false; S.load = false;
    render();
  }).catch(function (e) {
    LX.busy = false; S.load = false;
    if (e.message === "Unauthorized") { lxLoggedOut(); discordModal(); }
    else {
      toast("Verbindung fehlgeschlagen: " + e.message, 1);
      if (S.view === "servers") render();
    }
  });
}

/* ---------- Guild-Daten laden (Kanäle, Rollen, Config, Detail) ---------- */
function lxGuild() {
  var gid = LX.order[S.srv];
  if (!gid || LX.guildLoadedFor === gid) return;
  LX.guildLoadedFor = gid; LX.gid = gid;
  LX.settings = null; LX.modules = null; LX.detail = null; LX.settingsFor = null;
  CH.length = 0; RO.length = 0;
  Promise.all([
    api("/guilds/" + gid + "/channels").catch(function () { return { channels: [] }; }),
    api("/guilds/" + gid + "/roles").catch(function () { return { roles: [] }; }),
    api("/guilds/" + gid + "/config").catch(function () { return { settings: {}, modules: {} }; }),
    api("/guilds/" + gid + "/detail").catch(function () { return {}; }),
    api("/meta").catch(function () { return {}; })
  ]).then(function (r) {
    var ch = r[0].channels || [], ro = r[1].roles || [];
    LX.channels = ch; LX.roles = ro;
    LX.chId = {}; LX.roId = {};
    ch.forEach(function (c) { var n = "#" + c.name; CH.push(n); LX.chId[n.toLowerCase()] = c.id; });
    ro.forEach(function (x) { var n = "@" + x.name; RO.push(n); LX.roId[n.toLowerCase()] = x.id; });
    LX.settings = r[2].settings || {};
    LX.modules = r[2].modules || {};
    LX.detail = r[3];
    LX.invite = r[4].inviteUrl || LX.invite;
    LX.clientId = r[4].clientId || LX.clientId;
    LX.settingsFor = gid;
    render();
  });
}

/* ---------- Formular serialisieren / anwenden ---------- */
function fldKey(f) {
  var lb = f.querySelector("span"); if (!lb) return null;
  var card = f.closest(".card");
  var h = card && card.querySelector("h3");
  var ct = h ? h.textContent.trim() : "";
  return (ct ? ct + " › " : "") + lb.textContent.trim();
}
function lxCollect() {
  var v = {}, id = {};
  document.querySelectorAll("#mn .f").forEach(function (f) {
    var k = fldKey(f); if (!k) return;
    var c = f.querySelector("select,input,textarea"); if (!c) return;
    var val;
    if (c.tagName === "SELECT") val = c.selectedOptions[0] ? c.selectedOptions[0].textContent.trim() : "";
    else if (c.type === "checkbox") val = c.checked ? "1" : "0";
    else val = c.value;
    v[k] = val;
    var lk = val.toLowerCase();
    if (LX.chId[lk]) id[k] = LX.chId[lk];
    else if (LX.roId[lk]) id[k] = LX.roId[lk];
  });
  document.querySelectorAll("#mn label.row").forEach(function (f) {
    var b = f.querySelector("b"), c = f.querySelector("input.sw");
    if (!b || !c) return;
    var card = f.closest(".card"), h = card && card.querySelector("h3");
    var k = (h ? h.textContent.trim() + " › " : "") + b.textContent.trim();
    v[k] = c.checked ? "1" : "0";
  });
  return { v: v, id: id };
}
function lxApply() {
  var blob = LX.settings && LX.settings.dash && LX.settings.dash[S.mod];
  if (!blob || !blob.v) return;
  document.querySelectorAll("#mn .f").forEach(function (f) {
    var k = fldKey(f); if (!k || !(k in blob.v)) return;
    var c = f.querySelector("select,input,textarea"); if (!c) return;
    var val = blob.v[k];
    if (c.tagName === "SELECT") { try { c.value = val; } catch (e) {} }
    else if (c.type === "checkbox") c.checked = (val === "1" || val === "true" || val === true);
    else c.value = val;
  });
  document.querySelectorAll("#mn label.row").forEach(function (f) {
    var b = f.querySelector("b"), c = f.querySelector("input.sw");
    if (!b || !c) return;
    var card = f.closest(".card"), h = card && card.querySelector("h3");
    var k = (h ? h.textContent.trim() + " › " : "") + b.textContent.trim();
    if (k in blob.v) c.checked = (blob.v[k] === "1" || blob.v[k] === "true" || blob.v[k] === true);
  });
}

/* ---------- Modul an/aus ---------- */
var MODMAP = {
  "Moderation": "moderation", "Tickets": "tickets", "Verifizierung": "verification",
  "Abmelde-System": "absence", "Backups": "backup", "Musik": "entertainment",
  "KI-Chat": "entertainment", "Unterhaltung": "entertainment"
};
function lxToggle() {
  var ph = document.querySelector("#mn .ph"); if (!ph) return;
  ph.querySelectorAll(".lxmod").forEach(function (x) { x.remove(); });
  var key = MODMAP[S.mod];
  if (!key || !LX.gid || !LX.modules) return;
  var on = LX.modules[key] !== false;
  var el = document.createElement("label");
  el.className = "lxmod";
  el.style.cssText = "display:inline-flex;align-items:center;gap:8px;margin-left:12px;font-size:13px;color:var(--mu);cursor:pointer";
  el.innerHTML = '<span>Modul ' + (on ? "aktiv" : "deaktiviert") + '</span><input type="checkbox" class="sw"' + (on ? " checked" : "") + ">";
  el.querySelector("input").onchange = function (ev) {
    var en = ev.target.checked;
    el.querySelector("span").textContent = "Modul " + (en ? "aktiv" : "deaktiviert");
    api("/guilds/" + LX.gid + "/modules/" + key, "PUT", { enabled: en })
      .then(function () { LX.modules[key] = en; toast(en ? "Modul aktiviert." : "Modul deaktiviert."); })
      .catch(function (e2) { ev.target.checked = !en; toast("Fehlgeschlagen: " + e2.message, 1); });
  };
  var titleWrap = ph.querySelector("div");
  if (titleWrap) titleWrap.appendChild(el); else ph.appendChild(el);
}

/* ---------- Stats & leere Zustände ---------- */
function lxStats() {
  if (S.mod !== "Übersicht" || !LX.detail) return;
  var g = LX.detail.guild || {}, st = LX.detail.stats || {}, bt = LX.detail.bot || {};
  var map = { "Mitglieder": g.memberCount, "Kanäle": st.textChannels != null ? st.textChannels + st.voiceChannels : null, "Rollen": st.roles };
  document.querySelectorAll("#mn .stat").forEach(function (card) {
    var sp = card.querySelector("span"), b = card.querySelector("b");
    if (!sp || !b) return;
    var l = sp.textContent.trim();
    if (l === "Mitglieder" && map["Mitglieder"] != null) b.textContent = map["Mitglieder"].toLocaleString("de");
    else if (l === "Kanäle" && map["Kanäle"] != null) b.textContent = String(map["Kanäle"]);
    else if (l === "Rollen" && map["Rollen"] != null) b.textContent = String(map["Rollen"]);
    else if (/beigetreten/.test(l) && bt.joinedAt) b.textContent = new Date(bt.joinedAt).toLocaleDateString("de-DE");
  });
  var en = LX.modules ? Object.keys(LX.modules).filter(function (k) { return LX.modules[k] !== false; }).length : 0;
  var tot = LX.modules ? Object.keys(LX.modules).length : 0;
  document.querySelectorAll("#mn section.card").forEach(function (c) {
    var h = c.querySelector("h3"); if (!h) return;
    if (/Modul Status/.test(h.textContent)) {
      var p = c.querySelector(".d"); if (p) p.textContent = en + " von " + tot + " Modulen aktiv";
      var bar = c.querySelector(".bar2 i"); if (bar && tot) bar.style.width = Math.max(4, Math.round(en / tot * 100)) + "%";
    }
    if (/Aktivität im Verlauf/.test(h.textContent)) {
      var ch = c.querySelector(".chart");
      if (ch) ch.outerHTML = '<p style="color:var(--mu)">Noch keine Aktivitätsdaten — sie erscheinen, sobald Module Daten liefern.</p>';
    }
    if (/Aktivität nach Typ/.test(h.textContent)) {
      var dn = c.querySelector(".donut");
      if (dn) dn.parentElement.innerHTML = '<p style="color:var(--mu)">Noch keine Daten vorhanden.</p>';
    }
  });
  var h1 = document.querySelector("#mn h1.big");
  if (h1 && !/Willkommen/.test(h1.textContent)) h1.textContent = "Willkommen zurück";
}

/* ---------- Server ohne Bot: echter Einladungs-Link ---------- */
function lxInviteUrl(gid) {
  return "https://discord.com/oauth2/authorize?client_id=" + LX.clientId +
    "&guild_id=" + gid + "&scope=bot&permissions=8";
}
function lxIcons(){
  document.querySelectorAll(".tile").forEach(function(t){
    var b=t.querySelector("[data-i]");if(!b)return;
    var gid=LX.order[+b.dataset.i];var ic=gid&&LX.icons[gid];if(!ic)return;
    var sv=t.querySelector(".sv");if(sv&&!sv.dataset.lx){sv.dataset.lx="1";sv.innerHTML='<img src="'+ic+'" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" referrerpolicy="no-referrer">';}
  });
}
function lxInviteTiles() {
  if (!LX.clientId) return;
  document.querySelectorAll("[data-a='inv']").forEach(function (b) {
    if (b.dataset.lxinv) return;
    b.dataset.lxinv = "1";
    b.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var gid = LX.order[+b.dataset.i];
      if (gid) window.open(lxInviteUrl(gid), "_blank", "noopener");
    }, true);
  });
}
function lxInviteEmpty() {
  if (!LX.clientId) return;
  document.querySelectorAll(".empty").forEach(function (el) {
    if (/Keine weiteren Server/.test(el.textContent)) {
      el.innerHTML = '<span style="color:var(--mu);font-size:13px">Alle deine berechtigten Server haben Lunex bereits.</span>';
    }
  });
}

/* ---------- Speichern abfangen ---------- */
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-a='save']");
  if (!b || !LX.gid) return;
  var data = lxCollect();
  var dash = (LX.settings && LX.settings.dash) || {};
  dash[S.mod] = data;
  b.disabled = true; b.textContent = "Speichert …";
  api("/guilds/" + LX.gid + "/settings", "PUT", { dash: dash }).then(function () {
    if (LX.settings) LX.settings.dash = dash;
    b.disabled = false; b.textContent = "Speichern";
    S.dirty = false;
    var sv = document.getElementById("sv"); if (sv) sv.classList.remove("on");
    toast("Änderungen gespeichert.");
  }).catch(function (err) {
    b.disabled = false; b.textContent = "Speichern";
    toast("Speichern fehlgeschlagen: " + err.message, 1);
  });
});

/* ---------- Logout ---------- */
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-b='out']");
  if (!b) return;
  if (LX.session) { api("/oauth/logout", "POST", {}).catch(function () {}); }
  localStorage.removeItem("lx_session"); LX.session = "";
  localStorage.removeItem("lx_key"); LX.key = "";
}, true);

/* ---------- Nach Bot-Einladung: Status beim Zurückkehren aktualisieren ---------- */
window.addEventListener("focus", function () {
  if (S.view === "servers" && LX.guildsLoaded && (LX.session || LX.key)) {
    LX.guildsLoaded = false; lxGuilds();
  }
});


/* ---------- 🤖 Lunex AI-Assistent ---------- */
var CAT_AV = "data:image/svg+xml;base64," + "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMjggMTI4Ij4NCiAgPGRlZnM+DQogICAgPGxpbmVhckdyYWRpZW50IGlkPSJiZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPg0KICAgICAgPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjMWEwZjJlIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMGUwYzEyIi8+DQogICAgPC9saW5lYXJHcmFkaWVudD4NCiAgICA8bGluZWFyR3JhZGllbnQgaWQ9ImZ1ciIgeDE9IjAiIHkxPSIwIiB4Mj0iMCIgeTI9IjEiPg0KICAgICAgPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjMmExNTQ1Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMTYwYTI4Ii8+DQogICAgPC9saW5lYXJHcmFkaWVudD4NCiAgICA8bGluZWFyR3JhZGllbnQgaWQ9ImV5ZSIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPg0KICAgICAgPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmY3YWUwIi8+PHN0b3Agb2Zmc2V0PSIuNSIgc3RvcC1jb2xvcj0iI2ZmMDBkNCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzc5MDBmZiIvPg0KICAgIDwvbGluZWFyR3JhZGllbnQ+DQogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJnbG93IiBjeD0iLjUiIGN5PSIuNSIgcj0iLjUiPg0KICAgICAgPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmYwMGQ0IiBzdG9wLW9wYWNpdHk9Ii41NSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ZmMDBkNCIgc3RvcC1vcGFjaXR5PSIwIi8+DQogICAgPC9yYWRpYWxHcmFkaWVudD4NCiAgICA8ZmlsdGVyIGlkPSJiIiB4PSItNjAlIiB5PSItNjAlIiB3aWR0aD0iMjIwJSIgaGVpZ2h0PSIyMjAlIj48ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIyLjIiLz48L2ZpbHRlcj4NCiAgPC9kZWZzPg0KICA8cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgcng9IjI2IiBmaWxsPSJ1cmwoI2JnKSIvPg0KICA8Y2lyY2xlIGN4PSI2NCIgY3k9IjY2IiByPSI1MiIgZmlsbD0idXJsKCNnbG93KSIvPg0KICA8IS0tIGVhcnMgLS0+DQogIDxwYXRoIGQ9Ik0zMCA0NiBMMzggMTggTDU2IDM0IFoiIGZpbGw9InVybCgjZnVyKSIgc3Ryb2tlPSIjZmYwMGQ0IiBzdHJva2Utb3BhY2l0eT0iLjU1IiBzdHJva2Utd2lkdGg9IjEuNiIvPg0KICA8cGF0aCBkPSJNOTggNDYgTDkwIDE4IEw3MiAzNCBaIiBmaWxsPSJ1cmwoI2Z1cikiIHN0cm9rZT0iI2ZmMDBkNCIgc3Ryb2tlLW9wYWNpdHk9Ii41NSIgc3Ryb2tlLXdpZHRoPSIxLjYiLz4NCiAgPHBhdGggZD0iTTM2IDQwIEw0MCAyNyBMNTAgMzYgWiIgZmlsbD0iI2ZmMDBkNCIgZmlsbC1vcGFjaXR5PSIuMzUiLz4NCiAgPHBhdGggZD0iTTkyIDQwIEw4OCAyNyBMNzggMzYgWiIgZmlsbD0iI2ZmMDBkNCIgZmlsbC1vcGFjaXR5PSIuMzUiLz4NCiAgPCEtLSBoZWFkIC0tPg0KICA8cGF0aCBkPSJNNjQgMzAgQzQyIDMwIDMwIDQ2IDMwIDY2IEMzMCA4OCA0NSAxMDAgNjQgMTAwIEM4MyAxMDAgOTggODggOTggNjYgQzk4IDQ2IDg2IDMwIDY0IDMwIFoiIGZpbGw9InVybCgjZnVyKSIgc3Ryb2tlPSJ1cmwoI2V5ZSkiIHN0cm9rZS1vcGFjaXR5PSIuOCIgc3Ryb2tlLXdpZHRoPSIyIi8+DQogIDwhLS0gZm9yZWhlYWQgbWFyayAtLT4NCiAgPHBhdGggZD0iTTY0IDM2IEw2MCA0NiBMNjQgNTIgTDY4IDQ2IFoiIGZpbGw9IiNmZjAwZDQiIGZpbGwtb3BhY2l0eT0iLjgiLz4NCiAgPCEtLSBleWVzIC0tPg0KICA8ZWxsaXBzZSBjeD0iNTAiIGN5PSI2MiIgcng9IjcuNSIgcnk9IjguNSIgZmlsbD0idXJsKCNleWUpIiBmaWx0ZXI9InVybCgjYikiLz4NCiAgPGVsbGlwc2UgY3g9Ijc4IiBjeT0iNjIiIHJ4PSI3LjUiIHJ5PSI4LjUiIGZpbGw9InVybCgjZXllKSIgZmlsdGVyPSJ1cmwoI2IpIi8+DQogIDxlbGxpcHNlIGN4PSI1MCIgY3k9IjYyIiByeD0iMyIgcnk9IjQiIGZpbGw9IiMwZTBjMTIiLz4NCiAgPGVsbGlwc2UgY3g9Ijc4IiBjeT0iNjIiIHJ4PSIzIiByeT0iNCIgZmlsbD0iIzBlMGMxMiIvPg0KICA8Y2lyY2xlIGN4PSI1MS41IiBjeT0iNjAiIHI9IjEuNCIgZmlsbD0iI2ZmZiIvPg0KICA8Y2lyY2xlIGN4PSI3OS41IiBjeT0iNjAiIHI9IjEuNCIgZmlsbD0iI2ZmZiIvPg0KICA8IS0tIG5vc2UgKyBtb3V0aCAtLT4NCiAgPHBhdGggZD0iTTYxIDc2IEw2NyA3NiBMNjQgODAgWiIgZmlsbD0iI2ZmNWVjNCIvPg0KICA8cGF0aCBkPSJNNjQgODAgUTY0IDg0IDU5IDg1IE02NCA4MCBRNjQgODQgNjkgODUiIHN0cm9rZT0iI2M5YTBmZiIgc3Ryb2tlLXdpZHRoPSIxLjYiIGZpbGw9Im5vbmUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPg0KICA8IS0tIHdoaXNrZXJzIC0tPg0KICA8ZyBzdHJva2U9IiNiMzZiZmYiIHN0cm9rZS13aWR0aD0iMS40IiBzdHJva2UtbGluZWNhcD0icm91bmQiIG9wYWNpdHk9Ii43Ij4NCiAgICA8cGF0aCBkPSJNMzQgNzIgTDE4IDY5IE0zNCA3OCBMMTcgODAgTTk0IDcyIEwxMTAgNjkgTTk0IDc4IEwxMTEgODAiLz4NCiAgPC9nPg0KICA8IS0tIGNoZWVrIGdsb3cgLS0+DQogIDxjaXJjbGUgY3g9IjM4IiBjeT0iODIiIHI9IjYiIGZpbGw9IiNmZjAwZDQiIG9wYWNpdHk9Ii4xOCIvPg0KICA8Y2lyY2xlIGN4PSI5MCIgY3k9IjgyIiByPSI2IiBmaWxsPSIjNzkwMGZmIiBvcGFjaXR5PSIuMTgiLz4NCjwvc3ZnPg0K";
LunexAI.endpoint = API + "/ai/chat";
LunexAI.limit = 150;

/* fetch-Wrapper: Auth-Header + guildId fuer AI-Calls an die Lunex-API */
var _lxFetch = window.fetch;
window.fetch = function (u, o) {
  try {
    if (typeof u === "string" && u.indexOf(API) === 0) {
      o = o || {};
      o.headers = Object.assign({}, o.headers, authHeaders());
      if (typeof o.body === "string") {
        try {
          var b = JSON.parse(o.body);
          if (b && b.guildId === undefined) b.guildId = LX.gid || null;
          o.body = JSON.stringify(b);
        } catch (e) {}
      }
    }
  } catch (e) {}
  return _lxFetch.apply(this, arguments);
};

/* Offline-Fallback ehrlich machen (kein Fake-Wissen) */
aiReply = function () {
  return "Die KI ist gerade nicht erreichbar. Bitte pruefe, ob der Bot laeuft, und versuche es erneut.";
};

/* Tipp-Indikator waehrend die KI antwortet */
function watchAI() {
  var aim = document.getElementById("aim");
  if (!aim || aim.dataset.lxw) return;
  aim.dataset.lxw = "1";
  var typing = null;
  new MutationObserver(function () {
    var msgs = aim.querySelectorAll(".mg");
    var last = msgs[msgs.length - 1];
    if (last && last.classList.contains("me") && !typing) {
      typing = document.createElement("div");
      typing.className = "mg";
      typing.innerHTML = "<img src='" + CAT_AV + "' style='width:22px;height:22px;border-radius:7px;vertical-align:-5px;margin-right:6px'>Lunex schreibt <span class='lx-dots'>…</span>";
      aim.appendChild(typing);
      typing.scrollIntoView({ block: "nearest" });
    } else if (last && !last.classList.contains("me") && typing) {
      typing.remove(); typing = null;
    }
  }).observe(aim, { childList: true });
}

/* Panel anpassen: Name, Avatar, Begruessung, Vorschlaege */
var AI_DONE = false;
function customizeAI() {
  watchAI();
  var p = document.getElementById("aip");
  if (!p) return;
  var b = document.getElementById("aib");
  if (b && b.textContent !== "🐱") b.textContent = "🐱";
  var head = p.querySelector(".aih b");
  if (head && /Luna/.test(head.textContent)) head.textContent = "Frag Lunex";
  var av = p.querySelector(".aih .ai");
  if (av && !av.querySelector("img")) av.innerHTML = "<img src='" + CAT_AV + "' style='width:36px;height:36px;border-radius:10px' alt='Lunex'>";
  var greet = p.querySelector("#aim .mg");
  if (greet && /Luna|Hi, ich bin/.test(greet.textContent)) {
    greet.textContent = "Hey! Ich bin Lunex. Wie kann ich dir helfen? 🐱";
  }
  var sug = p.querySelector(".aic");
  if (sug && !sug.dataset.lx) {
    sug.dataset.lx = "1";
    sug.innerHTML = ["Wie lade ich Lunex ein?", "Was kann der Bot alles?", "Hilf mir bei AutoMod", "Wie richte ich Tickets ein?"]
      .map(function (x) { return "<button>" + x + "</button>"; }).join("");
    sug.querySelectorAll("button").forEach(function (c) {
      c.onclick = function () {
        var f = p.querySelector("#aif");
        if (f) { f.querySelector("input").value = c.textContent; f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event("submit", { cancelable: true })); }
      };
    });
  }
}

/* ---------- Render-Hook ---------- */
function lxAfter() {
  try {
    if (S.view === "servers") {
      if (!LX.guildsLoaded && !LX.busy) lxGuilds();
      lxInviteTiles(); lxInviteEmpty(); lxIcons();
    } else if (S.view === "dash" && LX.gid === LX.order[S.srv]) {
      if (LX.guildLoadedFor !== LX.gid) lxGuild();
      else if (LX.settings && LX.settingsFor === LX.gid) { lxApply(); lxToggle(); lxStats(); }
    }
    customizeAI();
  } catch (e) { console.warn("lx", e); }
}
var _lxRender = render;
render = function () { _lxRender(); lxAfter(); };
if (S.user && S.user.name === "z0nix") S.user = { name: "Dashboard", id: null, avatar: null };
render();
})();
</script>
</body>
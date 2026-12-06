#!/usr/bin/env python3
"""Build the offline October 2026 review page (adapted from docs/v2-december/tools/build-december-review.py): lessons by grade and date, every new picture and every clip.

    python3 -B docs/v2-october/tools/build-october-review.py --media OCTOBER_MEDIA_ROOT --out NEW_DIR

Reads the 66 candidates (content/v2/october), the OCT-ILLUS-01 manifest, the sound needs
(docs/v2-october/media/needs-sound-asset.tsv) and the October media root (manifest.json, missing.json + bytes).
Pictures still waiting for generation are shown as « en attente » (no stand-in image).
Writes NEW_DIR/index.html, review-data.js and media/ (hard links to the media root). Local files only.
Decisions are made by people in the browser, stored locally per SHA-256 and exported as JSON; nothing is approved here.
"""
import argparse
import html
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]

PAGE = r"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teka V2 — relecture de octobre 2026</title>
<style>
body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#fcf6ef;color:#1f2a44}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #e3d6c6;padding:10px 16px;z-index:2}
h1{font-size:20px;margin:0 0 6px} h2{font-size:18px;margin:22px 0 8px} h3{font-size:16px;margin:14px 0 6px}
nav button,.dec button{margin:2px;padding:6px 10px;border:1px solid #b9a58e;border-radius:6px;background:#fff;cursor:pointer}
nav button[aria-pressed=true]{background:#1f2a44;color:#fff}
main{padding:12px 16px;max-width:1200px} .note{background:#fff7e0;border:1px solid #e8cf86;padding:8px 10px;border-radius:6px}
.lesson{background:#fff;border:1px solid #e3d6c6;border-radius:8px;padding:10px 12px;margin:10px 0}
.act{border-top:1px dashed #e3d6c6;padding-top:8px;margin-top:8px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}
figure{margin:0;width:150px;font-size:12px} figure img{width:150px;height:auto;border:1px solid #ddd;border-radius:6px;background:#fff}
figure.ok img{outline:4px solid #2e8b57} .t{margin:3px 0} .k{color:#6b5b4a;font-size:12px}
audio{height:30px;vertical-align:middle;max-width:260px}
.card{background:#fff;border:1px solid #e3d6c6;border-radius:8px;padding:8px;width:260px}
.card img{width:100%;border-radius:6px} .grid{display:flex;flex-wrap:wrap;gap:10px}
.state{font-weight:600} .accept{color:#2e8b57} .redo{color:#b8860b} .reject{color:#b22222}
textarea{width:100%;min-height:34px}
</style></head><body>
<header><h1>Teka V2 — relecture de octobre 2026 (brouillons)</h1>
<nav id="nav"></nav>
<div><button id="export">Exporter mes décisions (JSON)</button> <span id="count"></span></div></header>
<main>
<p class="note">Tout ce qui est ici est un <b>brouillon contrôlé automatiquement</b> : aucune leçon, image ou voix n’est
relue, écoutée, validée ni autorisée. Les décisions sont gardées dans ce navigateur, par empreinte SHA-256 du fichier
(une image identique garde sa décision), puis exportées. Guide : <code>docs/v2-october/REVUE-HUMAINE.md</code>.
La bonne réponse est encadrée en vert. Les voix sont synthétiques (Piper).</p>
<div id="view"></div></main>
<script src="review-data.js"></script>
<script>
const KEY="teka-v2-october-review/1";
const store=JSON.parse(localStorage.getItem(KEY)||"{}");
const save=()=>{localStorage.setItem(KEY,JSON.stringify(store));count();};
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);
const A=D.assets;
function count(){document.getElementById("count").textContent=Object.keys(store).length+" décision(s) enregistrée(s)";}
function dec(id,label){const s=store[id]||{};const lab={accept:"Accepter",redo:"À refaire",reject:"Refuser"};
 return `<div class="dec" data-id="${id}" data-label="${esc(label)}">${Object.entries(lab).map(([k,v])=>`<button data-v="${k}">${v}</button>`).join("")}
 <span class="state ${s.v||""}">${s.v?lab[s.v]:"non relu"}</span><textarea placeholder="Note précise (mot, problème)">${esc(s.note||"")}</textarea></div>`;}
function pic(ref,ok){const a=A[ref];if(!a||!a.sha256)return `<figure class="${ok?"ok":""}"><div style="width:150px;height:100px;border:2px dashed #b22222;display:flex;align-items:center;justify-content:center;text-align:center;color:#b22222">EN ATTENTE<br>d’illustration</div><figcaption>${esc(ref)}${a?" — "+esc(a.altFr):""}</figcaption></figure>`;
 return `<figure class="${ok?"ok":""}"><img loading="lazy" src="media/${a.sha256}.webp" alt="${esc(a.altFr)}"><figcaption>${esc(a.altFr)}${a.isNew?" <b>(nouvelle)</b>":a.isDec?" <i>(décembre)</i>":""}</figcaption></figure>`;}
function snd(ref,label,text){const a=A[ref];if(!a||!a.sha256)return `<div class="t"><span class="k">${label}</span> ${esc(text)} <b style="color:#b22222">(pas encore synthétisé)</b></div>`;
 return `<div class="t"><span class="k">${label}</span> ${esc(text)} <audio controls preload="none" src="media/${a.sha256}.wav"></audio></div>`;}
function lessons(g){let h="";for(const L of D.lessons.filter(l=>l.grade===g)){
 h+=`<div class="lesson" id="${L.id}"><h3>${L.date} — ${esc(L.title)} <span class="k">${L.id} · ${L.objectives.join(", ")}</span>${L.waiting?' <b style="color:#b22222">WAITING_FOR_ILLUSTRATIONS</b>':""}</h3>`;
 if(L.sounds.length)h+=`<div class="note">Son à enregistrer (needs_sound_asset) : ${L.sounds.map(esc).join(" · ")}</div>`;
 for(const a of L.activities){h+=`<div class="act"><div class="k">${a.key} · ${a.kind}</div><div class="row">${pic(a.intro)}</div>`;
  h+=snd(a.audio.INTRO,"Démonstration :",a.introFr)+snd(a.audio.PROMPT,"Consigne :",a.promptFr)+snd(a.audio.HELP,"Aide :",a.helpFr)+snd(a.audio.POS,"Bravo :",a.positiveFr)+snd(a.audio.RETRY,"Encore :",a.retryFr);
  if(a.adult)h+=`<div class="t"><span class="k">Adulte :</span> ${esc(a.adult)}</div>`;
  h+=`<div class="row">${a.pictures.map(p=>pic(p.ref,p.ok)+(p.label?"":"")).join("")}</div>`;
  if(a.answer)h+=`<div class="t"><span class="k">Réponse attendue :</span> ${esc(a.answer)}</div>`;h+=`</div>`;}
 h+=dec("lesson:"+L.id+":"+L.sha,"Leçon "+L.id)+`</div>`;}return h;}
function newArt(){let h=`<p>${D.newArt.length} nouvelles images (lot OCT-ILLUS-01) : production locale (formes, chiffres, lettres, collections) ou génération IA via Codex. Vérifier : style du jardin d’Oka, lisibilité, aucun indice de réponse, rien de choquant.</p><div class="grid">`;
 for(const n of D.newArt){h+=`<div class="card"><img loading="lazy" src="media/${n.sha256}.webp" alt="${esc(n.altFr)}"><div><b>${esc(n.altFr)}</b></div><div class="k">${n.mediaId} · ${n.production} · ${n.sha256.slice(0,12)}…</div><div class="k">${esc(n.brief)}</div><div class="k">Utilisée par : ${n.usedBy.join(", ")}</div>${dec("art:"+n.sha256,n.mediaId)}</div>`;}
 return h+"</div>";}
function audioList(g){const rows=D.audio.filter(r=>r.grade===g);let h=`<p>${rows.length} enregistrements candidats (${g}). Écouter au casque et sur haut-parleurs ; décision par empreinte.</p>`;
 for(const r of rows){h+=`<div class="lesson"><div class="k">${r.ids.join(", ")} · ${(r.durationMs/1000).toFixed(1)} s</div><div>${esc(r.transcriptFr)}</div><audio controls preload="none" src="media/${r.sha256}.wav"></audio>${dec("audio:"+r.sha256,r.ids[0])}</div>`;}return h;}
const tabs=[["PS","Leçons PS",()=>lessons("PS")],["MS","Leçons MS",()=>lessons("MS")],["GS","Leçons GS",()=>lessons("GS")],["ART","Nouvelles images",newArt],["APS","Écoute PS",()=>audioList("PS")],["AMS","Écoute MS",()=>audioList("MS")],["AGS","Écoute GS",()=>audioList("GS")]];
function show(k){for(const b of document.querySelectorAll("nav button"))b.setAttribute("aria-pressed",b.dataset.k===k);document.getElementById("view").innerHTML=tabs.find(t=>t[0]===k)[2]();}
document.getElementById("nav").innerHTML=tabs.map(t=>`<button data-k="${t[0]}">${t[1]}</button>`).join("");
document.getElementById("nav").onclick=e=>{if(e.target.dataset.k)show(e.target.dataset.k);};
document.getElementById("view").addEventListener("click",e=>{const v=e.target.dataset.v;if(!v)return;const d=e.target.closest(".dec");
 const id=d.dataset.id;store[id]={...(store[id]||{}),v,label:d.dataset.label,at:new Date().toISOString()};save();
 const s=d.querySelector(".state");s.className="state "+v;s.textContent=e.target.textContent;});
document.getElementById("view").addEventListener("change",e=>{if(e.target.tagName!=="TEXTAREA")return;const id=e.target.closest(".dec").dataset.id;store[id]={...(store[id]||{}),note:e.target.value};save();});
document.getElementById("export").onclick=()=>{const name=prompt?null:null;const blob=new Blob([JSON.stringify({schema:"teka-v2-october-review-decisions/1",page:D.build,exportedAt:new Date().toISOString(),reviewer:"(à compléter : nom, rôle)",decisions:store},null,1)],{type:"application/json"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="decisions-octobre-2026.json";a.click();};
count();show("PS");
</script></body></html>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    media, out = Path(a.media), Path(a.out)
    out.mkdir(parents=False, exist_ok=False)
    (out / "media").mkdir()
    man = json.loads((media / "manifest.json").read_text(encoding="utf-8"))
    by_ref = {"%s@%s" % (x["mediaId"], x["version"]): x for x in man["assets"]}
    reqs = json.loads((ROOT / "content/v2/october/illustration-requests.json").read_text(encoding="utf-8"))
    dec_ids = {"%s@%s" % (r["mediaId"], r["version"]) for r in json.loads((ROOT / "content/v2/december/illustration-requests.json").read_text(encoding="utf-8"))["requests"]}
    missing = json.loads((media / "missing.json").read_text(encoding="utf-8")) if (media / "missing.json").is_file() else {}
    sounds = {}
    tsv = ROOT / "docs/v2-october/media/needs-sound-asset.tsv"
    if tsv.is_file():
        import csv
        with open(tsv, encoding="utf-8") as fh:
            for row in csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE):
                sounds.setdefault(row["slot"], []).append("%s %s (%s) : %s" % (row["activityKey"], row["role"], row["kind"], row["spec"]))
    new_ids = {"%s@%s" % (r["mediaId"], r["version"]): r for r in reqs["requests"]}
    assets, lessons, used_by, audio = {}, [], {}, {}
    import hashlib
    for f in sorted((ROOT / "content/v2/october").glob("*/*.json")):
        raw = f.read_bytes()
        c = json.loads(raw)
        L, g = c["fixture"]["lesson"], c["fixture"]["grade"]
        for r in c["media"]["requests"]:
            ref = "%s@%s" % (r["mediaId"], r["version"])
            x = by_ref.get(ref)
            if x is None:
                if ref not in missing:
                    raise SystemExit("%s: %s neither in the media root nor listed as missing" % (f, ref))
                assets[ref] = {"sha256": None, "altFr": r.get("altFr") or r.get("transcriptFr"), "isNew": ref in new_ids, "isDec": ref in dec_ids}
                continue
            assets[ref] = {"sha256": x["sha256"], "altFr": x.get("altFr"), "isNew": ref in new_ids, "isDec": ref in dec_ids}
            if r["kind"] == "illustration" and ref in new_ids:
                used_by.setdefault(ref, set()).add("%s %s" % (g, c["fixture"]["plannedDate"][5:]))
            if r["kind"] == "audio":
                k = audio.setdefault(x["sha256"], {"sha256": x["sha256"], "grade": g, "durationMs": x["durationMs"], "transcriptFr": x["transcriptFr"], "ids": []})
                k["ids"].append(r["mediaId"])
        acts = []
        for act in L["activities"]:
            p, kind = act["params"], act["kind"]
            pics, answer = [], None
            if kind == "listen_and_choose":
                pics = [{"ref": "%s@%s" % (ch["illustration"]["mediaId"], ch["illustration"]["version"]), "ok": ch["key"] == p["correctKey"]} for ch in p["choices"]]
            elif kind in ("sort_by_group", "compare_quantities", "match_equal_sets"):
                if kind == "match_equal_sets":
                    pics.append({"ref": "%s@%s" % (p["model"]["illustration"]["mediaId"], p["model"]["illustration"]["version"]), "ok": False})
                for gr in p.get("groups", []):
                    pics.append({"ref": "%s@%s" % (gr["illustration"]["mediaId"], gr["illustration"]["version"]), "ok": False})
                if kind == "sort_by_group":
                    pics += [{"ref": "%s@%s" % (i["illustration"]["mediaId"], i["illustration"]["version"]), "ok": False} for i in p["items"]]
                    answer = "; ".join("%s → %s" % (i["labelFr"], i["groupKey"]) for i in p["items"])
                elif kind == "compare_quantities":
                    answer = "%s ; quantités %s" % (p.get("target"), ", ".join("%s=%s" % (gr["key"], gr.get("quantity")) for gr in p["groups"]))
                else:
                    answer = json.dumps({k: v for k, v in p.items() if k not in ("model", "groups")}, ensure_ascii=False)
            elif kind == "order_sequence":
                pics = [{"ref": "%s@%s" % (i["illustration"]["mediaId"], i["illustration"]["version"]), "ok": False} for i in p["items"]]
                answer = "ordre : " + " → ".join(i["labelFr"] for i in p["items"])
            elif kind == "build_collection":
                pics = [{"ref": "%s@%s" % (p["token"]["illustration"]["mediaId"], p["token"]["illustration"]["version"]), "ok": False}]
                pics += [{"ref": "%s@%s" % (t["illustration"]["mediaId"], t["illustration"]["version"]), "ok": False} for t in p["targets"]]
                answer = json.dumps({k: v for k, v in p.items() if k not in ("token", "targets")}, ensure_ascii=False)
            elif kind == "guided_practice":
                pics = [{"ref": "%s@%s" % (s["illustration"]["mediaId"], s["illustration"]["version"]), "ok": False} for s in p["steps"]]
            acts.append({"key": act["key"], "kind": kind, "intro": "%s@%s" % (act["introIllustration"]["mediaId"], act["introIllustration"]["version"]),
                         "introFr": act["introFr"], "promptFr": act["promptFr"], "helpFr": act["helpFr"], "positiveFr": act["positiveFr"],
                         "retryFr": act["retryFr"], "adult": p.get("adultPromptFr"), "pictures": pics, "answer": answer,
                         "audio": {role: "%s@%s" % (act[f]["mediaId"], act[f]["version"]) for f, role in
                                   (("introAudio", "INTRO"), ("promptAudio", "PROMPT"), ("helpAudio", "HELP"), ("positiveAudio", "POS"), ("retryAudio", "RETRY"))}})
        lessons.append({"id": c["lessonId"], "grade": g, "date": c["fixture"]["plannedDate"], "title": L["titleFr"],
                        "objectives": L.get("objectiveIds", L.get("objectives", [])), "activities": acts,
                        "sha": hashlib.sha256(raw).hexdigest()[:16],
                        "waiting": any(assets[k]["sha256"] is None for k in ("%s@%s" % (q["mediaId"], q["version"]) for q in c["media"]["requests"] if q["kind"] == "illustration")),
                        "sounds": sounds.get("%s/%s" % (c["fixture"]["plannedDate"], g), [])})
    new_art = []
    for ref, r in new_ids.items():
        if ref in assets and assets[ref]["sha256"]:
            new_art.append({"mediaId": r["mediaId"], "sha256": assets[ref]["sha256"], "altFr": r["altFr"], "brief": r["brief"],
                            "production": r["production"], "usedBy": sorted(used_by.get(ref, []))})
    files = {v["sha256"] for v in assets.values() if v["sha256"]}
    for sha in files:
        src = next(media.glob(sha + ".*"))
        dst = out / "media" / src.name
        try:
            os.link(src, dst)
        except OSError:
            shutil.copyfile(src, dst)
    data = {"build": "october-2026 drafts", "assets": assets, "lessons": lessons, "newArt": new_art, "audio": list(audio.values())}
    (out / "review-data.js").write_text("const D=" + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    (out / "index.html").write_text(PAGE, encoding="utf-8")
    print("lessons %d, new pictures %d, clips %d, files %d" % (len(lessons), len(new_art), len(audio), len(files)))


if __name__ == "__main__":
    main()

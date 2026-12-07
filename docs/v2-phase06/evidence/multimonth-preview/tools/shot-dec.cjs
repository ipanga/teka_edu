const fs=require("node:fs");const [O,fam,out]=process.argv.slice(2);
(async()=>{const pw=require("node:module").createRequire(process.cwd()+"/package.json")("@playwright/test");
const b=await pw.webkit.launch();const fx=JSON.parse(fs.readFileSync(fam,"utf8"));
for (const [w,h] of [[1440,900],[390,844]]){const ctx=await b.newContext({baseURL:O,locale:"fr-FR",viewport:{width:w,height:h},reducedMotion:"reduce"});
await ctx.addCookies([{name:"teka3e.session_token",value:fx.cookie.split("teka3e.session_token=").pop().split(";")[0],url:O,httpOnly:true,sameSite:"Lax"}]);
const p=await ctx.newPage();const ps=fx.children.find(c=>c.grade==="PS").id.toLowerCase();
await p.goto(`/app/pilote/${ps}/bibliotheque`,{waitUntil:"networkidle"});
const c=p.locator("button.act-card",{hasText:"Les couleurs du marché"}).nth(1);await c.scrollIntoViewIfNeeded();await p.waitForTimeout(500);
await p.screenshot({path:`${out}/after-1231-library-PS-${w}-couleurs-dec.png`});
const v=p.locator("button.act-card",{hasText:"vacances"}).first();await v.scrollIntoViewIfNeeded();await p.waitForTimeout(500);
await p.screenshot({path:`${out}/after-1231-library-PS-${w}-vacation-card.png`});await ctx.close();}
await b.close();})();

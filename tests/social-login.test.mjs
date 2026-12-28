import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const runtime = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
const source = runtime.slice(runtime.indexOf("async function cloudSocialSections("), runtime.indexOf("async function openCloudLoginDialog("));
test("generated account names have a friendly label without replacing the login identity", () => {
  const context = vm.createContext({});
  vm.runInContext(runtime.slice(runtime.indexOf("function getCloudUserDisplayName("), runtime.indexOf("function setCloudSessionState(")), context);
  const user = { username: "user-9a9d35a3e566", email: "joao.silva+cloud@example.test" };
  assert.equal(context.getCloudUserDisplayName(user), "Joao Silva");
  assert.equal(user.username, "user-9a9d35a3e566");
  assert.equal(context.getCloudUserDisplayName({ username: "my-handle", email: user.email }), "my-handle");
  assert.equal(context.getCloudUserDisplayName({ username: user.username }), user.username);
});
function harness({blocked=false, provider="google", destination="https://accounts.google.com/o/oauth2/v2/auth", authenticated=true, user={id:1,username:"sample"}, providers=["google","facebook","not-supported"]}={}) {
  const listeners = new Map(), intervals = [], calls = [], metrics = [];
  let state = null, closed = false;
  const popup = {location:{href:""},get closed(){return closed;},close(){closed=true;}};
  const window = {open:()=>blocked?null:popup,location:new URL("https://webmars.test/"),
    addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name)=>listeners.delete(name),
    setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},setTimeout:()=>2,clearTimeout(){},
    WebMarsUsage:{getContext:()=>"internal",track:(...args)=>metrics.push(args)}};
  const env = {window,URL,AbortSignal,cloudApiBase:"https://backmars.test/api",cloudSessionEpoch:1,cloudUser:{id:1},translateText:(s,vars)=>String(s).replace(/\{(\w+)\}/g,(_,k)=>vars?.[k]??`{${k}}`),
    cloudRequestJson:async(path,options)=>{calls.push({path,options});
      if(path.endsWith("/start"))return{url:destination,state:"flow-123"};
      if(path==="/me" && options?.method==="PATCH")return{user:{...user,username:options.body.username}};
      if(path==="/me")return{authenticated,user:authenticated?user:null};
      return{providers};},
    setCloudSessionState:(...args)=>state=args,refreshCloudProjectSyncDocuments:()=>Promise.resolve(),
    getCloudUserDisplayName:user=>user.username,describeCloudError:error=>error.message};
  vm.createContext(env);vm.runInContext(source,env);
  return {env,popup,listeners,intervals,calls,metrics,get state(){return state;},
    run:(dialog={setMessage(){}}, intent="login")=>env.startCloudSocialLogin(provider,intent,dialog),
    message:(changes={})=>listeners.get("message")?.({origin:"https://backmars.test",source:popup,
      data:{type:"webmars-social-auth",state:"flow-123",provider,status:"created"},...changes})};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("social login rejects messages from another origin, window or flow, then verifies the Cloud session",async()=>{
  const h=harness();const pending=h.run();await tick();
  h.message({origin:"https://attacker.test"});h.message({source:{}});
  h.message({data:{type:"webmars-social-auth",state:"wrong",provider:"google",status:"created"}});
  assert.equal(h.calls.filter(c=>c.path==="/me").length,0);
  h.message();const result=await pending;
  assert.equal(result.close,true);assert.equal(h.state[0],"authenticated");
  assert.equal(h.calls[0].options.body.context,"internal");
  assert(h.metrics.some(([event,detail])=>event==="account_created"&&detail==="google"));
  assert.equal(h.listeners.size,0);assert.equal(h.popup.closed,true);
});

test("popup denial, cancellation, untrusted destinations and missing sessions do not report successful login",async()=>{
  await assert.rejects(harness({blocked:true}).run(),/Allow the sign-in/);
  await assert.rejects(harness({destination:"https://attacker.test/login"}).run(),/Invalid sign-in destination/);
  const cancelled=harness();const waiting=cancelled.run();await tick();cancelled.popup.close();cancelled.intervals[0]();
  assert.equal((await waiting).close,false);assert.equal(cancelled.state,null);
  const missing=harness({authenticated:false});const pending=missing.run();await tick();missing.message();
  await assert.rejects(pending,/Social sign-in failed/);assert.equal(missing.state,null);
});

test("provider discovery builds native dialog actions only for supported providers",async()=>{
  const h=harness({providers:["google","github","microsoft","apple","facebook","discord","not-supported"]});
  const sections=await h.env.cloudSocialSections();
  assert.equal(sections.length,1);
  assert.deepEqual(sections[0].fields.map(f=>f.name),[
    "social-google","social-github","social-microsoft","social-apple","social-facebook","social-discord"
  ]);
  assert(sections[0].fields.every(f=>f.type==="button"&&typeof f.onClick==="function"&&f.socialProvider));
});

test("multi-provider sign-in validates each provider host and resumes username setup",async()=>{
  const hosts={
    github:"https://github.com/login/oauth/authorize",
    microsoft:"https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    apple:"https://appleid.apple.com/auth/authorize",
    facebook:"https://www.facebook.com/v25.0/dialog/oauth",
    discord:"https://discord.com/oauth2/authorize"
  };
  for (const [provider, destination] of Object.entries(hosts)) {
    const h=harness({provider, destination, user:{id:1,username:"user-123456789abc"}});
    let prompted=false;
    h.env.runDialogForm=async form=>{
      prompted=true;
      return (await form.beforeResolve({username:`${provider}-dev`},{setBusy(){},setMessage(){}})).result;
    };
    const pending=h.run(); await tick(); h.message({data:{type:"webmars-social-auth",state:"flow-123",provider,status:"created"}});
    assert.equal((await pending).close,true,provider);
    assert.equal(prompted,true,provider);
    assert.equal(h.state[1].username,`${provider}-dev`,provider);
    await assert.rejects(harness({provider, destination:"https://attacker.test/auth"}).run(),/Invalid sign-in destination/);
  }
});

test("cancelling the parent closes the Google popup and removes pending listeners", async()=>{
  const h=harness(); let cancel;
  const pending=h.run({setMessage(){},setBusy(){},setCancelHandler:fn=>{cancel=fn;}});
  await tick(); cancel();
  assert.equal((await pending).close,false);
  assert.equal(h.popup.closed,true);
  assert.equal(h.listeners.size,0);
  assert.equal(h.state,null);
});

test("Google accounts with an unfinished username resume setup on later logins", async()=>{
  const h=harness({user:{id:1,username:"user-123456789abc"}});
  let prompted=false;
  h.env.runDialogForm=async form=>{
    prompted=true;
    return (await form.beforeResolve({username:"chosen-name"},{setBusy(){},setMessage(){}})).result;
  };
  const pending=h.run(); await tick();
  h.message({data:{type:"webmars-social-auth",state:"flow-123",provider:"google",status:"success"}});
  assert.equal((await pending).close,true);
  assert.equal(prompted,true);
  assert.equal(h.state[1].username,"chosen-name");
  assert(h.calls.some(c=>c.path==="/me"&&c.options?.method==="PATCH"));
});

test("cancelling Google username setup signs out without completing the original action",async()=>{
  const h=harness({user:{id:1,username:"user-123456789abc"}});
  h.env.runDialogForm=async()=>({ok:false});
  const pending=h.run(); await tick(); h.message();
  assert.equal((await pending).close,false);
  assert(h.calls.some(c=>c.path==="/logout"));
  assert.equal(h.state[0],"anonymous");
});

test("an old Google popup or identity response cannot update a new session", async () => {
  for (const phase of ["start", "popup", "identity"]) {
    const h = harness();
    const original = h.env.cloudRequestJson;
    let release;
    h.env.cloudRequestJson = async (path, options) => {
      const response = await original(path, options);
      if ((phase === "start" && path.endsWith("/start")) || (phase === "identity" && path === "/me")) {
        await new Promise(resolve => { release = resolve; });
      }
      return response;
    };
    const pending = h.run();
    await tick();
    if (phase === "identity") { h.message(); await tick(); }
    h.env.cloudApiBase = "https://another-backmars.test/api";
    h.env.cloudSessionEpoch++;
    if (phase === "popup") h.listeners.get("webmars:cloud-session-changed")?.();
    else release();
    await tick();
    assert.equal(h.popup.closed, true, phase);
    assert.equal((await pending)?.result?.ok, false, phase);
    assert.equal(h.calls.filter(call => call.path === "/me").length, phase === "identity" ? 1 : 0);
    assert.equal(h.state, null);
    assert.equal(h.listeners.size, 0);
  }
});

test("changing the session before a pending merge confirmation blocks submission", async () => {
  const h = harness();
  const original = h.env.cloudRequestJson;
  const mergeCalls = [];
  h.env.cloudRequestJson = async (path, options) => {
    if (path !== "/auth/merge") return original(path, options);
    mergeCalls.push(options?.method || "GET");
    return { source: { username: "source" }, target: "target", projects: 1, publications: 0 };
  };
  h.env.runDialogForm = async form => {
    h.env.cloudSessionEpoch++;
    return (await form.beforeResolve({ password: "sample-pass" }, { setBusy(){}, setMessage(){} })).result;
  };
  const pending = h.run(undefined, "link");
  await tick();
  h.message({ data: { type: "webmars-social-auth", state: "flow-123", provider: "google", status: "merge_required" } });
  await pending;
  assert.deepEqual(mergeCalls, ["GET"]);
  assert.equal(h.state, null);
  assert.equal(h.popup.closed, true);
  assert.equal(h.listeners.size, 0);
});

test("a merge result only continues sign-in for the current target session", async () => {
  for (const changeSession of [false, true]) {
    const h = harness();
    const original = h.env.cloudRequestJson;
    let respond;
    h.env.cloudRequestJson = async (path, options) => {
      if (path !== "/auth/merge") return original(path, options);
      if (!options) return { source: { username: "source" }, target: "target", projects: 1, publications: 0 };
      assert.equal(options.method, "POST");
      return new Promise(resolve => { respond = resolve; });
    };
    h.env.runDialogForm = async form => (await form.beforeResolve(
      { password: "sample-pass" }, { setBusy(){}, setMessage(){} }
    )).result;
    const pending = h.run(undefined, "link");
    await tick();
    h.message({ data: { type: "webmars-social-auth", state: "flow-123", provider: "google", status: "merge_required" } });
    await tick();
    assert.equal(typeof respond, "function");
    if (changeSession) h.env.cloudSessionEpoch++;
    respond({ ok: true, user: { id: 1, username: "target" } });
    assert.equal((await pending).result.ok, !changeSession);
    assert.equal(h.calls.filter(call => call.path === "/me").length, changeSession ? 0 : 1);
    assert.equal(h.state?.[0], changeSession ? undefined : "authenticated");
    assert.equal(h.popup.closed, true);
    assert.equal(h.listeners.size, 0);
  }
});

test("stale username setup cannot rename or sign out the replacement account", async () => {
  const h = harness({ user: { id: 1, username: "user-123456789abc" } });
  h.env.runDialogForm = async form => {
    h.env.cloudSessionEpoch++;
    return (await form.beforeResolve({ username: "sample-name" }, { setBusy(){}, setMessage(){} })).result;
  };
  const pending = h.run();
  await tick();
  h.message();
  assert.equal((await pending)?.result?.ok, false);
  assert.equal(h.state, null);
  assert.deepEqual(h.calls.map(call => [call.path, call.options?.method]), [["/auth/google/start", "POST"], ["/me", undefined]]);
});

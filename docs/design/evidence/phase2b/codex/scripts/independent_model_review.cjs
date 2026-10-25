const fs=require('fs');
const M=require('/Users/Apple/Documents/AppDev/Flutter/teka_edu/prototypes/phase2b/shared/model.js');
const now=1792940000000;
const db={households:[{id:'home-A',status:'active'},{id:'home-B',status:'active'}],children:[{id:'sibling-1',householdId:'home-A'},{id:'sibling-2',householdId:'home-A'},{id:'other-PS',householdId:'home-B'}],memberships:[{id:'member-A',userId:'adult-A',householdId:'home-A',status:'active',role:'owner'},{id:'member-B',userId:'adult-B',householdId:'home-B',status:'active',role:'owner'},{id:'member-carer',userId:'carer',householdId:'home-A',status:'active',role:'caregiver'}],grants:[{membershipId:'member-carer',childId:'sibling-2',permission:'read'}],superadmins:[{id:'staff',status:'active',verified:true,mfaEnrolled:true},{id:'staff-2',status:'active',verified:true,mfaEnrolled:true}]};
const actor=(id,roles=[],mfa=false)=>({userId:id,status:'active',verified:true,globalRoles:roles,session:{valid:true,mfa,recentAuthAt:now-1000,recentAuthMfa:mfa}});
const can=(a,act,r={},d=db)=>M.can(a,act,r,{db:d,now});
const checks=[];function t(name,pass,detail){checks.push({name,pass:!!pass,detail});}
t('Owner reads own first sibling',can(actor('adult-A'),'child:read',{childId:'sibling-1'}).allow);
t('Same-level sibling has independent child identity',can(actor('adult-A'),'child:read',{childId:'sibling-2'}).allow);
t('Other household child rejected even with forged household hint',!can(actor('adult-A'),'child:read',{childId:'other-PS',householdId:'home-A'}).allow);
t('Caregiver assigned child readable',can(actor('carer'),'child:read',{childId:'sibling-2'}).allow);
t('Caregiver unassigned sibling rejected',!can(actor('carer'),'child:read',{childId:'sibling-1'}).allow);
t('Read-only caregiver cannot write',!can(actor('carer'),'child:record',{childId:'sibling-2'}).allow);
t('Global Superadmin cannot automatically read child',!can(actor('staff',['superadmin'],true),'child:read',{childId:'sibling-1'}).allow);
t('Pedagogical admin cannot read family records',!can(actor('ped',['pedagogical_admin'],true),'child:read',{childId:'sibling-1'}).allow);
t('Ordinary adult denied platform user list',!can(actor('adult-A'),'admin:user_list').allow);
t('Superadmin missing MFA denied',!can(actor('staff',['superadmin'],false),'admin:user_list').allow);
t('Pedagogical admin missing MFA denied privileged draft write',!can(actor('ped',['pedagogical_admin'],false),'curriculum:draft').allow);
t('Editorial owner missing MFA denied acceptance',!can(actor('editor',['editorial_owner'],false),'curriculum:record_owner_acceptance').allow);
t('Household owner cannot accept monthly package',!can(actor('adult-A'),'curriculum:record_owner_acceptance').allow);
t('Privileged future recent-auth proof rejected',!can({...actor('staff',['superadmin'],true),session:{valid:true,mfa:true,recentAuthAt:now+600000,recentAuthMfa:true}},'admin:config_update').allow);
t('Self-demotion rejected',can(actor('staff',['superadmin'],true),'admin:role_superadmin_revoke',{targetUserId:'staff'}).code==='self_demotion_forbidden');
t('Self-suspension rejected',can(actor('staff',['superadmin'],true),'admin:user_suspend',{targetUserId:'staff'}).code==='self_suspension_forbidden');
const b=[];M.bindDay(b,'sibling-1','2026-10-26','lesson-A');t('Day guard rejects different lesson for same child/day',!M.bindDay(b,'sibling-1','2026-10-26','lesson-B').ok);t('Day guard permits different sibling same day',M.bindDay(b,'sibling-2','2026-10-26','lesson-B').ok);t('Day guard permits resumed logical session another day',M.bindDay(b,'sibling-1','2026-10-27','lesson-A').ok);
const data={sessions:[{id:'L',childId:'sibling-1',lessonKey:'key',activityCount:1}],events:[{sessionId:'L',kind:'activity_done',actualDate:'2026-09-30',activity:1},{sessionId:'L',kind:'session_closed',actualDate:'2026-09-30'}],observations:[],lessons:{key:{activities:[{n:1,serves:['competency-X']}]}}};
const all=M.childStats('sibling-1',data);t('Completion does not create observation',all.sessionsCompleted===1&&all.observations===0);
const period={sessions:data.sessions.concat({id:'L2',childId:'sibling-1',lessonKey:'key',activityCount:1}),events:data.events.concat({sessionId:'L2',kind:'activity_done',actualDate:'2026-10-02',activity:1}),observations:[],lessons:data.lessons};const out=M.childStats('sibling-1',period,{from:'2026-10-01',to:'2026-10-31'});t('October repeat is not first-ever introduction',out.introduced.length===0&&out.revisited.length===1,{introduced:out.introduced,revisited:out.revisited});
const suppressed=M.suppress({rows:[{key:'week1',cells:[{key:'PS',value:2,households:2},{key:'GS',value:99,households:20}]},{key:'week2',cells:[{key:'PS',value:44,households:20},{key:'GS',value:77,households:20}]}]});t('Small cohort suppressed with complementary protection',suppressed.rows.flatMap(r=>r.cells).every(c=>c.suppressed&&c.value===null));

t('Qualified Superadmin requires explicit verified and enrolled proof',M.qualifiedSupers({superadmins:[{id:'known',status:'active',verified:true,mfaEnrolled:true},{id:'unknown',status:'active'}]}).length===1);
t('Unverified or unenrolled or revoked staff are not qualified',M.qualifiedSupers({superadmins:[{id:'x',status:'active',verified:false,mfaEnrolled:true},{id:'y',status:'active',verified:true,mfaEnrolled:false},{id:'z',status:'active',verified:true,mfaEnrolled:true,roleRevoked:true}]}).length===0);
for (const role of ['superadmin','pedagogical_admin','editorial_owner']) t('Staff self-deletion denied: '+role,can(actor('staff',[role],true),'account:self_delete').code==='staff_role_held');
for (const role of ['superadmin','pedagogical_admin','editorial_owner']) t('Staff MFA disable denied: '+role,can(actor('staff',[role],true),'account:mfa_disable').code==='staff_mfa_mandatory');
const revokedDb=JSON.parse(JSON.stringify(db));revokedDb.grants[0].revokedAt='2026-10-25';t('Revoked caregiver grant denied on next decision',can(actor('carer'),'child:read',{childId:'sibling-2'},revokedDb).code==='not_found');
const dataLate=JSON.parse(fs.readFileSync('/private/tmp/teka-phase2b-audit/codex-c3-late-recording.json','utf8')).data;const late=M.childStats('child-A',dataLate,{from:'2026-10-26',to:'2026-10-26'});t('Out-of-order ingestion preserves latest actual open date',late.sessionsPaused===1,{sessionsPaused:late.sessionsPaused});


t('Qualified staff may perform a sensitive config action with fresh MFA proof',can(actor('staff',['superadmin'],true),'admin:config_update').allow);
t('Staff recovery-code regeneration accepts fresh MFA proof',can(actor('staff',['superadmin'],true),'account:recovery_codes').allow);
const passwordOnlyFresh={...actor('staff',['superadmin'],true),session:{valid:true,mfa:true,recentAuthAt:now-1000,recentAuthMfa:false}};
t('Staff password-only step-up denied even when sign-in used MFA',can(passwordOnlyFresh,'account:recovery_codes').code==='recent_auth_required');
t('Parent without enrolled MFA may export after fresh password proof',can(actor('adult-A',[],false),'account:export').allow);

const receipt={reviewer:'Codex',method:'Independent adversarial examples against Claude-authored pure reference model; NOT backend security verification',checkedAt:new Date().toISOString(),modelPath:'prototypes/phase2b/shared/model.js',checks,passed:checks.filter(c=>c.pass).length,total:checks.length,failed:checks.filter(c=>!c.pass)};const dest=process.argv[2]||'/private/tmp/teka-phase2b-audit/codex-model-initial.json';fs.writeFileSync(dest,JSON.stringify(receipt,null,2));console.log(JSON.stringify({passed:receipt.passed,total:receipt.total,failed:receipt.failed},null,2));

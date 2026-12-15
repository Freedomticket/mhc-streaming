const q = require('' + (process.env.ROOT || '.') + '/packages/common/dist');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const base = { nonProWarranty: true, aiRightsWarranty: true, aiToolName: 'Tool', aiToolLicense: 'Pro plan' };
const run = (o) => q.validateUploadRights({ ...base, ...o });
const human = { leadVocals: 'human', primaryInstrumental: 'human', lyrics: 'human' };
// ISM: human music, AI artwork only -> stays human, full sync tiers
let r = q.validateUploadRights({ nonProWarranty: true, aiStatus: 'human', syncLicensing: true, aiDisclosure: { ...human, artwork: 'ai' } });
ok('ISM human + AI artwork accepted', r.ok && r.value.aiStatus === 'human' && r.value.aiDisclosure.artwork === 'ai');
ok('artwork never changes status', q.minimumAiStatus({ ...human, artwork: 'ai', leadVocals: 'human', primaryInstrumental: 'human', lyrics: 'human', aiSupportingParts: false, promptOnly: false }) === 'human');
// Bezalel: human lyrics, AI lead vocals -> must be ai_generated
const bez = { leadVocals: 'ai', primaryInstrumental: 'human', lyrics: 'human', masteringTool: 'LANDR', humanContribution: 'Lyrics, arrangement' };
ok('Bezalel as ai_generated ok', run({ aiStatus: 'ai_generated', aiDisclosure: bez }).ok);
for (const s of ['human', 'hybrid', 'ai_assisted']) ok('Bezalel cannot be ' + s, !run({ aiStatus: s, aiDisclosure: bez }).ok);
ok('Bezalel no sync', !run({ aiStatus: 'ai_generated', syncLicensing: true, aiDisclosure: bez }).ok);
ok('mastering recorded', run({ aiStatus: 'ai_generated', aiDisclosure: bez }).value.aiDisclosure.masteringTool === 'LANDR');
// mixed lead vocals counts as AI
ok('mixed lead -> ai_generated', q.minimumAiStatus({ ...human, leadVocals: 'mixed', artwork: 'human', aiSupportingParts: false, promptOnly: false }) === 'ai_generated');
ok('mixed lead cannot be hybrid', !run({ aiStatus: 'hybrid', aiDisclosure: { ...human, leadVocals: 'mixed' } }).ok);
// human vocals + AI lyrics -> assisted at least
ok('AI lyrics cannot be human', !run({ aiStatus: 'human', aiDisclosure: { ...human, lyrics: 'ai' } }).ok);
ok('AI lyrics as ai_assisted ok', run({ aiStatus: 'ai_assisted', aiDisclosure: { ...human, lyrics: 'ai' } }).ok);
ok('AI lyrics as hybrid ok', run({ aiStatus: 'hybrid', aiDisclosure: { ...human, lyrics: 'ai' } }).ok);
ok('AI instrumental -> ai_generated', !run({ aiStatus: 'ai_assisted', aiDisclosure: { ...human, primaryInstrumental: 'ai' } }).ok);
ok('prompt-only -> ai_generated', !run({ aiStatus: 'hybrid', aiDisclosure: { ...human, promptOnly: true } }).ok);
ok('supporting AI parts -> assisted', !run({ aiStatus: 'human', aiDisclosure: { ...human, aiSupportingParts: true } }).ok);
// declaring heavier than needed is allowed (honest over-disclosure)
ok('over-declare allowed', run({ aiStatus: 'ai_generated', aiDisclosure: human }).ok);
// instrumental track, no vocals
ok('instrumental human', q.validateUploadRights({ nonProWarranty: true, aiStatus: 'human', aiDisclosure: { ...human, leadVocals: 'none' } }).ok);
// multipart JSON string, bad input, backward compatibility
ok('JSON string parsed', run({ aiStatus: 'ai_generated', aiDisclosure: JSON.stringify(bez) }).ok);
ok('bad JSON rejected', !run({ aiStatus: 'ai_generated', aiDisclosure: '{oops' }).ok);
ok('bad enum rejected', !run({ aiStatus: 'ai_generated', aiDisclosure: { ...human, leadVocals: 'robot' } }).ok);
ok('array rejected', !run({ aiStatus: 'ai_generated', aiDisclosure: [] }).ok);
r = q.validateUploadRights({ nonProWarranty: true, aiStatus: 'human' });
ok('no disclosure still works (back-compat)', r.ok && r.value.aiDisclosure === null);
ok('old client hybrid w/o checklist still works', run({ aiStatus: 'hybrid' }).ok);
// labels
ok('label human none', q.industryAiLabel('human') === null);
ok('label hybrid assisted', q.industryAiLabel('hybrid') === 'AI-Assisted' && q.industryAiLabel('ai_assisted') === 'AI-Assisted');
ok('label ai_generated', q.industryAiLabel('ai_generated') === 'AI-Generated');
ok('humanContribution capped', run({ aiStatus: 'ai_generated', aiDisclosure: { ...bez, humanContribution: 'x'.repeat(900) } }).value.aiDisclosure.humanContribution.length === 500);
console.log('rights fails=', fails); process.exit(fails ? 1 : 0);

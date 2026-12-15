// ── Hybrid platform rights ────────────────────────────────────────────────────
// Single source of truth for non-PRO warranty, AI disclosure, sync licensing
// scopes/prices and revenue splits. Used by media-service and payment-service.

/** Bump whenever the warranty wording changes; stored on every Track. */
export const WARRANTY_VERSION = '2026-12-10';

export const NON_PRO_WARRANTY_TEXT =
  'I warrant that this composition is NOT registered with ASCAP, BMI, SESAC, GMR, or any ' +
  'foreign performing rights organization, and I grant MHC a direct, non-exclusive license to stream it.';

export const AI_RIGHTS_WARRANTY_TEXT =
  'I hold a paid commercial plan with the generative tool used, granting full master and ' +
  'distribution rights for this audio.';

export const AI_STATUSES = ['human', 'hybrid', 'ai_assisted', 'ai_generated'] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

// ── AI disclosure checklist (July 2026 industry labels) ──────────────────────
// IFPI / RIAA / A2IM / WIN / IMPALA publish two track labels: "AI-Generated" (AI lead vocals,
// a key instrumental part, or a prompt-built track) and "AI-Assisted" (humans perform the lead
// vocals and primary instrumental, AI supports). The artist ticks the checklist; the platform
// works out the lightest status it allows and refuses any claim lighter than that, so a track
// with AI lead vocals can never be declared "human" or "hybrid" to reach sync licensing.
// Artwork and mastering tools are recorded for transparency but do not change the audio label.

export type DisclosurePart = 'human' | 'ai' | 'mixed';
export type LeadVocals = DisclosurePart | 'none'; // 'none' = instrumental

export interface AiDisclosure {
  leadVocals: LeadVocals;
  primaryInstrumental: DisclosurePart;
  lyrics: DisclosurePart;
  artwork: DisclosurePart;
  aiSupportingParts: boolean; // AI-made fills, stems or secondary parts
  promptOnly: boolean; // whole track produced from prompts
  masteringTool: string | null;
  humanContribution: string | null; // what the humans wrote, played, arranged or edited
}

export type IndustryAiLabel = 'AI-Generated' | 'AI-Assisted' | null;

/** The label to show listeners and buyers for a stored aiStatus. */
export function industryAiLabel(aiStatus: string): IndustryAiLabel {
  if (aiStatus === 'ai_generated') return 'AI-Generated';
  if (aiStatus === 'ai_assisted' || aiStatus === 'hybrid') return 'AI-Assisted';
  return null;
}

const AI_RANK: Record<string, number> = { human: 0, hybrid: 1, ai_assisted: 1, ai_generated: 2 };
export function aiStatusRank(aiStatus: string): number {
  return AI_RANK[aiStatus] ?? 2;
}

/** Lightest aiStatus this checklist allows. 'mixed' lead vocals count as AI (conservative). */
export function minimumAiStatus(d: AiDisclosure): AiStatus {
  if (d.promptOnly || d.leadVocals === 'ai' || d.leadVocals === 'mixed' || d.primaryInstrumental === 'ai') {
    return 'ai_generated';
  }
  if (d.primaryInstrumental === 'mixed' || d.lyrics !== 'human' || d.aiSupportingParts) return 'ai_assisted';
  return 'human';
}

const PARTS: readonly string[] = ['human', 'ai', 'mixed'];

export type DisclosureResult =
  | { ok: true; value: AiDisclosure | null }
  | { ok: false; error: string };

/** Accepts an object (JSON body) or a JSON string (multipart form). Absent = null. */
export function parseAiDisclosure(input: unknown): DisclosureResult {
  if (input === undefined || input === null || input === '') return { ok: true, value: null };
  let raw: any = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch { return { ok: false, error: 'aiDisclosure must be valid JSON.' }; }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'aiDisclosure must be an object.' };
  }
  const part = (v: unknown, name: string, extra?: string[]): string | null =>
    typeof v === 'string' && (PARTS.includes(v) || (extra ?? []).includes(v)) ? v : null;
  const leadVocals = part(raw.leadVocals, 'leadVocals', ['none']);
  const primaryInstrumental = part(raw.primaryInstrumental, 'primaryInstrumental');
  const lyrics = part(raw.lyrics, 'lyrics');
  const artwork = raw.artwork === undefined ? 'human' : part(raw.artwork, 'artwork');
  if (!leadVocals) return { ok: false, error: 'aiDisclosure.leadVocals must be human, ai, mixed or none.' };
  if (!primaryInstrumental) return { ok: false, error: 'aiDisclosure.primaryInstrumental must be human, ai or mixed.' };
  if (!lyrics) return { ok: false, error: 'aiDisclosure.lyrics must be human, ai or mixed.' };
  if (!artwork) return { ok: false, error: 'aiDisclosure.artwork must be human, ai or mixed.' };
  return {
    ok: true,
    value: {
      leadVocals: leadVocals as LeadVocals,
      primaryInstrumental: primaryInstrumental as DisclosurePart,
      lyrics: lyrics as DisclosurePart,
      artwork: artwork as DisclosurePart,
      aiSupportingParts: isTrue(raw.aiSupportingParts),
      promptOnly: isTrue(raw.promptOnly),
      masteringTool: cleanText(raw.masteringTool, 120),
      humanContribution: cleanText(raw.humanContribution, 500),
    },
  };
}

export const PRO_STATUSES = ['unregistered', 'pro_registered'] as const;
export type ProStatus = (typeof PRO_STATUSES)[number];

// ── Upload rights validation ─────────────────────────────────────────────────

export interface UploadRightsInput {
  aiStatus?: unknown;
  nonProWarranty?: unknown;
  aiRightsWarranty?: unknown;
  aiToolName?: unknown;
  aiToolLicense?: unknown;
  syncLicensing?: unknown;
  aiDisclosure?: unknown;
}

export interface UploadRights {
  aiStatus: AiStatus;
  proStatus: ProStatus;
  syncLicensing: boolean;
  aiToolName: string | null;
  aiToolLicense: string | null;
  aiDisclosure: AiDisclosure | null;
  nonProWarrantyAt: Date;
  aiRightsWarrantyAt: Date | null;
  warrantyVersion: string;
}

export type UploadRightsResult =
  | { ok: true; value: UploadRights }
  | { ok: false; error: string };

/** Multipart form fields arrive as strings; JSON bodies as booleans. */
function isTrue(v: unknown): boolean {
  return v === true || v === 'true' || v === 'on' || v === '1' || v === 1;
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t.slice(0, max) : null;
}

export function validateUploadRights(input: UploadRightsInput, now: Date = new Date()): UploadRightsResult {
  const aiStatus = typeof input.aiStatus === 'string' ? input.aiStatus : '';
  if (!(AI_STATUSES as readonly string[]).includes(aiStatus)) {
    return { ok: false, error: `aiStatus is required and must be one of: ${AI_STATUSES.join(', ')}` };
  }

  if (!isTrue(input.nonProWarranty)) {
    return { ok: false, error: 'You must accept the non-PRO warranty to upload.' };
  }

  const disclosure = parseAiDisclosure(input.aiDisclosure);
  if (!disclosure.ok) return { ok: false, error: disclosure.error };
  if (disclosure.value) {
    const min = minimumAiStatus(disclosure.value);
    if (aiStatusRank(aiStatus) < aiStatusRank(min)) {
      return {
        ok: false,
        error: `Your AI checklist means this track must be declared "${min}", not "${aiStatus}".`,
      };
    }
  }

  const isAi = aiStatus !== 'human';
  let aiToolName: string | null = null;
  let aiToolLicense: string | null = null;
  let aiRightsWarrantyAt: Date | null = null;

  if (isAi) {
    if (!isTrue(input.aiRightsWarranty)) {
      return { ok: false, error: 'AI-involved tracks require the AI commercial rights confirmation.' };
    }
    aiToolName = cleanText(input.aiToolName, 120);
    aiToolLicense = cleanText(input.aiToolLicense, 200);
    if (!aiToolName || !aiToolLicense) {
      return { ok: false, error: 'aiToolName and aiToolLicense (plan name) are required for AI-involved tracks.' };
    }
    aiRightsWarrantyAt = now;
  }

  const syncLicensing = isTrue(input.syncLicensing);
  if (syncLicensing && aiStatus === 'ai_generated') {
    return { ok: false, error: 'Fully AI-generated tracks are not eligible for sync licensing.' };
  }

  return {
    ok: true,
    value: {
      aiStatus: aiStatus as AiStatus,
      proStatus: 'unregistered',
      syncLicensing,
      aiToolName,
      aiToolLicense,
      aiDisclosure: disclosure.value,
      nonProWarrantyAt: now,
      aiRightsWarrantyAt,
      warrantyVersion: WARRANTY_VERSION,
    },
  };
}

// ── ISRC ─────────────────────────────────────────────────────────────────────

/** Canonical form CC-XXX-YY-NNNNN, or null if malformed. */
export function normalizeIsrc(raw: string): string | null {
  const clean = raw.replace(/[-\s]/g, '').toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(clean)) return null;
  return `${clean.slice(0, 2)}-${clean.slice(2, 5)}-${clean.slice(5, 7)}-${clean.slice(7)}`;
}

// ── Production house subscriptions ───────────────────────────────────────────

export const PRODUCTION_HOUSE_TIERS = {
  basic: { name: 'Production House Basic', price: 9900 }, // $99 / month
  pro: { name: 'Production House Pro', price: 49900 }, // $499 / month
} as const;
export type ProductionHouseTier = keyof typeof PRODUCTION_HOUSE_TIERS;

export interface LicenseRevenueSplit {
  platformOps: number;
  ismFund: number;
  governanceFund: number;
  aiFund: number;
  artistPool: number;
}

/** 30% ops / 10% ISM / 5% governance / 5% AI / 50% artist pool. Sums exactly to amount. */
export function splitLicenseRevenue(amountCents: number): LicenseRevenueSplit {
  const platformOps = Math.floor(amountCents * 0.3);
  const ismFund = Math.floor(amountCents * 0.1);
  const governanceFund = Math.floor(amountCents * 0.05);
  const aiFund = Math.floor(amountCents * 0.05);
  const artistPool = amountCents - platformOps - ismFund - governanceFund - aiFund;
  return { platformOps, ismFund, governanceFund, aiFund, artistPool };
}

// ── Per-track sync + master licenses ─────────────────────────────────────────

export const SYNC_LICENSE_SCOPES = {
  web_social: { label: 'Creator / Web & Social', price: 4900 }, // organic social, YouTube, podcasts
  indie_film: { label: 'Indie Film & Festival', price: 24900 },
  broadcast: { label: 'Commercial / Paid Ads & Broadcast', price: 79900 },
} as const;
export type SyncLicenseScope = keyof typeof SYNC_LICENSE_SCOPES;

/** Tier 4 (national TV / enterprise) is never self-serve: it is a quote request. */
export const SYNC_ENTERPRISE_LABEL = 'Enterprise / National TV (Request Quote)';

/** Self-serve: creator keeps 70%. Negotiated enterprise deals: creator keeps 60%. */
export const SYNC_CREATOR_SHARE = 0.7;
export const SYNC_ENTERPRISE_CREATOR_SHARE = 0.6;

export function splitSyncRevenue(
  amountCents: number,
  creatorShare: number = SYNC_CREATOR_SHARE
): { creatorShareCents: number; platformShareCents: number } {
  const creatorShareCents = Math.floor(amountCents * creatorShare);
  return { creatorShareCents, platformShareCents: amountCents - creatorShareCents };
}

/**
 * Which self-serve tiers a track may be licensed for, by how it was created.
 * human: all tiers · hybrid / ai_assisted: web_social + indie_film only · ai_generated: none.
 */
export function allowedSyncScopes(aiStatus: string): SyncLicenseScope[] {
  if (aiStatus === 'human') return ['web_social', 'indie_film', 'broadcast'];
  if (aiStatus === 'hybrid' || aiStatus === 'ai_assisted') return ['web_social', 'indie_film'];
  return [];
}

// ── License certificate clauses ──────────────────────────────────────────────
// Printed on every PDF certificate. Have counsel review before relying on them.

export interface LicenseClause {
  title: string;
  body: string;
}

export function buildLicenseClauses(opts: {
  aiStatus: string;
  aiToolName?: string | null;
  governingLaw: string;
}): LicenseClause[] {
  const human = opts.aiStatus === 'human';
  const warranty = human
    ? 'Licensor represents and warrants that it owns or controls 100% of the rights in the Track, that the Track ' +
      'is 100% human-created without unauthorized third-party samples or generative AI audio, and agrees to ' +
      'indemnify and hold Licensee harmless from direct claims arising from a breach of this warranty, capped at ' +
      'the total License Fee paid herein.'
    : 'Licensor represents and warrants that it owns or controls 100% of the rights in the Track, that the ' +
      `Track's creation method is disclosed on this Certificate as "${opts.aiStatus.replace('_', ' ')}"` +
      (opts.aiToolName ? ` (generative tool: ${opts.aiToolName})` : '') +
      ', that Licensor holds a paid commercial plan with any generative tool used granting full master and ' +
      'distribution rights, that the Track contains no unauthorized third-party samples, and agrees to indemnify ' +
      'and hold Licensee harmless from direct claims arising from a breach of this warranty, capped at the total ' +
      'License Fee paid herein.';

  return [
    {
      title: '1. Grant of Non-Exclusive Rights (Sync & Master)',
      body:
        "Licensor hereby grants Licensee a non-exclusive, non-transferable, worldwide, perpetual right and license " +
        "to synchronize the Musical Composition and Master Recording identified above ('Track') in timed relation " +
        "with the specific audiovisual production named above ('Project'), and to reproduce, distribute, and " +
        'publicly perform the Track solely as embedded within the Project across the permitted media specified in ' +
        'the License Tier.',
    },
    {
      title: '2. Non-PRO / Direct-License Warranty',
      body:
        'Licensor warrants that the Track is not registered with any Performing Rights Organization (including ' +
        'ASCAP, BMI, SESAC, or GMR) and that this License constitutes full, one-stop clearance for both the Master ' +
        'Recording and Musical Composition without any obligation for Licensee to pay additional public ' +
        'performance royalties or file PRO cue sheets.',
    },
    {
      title: '3. Usage Restrictions',
      body:
        'Licensee shall NOT: (a) distribute, sell, lease, or make the Track available as a standalone audio file ' +
        'outside the Project; (b) register the Track with YouTube Content ID, Meta Rights Manager, or any ' +
        'audio-fingerprinting system; or (c) ingest, use, or exploit the Track to train, fine-tune, or develop any ' +
        'artificial intelligence or machine-learning model.',
    },
    { title: '4. Creator Warranties & Indemnification', body: warranty },
    {
      title: '5. No Transfer / Single-Project Limit',
      body:
        'This License applies solely to the single Project identified on this Certificate. Use of the Track in any ' +
        'other production, sequel, client campaign, or derivative work requires a separate license.',
    },
    {
      title: '6. Governing Law & Electronic Execution',
      body:
        `This Agreement shall be governed by the laws of the State of ${opts.governingLaw}. Digital payment and ` +
        'issuance of this Certificate constitute binding execution by both parties.',
    },
  ];
}

// ── Merch ────────────────────────────────────────────────────────────────────

export const MERCH_KINDS = ['cd', 'vinyl', 'apparel', 'digital', 'other'] as const;
export type MerchKind = (typeof MERCH_KINDS)[number];

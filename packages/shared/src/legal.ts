/** The one source of truth for the published legal texts (legal/*.md): the version a person accepts. The API requires it by default (CONSENT_TERMS_VERSION / CONSENT_PRIVACY_VERSION); the legal build refuses a text that does not carry it. Change a text -> bump this -> everybody is asked again. */
export const LEGAL_VERSION = '2026-12-16';
export const LEGAL_KINDS = ['privacy', 'terms'] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

-- 0073 country policies (G17) in the API gate, with the per-country age rules (G10). Additive: a length limit on the note.
-- allowed: everything the age and consent gate allows; limited: no Stars purchases (invoices), the rest works; blocked: the API refuses every
-- gated route (the data rights stay open: deletion, export, moderation appeal). The gate reads core.country_mode and core.age_ok(id, purchase).
alter table core.country_policies add constraint country_policies_note_ck check (note is null or char_length(note) <= 300);

# Support Agent Portal v1 (Supabase)

This is the agent-facing portal only.

## What this site includes

- Agent login
- Agent Inbox
- Open / Assigned to Me / status filters
- Category filter
- Case cards with case number, status badge, subject, customer, category, and assigned agent
- Case assignment
- Start Work button that disables once work has started/assigned
- Awaiting Info button
- Clickable status badge/dropdown in the open case view
- Reply to Customer portal-message popup
- Reply attachments
- Internal notes
- Resolution notes
- Re-open resolved cases
- Settings > Agents
- Portal-only messages. Real outgoing email is not enabled in this version.
- No desktop notifications.

## Files to upload to the agent GitHub repository

Upload these files to the root of your agent portal repository:

- `index.html`
- `config.js`
- `app-agent-v1.js`
- `styles-agent-v1.css`
- `backend-patch-split-v1.sql`
- `README.md`

## Supabase patch

Run `backend-patch-split-v1.sql` once in Supabase SQL Editor. It is safe to run again if needed.

The customer and agent portals use the same Supabase project, so you only need to run the patch once.

## Important note

The customer portal and agent portal are separate websites, but they use the same Supabase backend. A request raised in the customer portal should appear in this agent portal.

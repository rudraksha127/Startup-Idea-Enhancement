-- Team invitations without email delivery.
-- An admin invites someone; AgencyOS stores the member as 'invited' with the SHA-256 of a
-- one-time token. The admin shares the link themselves; the invitee sets a password, which
-- activates the account and clears the token. Invited members cannot sign in.

alter table public.users
  add column status             text not null default 'active',
  add column invite_token_hash  text,
  add column invite_expires_at  timestamptz;

alter table public.users
  add constraint users_status_check check (status in ('active', 'invited')),
  add constraint users_invite_consistency check (
    (status = 'invited' and invite_token_hash is not null and invite_expires_at is not null)
    or (status = 'active' and invite_token_hash is null)
  );

create unique index users_invite_token_unique on public.users (invite_token_hash) where invite_token_hash is not null;

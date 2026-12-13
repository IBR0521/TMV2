-- A phone that is an app, not a browser tab.
--
-- Web Push works by the browser handing out an address and a pair of keys,
-- and anybody with the carrier's VAPID keypair can post to that address. No
-- account, no SDK — which is why phase 4c chose it.
--
-- An Android app cannot use it. There is no browser to hand out an address,
-- and Android delivers push through Firebase Cloud Messaging or not at all.
-- FCM gives a token instead: one opaque string, no keys, posted to Google's
-- endpoint with a service account behind it. Agreed on 13 December 2026 as
-- the one exception to rule 5's ban on Firebase, for this and nothing else.
--
-- So a device row is now one of two kinds, and the sender decides by looking
-- at the row rather than by guessing from the shape of the address.
--
-- endpoint holds the address either way — an FCM token is an address, and
-- giving it a column of its own would mean every query asking which column to
-- read. The keys are what differ, so they become nullable and a check keeps
-- each kind honest about what it must carry.

alter table public.push_subscriptions
  add column kind text not null default 'web' check (kind in ('web', 'fcm'));

comment on column public.push_subscriptions.kind is
  'web: a browser, addressed with VAPID and its own keys. fcm: the installed '
  'Android app, addressed with a token through Firebase Cloud Messaging.';

alter table public.push_subscriptions
  alter column p256dh drop not null,
  alter column auth drop not null;

-- A web row without its keys cannot be encrypted to, and an FCM row with
-- keys is somebody confusing the two. Both are bugs, and the database is the
-- cheapest place to find them.
alter table public.push_subscriptions
  add constraint push_subscriptions_keys_match_kind check (
    (kind = 'web' and p256dh is not null and auth is not null)
    or (kind = 'fcm' and p256dh is null and auth is null)
  );

comment on constraint push_subscriptions_keys_match_kind on public.push_subscriptions is
  'A browser subscription carries its keys; an app token does not have any.';

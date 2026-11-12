-- Local dev seed. Entities are created per user by the on_auth_user_created_seed_entities trigger.
insert into public.allowed_emails (email) values ('nicholas.hegeman@gmail.com')
on conflict do nothing;

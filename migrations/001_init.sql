create table rooms (
  id text primary key,
  code text not null unique,
  name text not null,
  host_name text not null,
  host_token text not null,
  deadline timestamptz not null,
  status text not null default 'open',
  mix_note text,
  mix_error text,
  mix_attempts integer not null default 0,
  created_at timestamptz not null default now()
);

create table members (
  id text primary key,
  room_id text not null references rooms (id) on delete cascade,
  name text not null,
  token text not null unique,
  created_at timestamptz not null default now()
);

create table songs (
  id text primary key,
  room_id text not null references rooms (id) on delete cascade,
  member_id text not null references members (id) on delete cascade,
  title text not null,
  artist text not null,
  bytes integer not null,
  duration_sec double precision,
  audio bytea not null,
  created_at timestamptz not null default now()
);

create table mixes (
  room_id text primary key references rooms (id) on delete cascade,
  audio bytea not null,
  mime text not null,
  bytes integer not null,
  duration_sec double precision not null,
  report text not null,
  created_at timestamptz not null default now()
);

create index songs_room_idx on songs (room_id, created_at);
create index members_room_idx on members (room_id);

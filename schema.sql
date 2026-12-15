CREATE SCHEMA IF NOT EXISTS community;
CREATE TABLE IF NOT EXISTS community.sites (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(48) NOT NULL UNIQUE
);
INSERT INTO community.sites(name) SELECT '松柏社区' WHERE NOT EXISTS (SELECT FROM community.sites);
CREATE TABLE IF NOT EXISTS community.accounts (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username varchar(40) UNIQUE NOT NULL,
  name varchar(24) NOT NULL,
  password_hash text NOT NULL,
  root boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS community.memberships (
  account integer REFERENCES community.accounts,
  site integer REFERENCES community.sites,
  role text NOT NULL CHECK (role IN ('admin','staff')),
  PRIMARY KEY (account, site)
);
CREATE TABLE IF NOT EXISTS community.sessions (
  digest bytea PRIMARY KEY,
  account integer NOT NULL REFERENCES community.accounts,
  expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS community.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor integer NOT NULL REFERENCES community.accounts,
  site integer REFERENCES community.sites,
  action text NOT NULL,
  target integer,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS community.residents (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(24) NOT NULL,
  sex text NOT NULL CHECK (sex IN ('男','女')),
  age integer NOT NULL CHECK (age BETWEEN 1 AND 125),
  area varchar(24) NOT NULL,
  living text NOT NULL CHECK (living IN ('其他','与子女同住','与配偶同住','独居','未登记')),
  registered date NOT NULL,
  contact varchar(40) NOT NULL DEFAULT '',
  phone varchar(24) NOT NULL DEFAULT '',
  avatar integer,
  token text UNIQUE
);
CREATE TABLE IF NOT EXISTS community.entries (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  resident integer NOT NULL REFERENCES community.residents,
  kind text NOT NULL CHECK (kind IN ('问诊','评定','治疗','走访')),
  title varchar(60) NOT NULL,
  body varchar(3000) NOT NULL,
  author varchar(24) NOT NULL,
  at timestamp NOT NULL,
  visible boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS community_timeline ON community.entries(resident,at DESC,id DESC);
ALTER TABLE community.residents ADD COLUMN IF NOT EXISTS site integer REFERENCES community.sites;
UPDATE community.residents SET site=(SELECT min(id) FROM community.sites) WHERE site IS NULL;
ALTER TABLE community.residents ALTER COLUMN site SET NOT NULL;
CREATE INDEX IF NOT EXISTS residents_site ON community.residents(site,id);
ALTER TABLE community.entries ADD COLUMN IF NOT EXISTS creator integer REFERENCES community.accounts;

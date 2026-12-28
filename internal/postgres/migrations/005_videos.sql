ALTER TABLE community.residents ADD CONSTRAINT residents_id_site UNIQUE(id,site);
CREATE TABLE community.videos (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 site integer NOT NULL REFERENCES community.sites,
 title varchar(80) NOT NULL,
 description varchar(500) NOT NULL DEFAULT '',
 category varchar(24) NOT NULL DEFAULT '八段锦',
 recorded date NOT NULL,
 creator integer NOT NULL REFERENCES community.accounts,
 upload_key text NOT NULL UNIQUE,
 upload_session text NOT NULL DEFAULT '',
 upload_expires timestamptz,
 upload_complete boolean NOT NULL DEFAULT false,
 expected_size bigint NOT NULL CHECK(expected_size>0),
 file_id text UNIQUE,
 task_id text NOT NULL DEFAULT '',
 media_path text NOT NULL DEFAULT '',
 cover_path text NOT NULL DEFAULT '',
 duration double precision NOT NULL DEFAULT 0,
 size_bytes bigint NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'uploading' CHECK(state IN ('uploading','processing','ready','failed','deleting','deleted')),
 error varchar(160) NOT NULL DEFAULT '',
 attempts integer NOT NULL DEFAULT 0,
 next_check timestamptz NOT NULL DEFAULT now(),
 created timestamptz NOT NULL DEFAULT now(),
 updated timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,site)
);
CREATE TABLE community.video_residents (
 video integer NOT NULL,
 resident integer NOT NULL,
 site integer NOT NULL,
 visible boolean NOT NULL DEFAULT false,
 confirmed_by integer REFERENCES community.accounts,
 confirmed_at timestamptz,
 PRIMARY KEY(video,resident),
 FOREIGN KEY(video,site) REFERENCES community.videos(id,site),
 FOREIGN KEY(resident,site) REFERENCES community.residents(id,site)
);
CREATE INDEX video_resident_list ON community.video_residents(resident,video DESC);
CREATE INDEX videos_site_list ON community.videos(site,id DESC) WHERE state<>'deleted';
CREATE INDEX videos_pending ON community.videos(next_check) WHERE state IN ('uploading','processing','deleting');

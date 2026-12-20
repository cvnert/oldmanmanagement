ALTER TABLE community.residents ADD COLUMN tags text[] NOT NULL DEFAULT '{}'
 CHECK(cardinality(tags)<=10);

CREATE TABLE community.measurements (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 resident integer NOT NULL REFERENCES community.residents,
 at timestamp NOT NULL,
 systolic integer CHECK(systolic>0),
 diastolic integer CHECK(diastolic>0),
 glucose numeric(7,2) CHECK(glucose>0),
 timing text NOT NULL DEFAULT '' CHECK(timing IN ('','空腹','餐前','餐后2小时','随机','其他')),
 pulse integer CHECK(pulse>0),
 weight numeric(7,2) CHECK(weight>0),
 note varchar(300) NOT NULL DEFAULT '',
 author integer NOT NULL REFERENCES community.accounts,
 visible boolean NOT NULL DEFAULT false,
 CHECK ((systolic IS NULL) = (diastolic IS NULL)),
 CHECK (systolic>diastolic),
 CHECK ((glucose IS NULL) = (timing='')),
 CHECK (num_nonnulls(systolic,glucose,pulse,weight)>0)
);
CREATE INDEX measurement_history ON community.measurements(resident,at DESC,id DESC);
CREATE INDEX site_activity ON community.entries(at DESC, resident);

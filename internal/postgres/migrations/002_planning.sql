CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE community.residents ADD COLUMN birthday date;

CREATE TABLE community.devices (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 resident int NOT NULL REFERENCES community.residents,
 label varchar(32) NOT NULL,
 secret bytea UNIQUE NOT NULL,
 paired boolean NOT NULL DEFAULT false,
 expires timestamptz NOT NULL
);
CREATE INDEX devices_owner ON community.devices(resident);

CREATE TABLE community.services (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 site int NOT NULL REFERENCES community.sites,
 name varchar(40) NOT NULL,
 description varchar(240) NOT NULL,
 minutes int NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
 enabled boolean NOT NULL DEFAULT true,
 UNIQUE(site,name)
);

-- One account may serve several communities. Times use Beijing wall clock.
CREATE TABLE community.caregivers (
 site int NOT NULL REFERENCES community.sites,
 account int NOT NULL REFERENCES community.accounts,
 enabled boolean NOT NULL DEFAULT true,
 opens int NOT NULL DEFAULT 0,
 closes int NOT NULL DEFAULT 1440,
 weekdays int[] NOT NULL,
 holidays date[] NOT NULL,
 buffer int NOT NULL CHECK (buffer BETWEEN 0 AND 240),
 services int[] NOT NULL,
 residents int[] NOT NULL,
 CHECK (0 <= opens AND opens < closes AND closes <= 1440),
 PRIMARY KEY(site,account)
);

CREATE TABLE community.appointments (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 resident int NOT NULL REFERENCES community.residents,
 worker int NOT NULL REFERENCES community.accounts,
 service int NOT NULL REFERENCES community.services,
 title varchar(40) NOT NULL,
 starts timestamp NOT NULL,
 ends timestamp NOT NULL,
 busy_until timestamp NOT NULL,
 address varchar(160) NOT NULL,
 note varchar(500) NOT NULL,
 state text NOT NULL DEFAULT '待服务' CHECK(state IN ('待服务','服务中','已完成','已取消','已爽约')),
 CHECK (starts < ends AND ends <= busy_until),
 EXCLUDE USING gist (worker WITH =, tsrange(starts,busy_until,'[)') WITH &&)
 WHERE (state IN ('待服务','服务中'))
);
CREATE INDEX appointments_owner ON community.appointments(resident,starts);
CREATE UNIQUE INDEX one_active_visit ON community.appointments(worker) WHERE state='服务中';
CREATE TABLE community.appointment_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 appointment int NOT NULL REFERENCES community.appointments,
 actor text NOT NULL,
 action text NOT NULL,
 details jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX appointment_logs_visit ON community.appointment_logs(appointment,id DESC);
ALTER TABLE community.entries DROP CONSTRAINT entries_kind_check;
ALTER TABLE community.entries ADD CONSTRAINT entries_kind_check CHECK(kind IN ('问诊','评定','治疗','走访','预约'));

CREATE TABLE community.reminders (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 resident int NOT NULL REFERENCES community.residents,
 owner text NOT NULL,
 kind varchar(16) NOT NULL,
 title varchar(60) NOT NULL,
 note varchar(300) NOT NULL,
 first_day date NOT NULL,
 last_day date,
 frequency text NOT NULL CHECK(frequency IN ('一次','每天','每周','每月','每年')),
 times text[] NOT NULL,
 active boolean NOT NULL DEFAULT true,
 retired boolean NOT NULL DEFAULT false,
 since timestamp NOT NULL DEFAULT date_trunc('minute',now() AT TIME ZONE 'Asia/Shanghai'),
 CHECK(last_day IS NULL OR last_day>=first_day)
);
CREATE INDEX reminder_owner ON community.reminders(resident);
CREATE TABLE community.reminder_events (
 reminder int NOT NULL REFERENCES community.reminders,
 due timestamp NOT NULL,
 snooze timestamp,
 completed timestamp,
 confirmed_by text,
 PRIMARY KEY(reminder,due)
);

CREATE FUNCTION community.sync_birthday() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.birthday IS NOT DISTINCT FROM OLD.birthday THEN RETURN NEW; END IF;
 UPDATE community.reminders SET retired=true WHERE resident=NEW.id AND owner='system';
 IF NEW.birthday IS NOT NULL THEN
   INSERT INTO community.reminders(resident,owner,kind,title,note,first_day,frequency,times,since)
   VALUES(NEW.id,'system','生日','生日快乐','祝您健康常伴，天天开心！',NEW.birthday,'每年',ARRAY['08:00'],(now() AT TIME ZONE 'Asia/Shanghai')::date);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER birthdays AFTER INSERT OR UPDATE OF birthday ON community.residents
 FOR EACH ROW EXECUTE FUNCTION community.sync_birthday();

-- Compute occurrences from the rule. No timer state is lost on process restart.
CREATE FUNCTION community.occurs(r community.reminders, moment timestamp) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
 SELECT r.active AND NOT r.retired AND moment>=r.since AND moment::date>=r.first_day
 AND (r.last_day IS NULL OR moment::date<=r.last_day)
 AND to_char(moment,'HH24:MI')=ANY(r.times) AND date_trunc('minute',moment)=moment
 AND CASE r.frequency
 WHEN '一次' THEN moment::date=r.first_day
 WHEN '每天' THEN true
 WHEN '每周' THEN (moment::date-r.first_day)%7=0
 WHEN '每月' THEN extract(day from moment)=extract(day from r.first_day)
 WHEN '每年' THEN to_char(moment,'MM-DD')=to_char(r.first_day,'MM-DD') END
$$;

-- Reuse the identical time-window predicate for availability and booking.
CREATE FUNCTION community.available(c community.caregivers, t timestamp, duration int, skip_id int)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT c.enabled AND t>now() AT TIME ZONE 'Asia/Shanghai'
 AND extract(isodow FROM t)::int=ANY(c.weekdays) AND NOT t::date=ANY(c.holidays)
 AND t>=t::date+c.opens*interval '1 minute'
 AND t+duration*interval '1 minute'<=t::date+c.closes*interval '1 minute'
 AND NOT EXISTS (SELECT FROM community.appointments a WHERE a.worker=c.account
 AND a.id<>skip_id AND a.state IN ('待服务','服务中')
 AND tsrange(a.starts,a.busy_until,'[)') && tsrange(t,t+(duration+c.buffer)*interval '1 minute','[)'))
$$;

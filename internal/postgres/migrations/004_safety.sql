ALTER TABLE community.devices ADD COLUMN personal boolean NOT NULL DEFAULT false;
CREATE TABLE community.safety (
 resident int PRIMARY KEY REFERENCES community.residents,
 enabled boolean NOT NULL DEFAULT false,
 deadline time NOT NULL DEFAULT '10:00',
 pause_until date,
 reason varchar(80) NOT NULL DEFAULT ''
);
CREATE TABLE community.safety_days (
 resident int REFERENCES community.residents,
 day date NOT NULL,
 deadline time NOT NULL,
 status text NOT NULL DEFAULT '待签到',
 confirmed timestamp,
 PRIMARY KEY(resident,day)
);
CREATE TABLE community.safety_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 resident int NOT NULL,
 day date NOT NULL,
 actor text NOT NULL,
 owner text NOT NULL,
 result text NOT NULL,
 note varchar(300) NOT NULL,
 created timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Shanghai'),
 FOREIGN KEY(resident,day) REFERENCES community.safety_days
);
CREATE INDEX safety_events_day ON community.safety_events(resident,day,id);
CREATE VIEW community.safety_clock AS SELECT now() AT TIME ZONE 'Asia/Shanghai' AS local_now;

-- One outstanding, explicitly requested reminder per device.
CREATE TABLE community.safety_subscription (
 device bigint PRIMARY KEY REFERENCES community.devices ON DELETE CASCADE,
 openid text NOT NULL,
 personal boolean NOT NULL,
 requested timestamptz NOT NULL DEFAULT now(),
 attempted timestamptz,
 sent boolean NOT NULL DEFAULT false
);

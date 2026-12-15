-- $1 community, $2 bound resident, $3 caregiver, $4 administrator, $5 owner
WITH clock AS (SELECT now() AT TIME ZONE 'Asia/Shanghai' AS local_now),
people AS (
 SELECT p.id,p.name,p.area,p.phone,p.contact FROM community.residents p
 WHERE p.site=$1 AND ($2=0 OR p.id=$2)
 AND ($3=0 OR EXISTS(SELECT FROM community.caregivers c
 WHERE c.account=$3 AND c.site=$1 AND p.id=ANY(c.residents))
 OR EXISTS(SELECT FROM community.appointments a WHERE a.worker=$3 AND a.resident=p.id AND a.state IN ('待服务','服务中')))
),
rules AS (
 SELECT r.*,p.name AS person,($4 OR r.owner=$5) AND r.owner<>'system' AS editable
 FROM community.reminders r JOIN people p ON p.id=r.resident
),
slots AS (
 SELECT r.id,day::date+t::time AS due FROM rules r,clock,
 LATERAL generate_series(local_now::date-6,local_now::date,interval '1 day') day,
 LATERAL unnest(r.times) t
 WHERE r.active AND NOT r.retired
 UNION
 SELECT e.reminder,e.due FROM community.reminder_events e JOIN rules r ON r.id=e.reminder
 WHERE e.completed IS NOT NULL
),
events AS (
 SELECT r.id,r.resident,p.name AS person,r.kind,r.title,r.note,s.due,e.snooze,e.completed,e.confirmed_by
 FROM slots s JOIN community.reminders r ON r.id=s.id JOIN people p ON p.id=r.resident
 LEFT JOIN community.reminder_events e ON e.reminder=s.id AND e.due=s.due
 WHERE e.completed IS NOT NULL OR community.occurs(r,s.due)
 ORDER BY s.due DESC
),
visits AS (
 SELECT a.*,p.name AS person,u.name AS caregiver,
 (SELECT json_agg(json_build_object('action',l.action,'actor',l.actor,'at',l.created AT TIME ZONE 'Asia/Shanghai',
 'start',l.details->>'starts','worker',l.details->>'caregiver','reason',CASE WHEN l.action<>'已完成' OR $2=0 THEN l.details->>'reason' END) ORDER BY l.id DESC)
 FROM community.appointment_logs l WHERE l.appointment=a.id) AS history
 FROM community.appointments a JOIN community.residents p ON p.id=a.resident JOIN community.accounts u ON u.id=a.worker
 WHERE p.site=$1 AND ($2=0 OR a.resident=$2) AND ($3=0 OR a.worker=$3) ORDER BY starts
)
SELECT json_build_object(
 'now',local_now,
 'people',coalesce((SELECT json_agg(p ORDER BY p.id) FROM people p),'[]'),
 'rules',coalesce((SELECT json_agg(to_jsonb(r)-'owner' ORDER BY id DESC) FROM rules r WHERE NOT retired),'[]'),
 'events',coalesce((SELECT json_agg(e) FROM events e),'[]'),
 'visits',coalesce((SELECT json_agg(v) FROM visits v),'[]'),
 'services',coalesce((SELECT json_agg(s ORDER BY id) FROM community.services s WHERE site=$1 AND ($4 OR enabled)),'[]'),
 'workers',coalesce((SELECT json_agg(json_build_object('id',a.id,'name',a.name,'username',a.username,'config',c) ORDER BY a.id)
 FROM community.accounts a JOIN community.memberships m ON m.account=a.id
 LEFT JOIN community.caregivers c ON c.account=a.id AND c.site=m.site
 WHERE $4 AND m.site=$1 AND m.role='staff' AND a.enabled),'[]')
) FROM clock

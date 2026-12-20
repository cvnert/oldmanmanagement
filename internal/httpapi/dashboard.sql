-- $1 current community, $2 user, $3 platform administrator, $4 aggregate all authorized communities
WITH clock AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS today),
allowed AS (
 SELECT s.id,s.name FROM community.sites s
 LEFT JOIN community.memberships m ON m.site=s.id AND m.account=$2
 WHERE (s.id=$1 OR $4) AND ($3 OR m.role='admin' OR (m.role='staff' AND NOT EXISTS(
 SELECT FROM community.caregivers c WHERE c.site=s.id AND c.account=$2)))
),
people AS (
 SELECT p.id,p.name,p.tags,p.site,s.name AS community FROM community.residents p JOIN allowed s ON s.id=p.site
),
recent AS (
 SELECT e.id,e.kind,e.title,e.at,e.author,p.name,p.site,p.community,p.id AS resident
 FROM community.entries e JOIN people p ON p.id=e.resident,clock
 WHERE e.at>=today-29 AND e.at<today+1
),
daily AS (SELECT at::date AS day,count(*) AS n FROM recent GROUP BY 1),
tasks AS (
 SELECT a.starts AS due,a.title,a.state,p.name,p.site,p.community,p.id AS resident
 FROM community.appointments a JOIN people p ON p.id=a.resident,clock
 WHERE a.state IN ('待服务','服务中') AND a.starts>=today AND a.starts<today+1
 UNION ALL
 SELECT coalesce(e.snooze,today+t::time),r.title,'待确认',p.name,p.site,p.community,p.id
 FROM community.reminders r JOIN people p ON p.id=r.resident CROSS JOIN clock
 CROSS JOIN LATERAL unnest(r.times) t
 LEFT JOIN community.reminder_events e ON e.reminder=r.id AND e.due=today+t::time
 WHERE community.occurs(r,today+t::time) AND e.completed IS NULL
)
SELECT json_build_object(
 'day',today,
 'sites',(SELECT count(*) FROM allowed),
 'people',(SELECT count(*) FROM people),
 'focus',(SELECT count(*) FROM people WHERE '重点关注'=ANY(tags)),
 'measurements',(SELECT count(*) FROM community.measurements h JOIN people p ON h.resident=p.id WHERE h.at>=today AND h.at<today+1),
 'pending',(SELECT count(*) FROM tasks),
 'tasks',coalesce((SELECT json_agg(t ORDER BY due) FROM (SELECT * FROM tasks ORDER BY due LIMIT 6) t),'[]'),
 'trend',(SELECT json_agg(coalesce(n,0) ORDER BY idx) FROM generate_series(0,29) idx LEFT JOIN daily d ON d.day=today-29+idx),
 'kinds',coalesce((SELECT json_object_agg(kind,n) FROM (SELECT kind,count(*) n FROM recent GROUP BY kind) k),'{}'),
 'latest',coalesce((SELECT json_agg(t ORDER BY at DESC,id DESC) FROM (SELECT * FROM recent ORDER BY at DESC,id DESC LIMIT 6) t),'[]')
) FROM clock

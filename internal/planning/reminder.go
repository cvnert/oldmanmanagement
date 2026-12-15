package planning

import (
	"context"
	"sort"
	"strings"
	"time"
)

func (s Scope) remind(ctx context.Context, in Command) (int, error) {
	id := in.ID
	if in.Action == "done" || in.Action == "later" {
		tag, err := s.DB.Exec(ctx, `INSERT INTO community.reminder_events(reminder,due,snooze,completed,confirmed_by)
 SELECT id,$3::text::timestamp,CASE WHEN NOT $4 THEN local_now+interval '10 minutes' END,
 CASE WHEN $4 THEN local_now END, CASE WHEN $4 THEN $5::text END
 FROM community.reminders r,(SELECT now() AT TIME ZONE 'Asia/Shanghai' AS local_now) t
 WHERE id=$1 AND resident=$2 AND community.occurs(r,$3::text::timestamp)
 AND $3::text::timestamp<=local_now AND $3::text::timestamp>=local_now::date-6
 ON CONFLICT(reminder,due) DO UPDATE SET completed=excluded.completed,confirmed_by=excluded.confirmed_by,snooze=excluded.snooze
 WHERE community.reminder_events.completed IS NULL`, id, in.Resident, in.Due, in.Action == "done", s.Actor)
		if err == nil && tag.RowsAffected() != 1 {
			return 0, Conflict
		}
		return id, err
	}
	if id != 0 {
		tag, err := s.DB.Exec(ctx, `UPDATE community.reminders SET retired=$5,active=$6,
 since=CASE WHEN $6 THEN date_trunc('minute',now() AT TIME ZONE 'Asia/Shanghai') ELSE since END
 WHERE id=$1 AND resident=$2 AND (owner=$3 OR $4) AND owner<>'system' AND NOT retired`,
			id, in.Resident, s.Owner, s.Admin, in.Action == "remove" || in.Action == "rule", in.Action == "resume")
		if err != nil {
			return 0, err
		}
		if tag.RowsAffected() != 1 {
			return 0, Invalid
		}
	}
	if in.Action != "rule" {
		if id <= 0 {
			return 0, Invalid
		}
		return id, nil
	}
	if strings.TrimSpace(in.Title) == "" || len(in.Times) == 0 || len(in.Times) > 24 {
		return 0, Invalid
	}
	sort.Strings(in.Times)
	for i, t := range in.Times {
		v, err := time.Parse("15:04", t)
		if err != nil || v.Format("15:04") != t || i > 0 && t == in.Times[i-1] {
			return 0, Invalid
		}
	}
	err := s.DB.QueryRow(ctx, `INSERT INTO community.reminders(resident,owner,kind,title,note,first_day,last_day,frequency,times)
 SELECT $1,$2,$3,$4,$5,$6::text::date,nullif($7,'')::date,$8,$9
 WHERE ($8<>'一次' OR $6::text::date+$10::text::time>=date_trunc('minute',now() AT TIME ZONE 'Asia/Shanghai'))
 AND (nullif($7,'') IS NULL OR $7::text::date>=(now() AT TIME ZONE 'Asia/Shanghai')::date) RETURNING id`,
		in.Resident, s.Owner, in.Kind, in.Title, in.Note, in.First, in.Last, in.Frequency, in.Times, in.Times[len(in.Times)-1]).Scan(&id)
	return id, err
}

package planning

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"
)

func (s Scope) visit(ctx context.Context, in Command) (int, error) {
	id := in.ID
	action := "预约"
	if id != 0 {
		var state string
		var started bool
		err := s.DB.QueryRow(ctx, `SELECT state,starts<=now() AT TIME ZONE 'Asia/Shanghai'
 FROM community.appointments WHERE id=$1 AND resident=$2 AND ($3=0 OR worker=$3) FOR UPDATE`, id, in.Resident, s.Worker).Scan(&state, &started)
		if err != nil {
			return 0, err
		}
		if in.Action == "finish" {
			if state != "服务中" || s.Resident != 0 || strings.TrimSpace(in.Reason) == "" {
				return 0, Invalid
			}
		} else if state != "待服务" {
			return 0, Conflict
		}
		if in.Action == "book" {
			action = "改期"
		}
		if in.Action == "start" || in.Action == "absent" {
			if !started || s.Resident != 0 {
				return 0, Invalid
			}
		}
	} else if in.Action != "book" {
		return 0, Invalid
	}

	if in.Action == "book" {
		if !validStart(in.Starts) || strings.TrimSpace(in.Address) == "" || s.Worker != 0 && in.Worker != s.Worker {
			return 0, Invalid
		}
		var title string
		var minutes, buffer int
		err := s.DB.QueryRow(ctx, "SELECT v.name,v.minutes,c.buffer"+candidates+" AND u.id=$5 FOR SHARE OF c,v,u,m", s.Site, in.Service, in.Starts, id, in.Worker).Scan(&title, &minutes, &buffer)
		if err == pgx.ErrNoRows {
			return 0, Conflict
		}
		if err != nil {
			return 0, err
		}
		args := []any{in.Resident, in.Worker, in.Service, title, in.Starts, minutes, minutes + buffer, in.Address, in.Note}
		query := `INSERT INTO community.appointments(resident,worker,service,title,starts,ends,busy_until,address,note)
 VALUES($1,$2,$3,$4,$5::text::timestamp,$5::text::timestamp+make_interval(mins=>$6),$5::text::timestamp+make_interval(mins=>$7),$8,$9) RETURNING id`
		if id != 0 {
			query = `UPDATE community.appointments SET worker=$2,service=$3,title=$4,starts=$5::text::timestamp,
 ends=$5::text::timestamp+make_interval(mins=>$6),busy_until=$5::text::timestamp+make_interval(mins=>$7),
 address=$8,note=$9 WHERE id=$10 AND resident=$1 RETURNING id`
			args = append(args, id)
		}
		if err := s.DB.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			return 0, err
		}
	} else {
		action = map[string]string{"cancel": "已取消", "start": "服务中", "finish": "已完成", "absent": "已爽约"}[in.Action]
		if _, err := s.DB.Exec(ctx, "UPDATE community.appointments SET state=$1 WHERE id=$2", action, id); err != nil {
			return 0, err
		}
		if in.Action == "finish" {
			_, err := s.DB.Exec(ctx, `INSERT INTO community.entries(resident,kind,title,body,author,at,visible,creator)
 SELECT a.resident,'预约',a.title,$2,u.name,now() AT TIME ZONE 'Asia/Shanghai',false,u.id FROM community.appointments a JOIN community.accounts u ON u.id=a.worker WHERE a.id=$1`, id, in.Reason)
			if err != nil {
				return 0, err
			}
		}
	}
	_, err := s.DB.Exec(ctx, `INSERT INTO community.appointment_logs(appointment,actor,action,details)
 SELECT a.id,$2,$3,jsonb_build_object('starts',a.starts,'caregiver',u.name,'reason',$4::text)
 FROM community.appointments a JOIN community.accounts u ON u.id=a.worker WHERE a.id=$1`, id, s.Actor, action, in.Reason)
	return id, err
}

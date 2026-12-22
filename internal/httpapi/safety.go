package httpapi

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
	"unicode/utf8"

	"anyi/internal/planning"
	"anyi/internal/postgres"
)

// Daily rows survive midnight. Multiple server instances can run this job.
func tickSafety(ctx context.Context, db postgres.DB) error {
	_, err := db.Exec(ctx, `INSERT INTO community.safety_days(resident,day,deadline)
 SELECT resident,local_now::date,deadline FROM community.safety,community.safety_clock
 WHERE enabled AND (pause_until IS NULL OR pause_until<local_now::date)
 ON CONFLICT DO NOTHING`)
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, `UPDATE community.safety_days SET status='超时待核实' FROM community.safety_clock
 WHERE status='待签到' AND day+deadline<=local_now`)
	return err
}

func RunSafety(ctx context.Context, db postgres.DB) {
	go runSafetyNotifications(ctx, db)
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		if err := tickSafety(ctx, db); err != nil && ctx.Err() == nil {
			log.Printf("平安守护检查失败 %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

type safetyInput struct {
	LoginCode                                  string
	Resident, Personal                         int
	Enabled                                    bool
	Deadline, Pause, Reason, Result, Note, Day string
}

func (s server) safety(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in safetyInput
	if r.Method == "GET" {
		res, err := safetyList(ctx, s.scope(), 0)
		respondPlan(w, res, err)
		return
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || in.Resident <= 0 {
		respondPlan(w, nil, planning.Invalid)
		return
	}
	// protect wraps writes and their audit record in one transaction.
	err := safetyChange(ctx, s.scope(), in, 0)
	respondPlan(w, map[string]int{"id": in.Resident}, err)
}

const safetyAccess = `r.site=$1 AND ($2::int=0 OR EXISTS(SELECT FROM community.caregivers c WHERE c.site=r.site AND c.account=$2 AND c.enabled AND r.id=ANY(c.residents)))`

func safetyChange(ctx context.Context, p planning.Scope, in safetyInput, device int) error {
	id := in.Resident
	if device != 0 {
		id = p.Resident
	}
	var allowed bool
	err := p.DB.QueryRow(ctx, `SELECT EXISTS(SELECT FROM community.residents r WHERE `+safetyAccess+` AND r.id=$3)`, p.Site, p.Worker, id).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed || utf8.RuneCountInString(in.Note) > 300 {
		return planning.Invalid
	}
	if device == 0 && in.Result == "" {
		if in.Personal != 0 {
			var valid bool
			if err := p.DB.QueryRow(ctx, "SELECT EXISTS(SELECT FROM community.devices WHERE resident=$1 AND id=$2 AND expires>now())", id, in.Personal).Scan(&valid); err != nil {
				return err
			}
			if !valid {
				return planning.Invalid
			}
		}
		if p.Worker != 0 || utf8.RuneCountInString(in.Reason) > 80 {
			return planning.Invalid
		}
		if _, err = time.Parse("15:04", in.Deadline); err != nil {
			return planning.Invalid
		}
		if in.Pause != "" {
			if _, err = time.Parse("2006-01-02", in.Pause); err != nil {
				return planning.Invalid
			}
		}
		_, err = p.DB.Exec(ctx, `INSERT INTO community.safety(resident,enabled,deadline,pause_until,reason) VALUES($1,$2,$3::text::time,nullif($4,'')::date,$5)
 ON CONFLICT(resident) DO UPDATE SET enabled=excluded.enabled,deadline=excluded.deadline,pause_until=excluded.pause_until,reason=excluded.reason`, id, in.Enabled, in.Deadline, in.Pause, in.Reason)
		if err != nil {
			return err
		}
		_, err = p.DB.Exec(ctx, `DELETE FROM community.safety_subscription q USING community.devices d WHERE q.device=d.id AND d.resident=$1 AND (NOT $3::boolean OR q.personal<>(d.id=$2))`, id, in.Personal, in.Enabled)
		if err != nil {
			return err
		}
		_, err = p.DB.Exec(ctx, `UPDATE community.devices SET personal=(id=$2) WHERE resident=$1`, id, in.Personal)
		if err != nil {
			return err
		}
		_, err = p.DB.Exec(ctx, `INSERT INTO community.safety_days(resident,day,deadline,status)
 SELECT resident,local_now::date,deadline,CASE WHEN NOT enabled THEN '未开启' WHEN pause_until>=local_now::date THEN '暂停' ELSE '待签到' END FROM community.safety,community.safety_clock WHERE resident=$1
 ON CONFLICT(resident,day) DO UPDATE SET deadline=excluded.deadline,status=CASE WHEN safety_days.status='跟进中' AND excluded.status='待签到' THEN '跟进中' ELSE excluded.status END WHERE safety_days.confirmed IS NULL`, id)
		return err
	}
	if _, err = time.Parse("2006-01-02", in.Day); err != nil {
		return planning.Invalid
	}
	if device != 0 {
		var personal bool
		err = p.DB.QueryRow(ctx, "SELECT personal FROM community.devices WHERE resident=$1 AND id=$2", id, device).Scan(&personal)
		if err != nil {
			return err
		}
		in.Result = "家属确认"
		if personal {
			in.Result = "本人签到"
		}
		in.Note = ""
	} else {
		switch in.Result {
		case "电话确认", "上门确认", "家属确认", "无法联系", "需要协助", "转交跟进":
		default:
			return planning.Invalid
		}
	}
	pending := in.Result == "无法联系" || in.Result == "需要协助" || in.Result == "转交跟进"
	tag, err := p.DB.Exec(ctx, `UPDATE community.safety_days SET status=CASE WHEN $3 THEN '跟进中' ELSE $4 END,confirmed=CASE WHEN $3 THEN NULL ELSE local_now END FROM community.safety_clock
 WHERE resident=$1 AND day=$2::text::date AND (day=local_now::date OR $5) AND confirmed IS NULL AND status IN ('待签到','超时待核实','跟进中')`, id, in.Day, pending, in.Result, device == 0)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return planning.Conflict
	}
	_, err = p.DB.Exec(ctx, `INSERT INTO community.safety_events(resident,day,owner,actor,result,note) VALUES($1,$2::text::date,$3,$4,$5,$6)`, id, in.Day, p.Owner, p.Actor, in.Result, in.Note)
	return err
}

func safetyList(ctx context.Context, p planning.Scope, device int) (json.RawMessage, error) {
	template := ""
	if device != 0 && wxEnabled() {
		template = os.Getenv("WX_SAFETY_TEMPLATE")
	}
	var data json.RawMessage
	err := p.DB.QueryRow(ctx, `SELECT coalesce(json_agg(item ORDER BY item.name),'[]') FROM (
 SELECT r.id,r.name,r.area,r.living,$5::text AS template,CASE WHEN $4::bigint=0 THEN r.phone END phone,
 coalesce(s.enabled,false) enabled,to_char(coalesce(s.deadline,time '10:00'),'HH24:MI') deadline,
 to_char(s.pause_until,'YYYY-MM-DD') pause,CASE WHEN $4=0 THEN s.reason END reason,
 CASE WHEN d.confirmed IS NULL AND d.status IN ('待签到','超时待核实','跟进中') THEN
 CASE WHEN local_now>=d.day+d.deadline+interval '60 minutes' THEN '请联系家属或安排上门核实'
 WHEN local_now>=d.day+d.deadline+interval '30 minutes' THEN '请管理员协助核实' END END escalation,
 local_now::date::text AS day, to_char(d.confirmed,'HH24:MI') checked,
 CASE WHEN NOT coalesce(s.enabled,false) THEN '未开启' WHEN s.pause_until>=local_now::date THEN '暂停'
 WHEN d.status='待签到' AND local_now>=d.day+d.deadline THEN '超时待核实' ELSE coalesce(d.status,'准备中') END status,
 EXISTS(SELECT FROM community.devices WHERE resident=r.id AND id=$4 AND personal) personal,
 CASE WHEN $4=0 AND $2=0 THEN (SELECT json_agg(json_build_object('id',id,'label',label,'personal',personal)) FROM community.devices WHERE resident=r.id AND expires>now()) END devices,
 CASE WHEN $4=0 THEN (SELECT string_agg(a.name,'、') FROM community.caregivers c JOIN community.accounts a ON a.id=c.account WHERE c.site=r.site AND c.enabled AND r.id=ANY(c.residents)) END worker,
 (SELECT coalesce(json_agg(h ORDER BY h.day DESC),'[]') FROM (
 SELECT x.day::text AS day,CASE WHEN x.status='待签到' AND local_now>=x.day+x.deadline THEN '超时待核实' ELSE x.status END AS status,to_char(x.confirmed,'HH24:MI') checked,
 CASE WHEN $4=0 THEN (SELECT json_agg(json_build_object('actor',actor,'at',to_char(created,'MM-DD HH24:MI'),'result',result,'note',note) ORDER BY id DESC) FROM community.safety_events WHERE resident=r.id AND day=x.day) END events
 FROM community.safety_days x WHERE x.resident=r.id AND (x.day>=local_now::date-61 OR x.status IN ('超时待核实','跟进中'))) h) history
 FROM community.residents r CROSS JOIN community.safety_clock LEFT JOIN community.safety s ON s.resident=r.id LEFT JOIN community.safety_days d ON d.resident=r.id AND d.day=local_now::date
 WHERE `+safetyAccess+` AND ($3::int=0 OR r.id=$3)
 ) item`, p.Site, p.Worker, p.Resident, device, template).Scan(&data)
	return data, err
}

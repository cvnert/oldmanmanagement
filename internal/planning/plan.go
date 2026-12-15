package planning

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"anyi/internal/postgres"
)

type Scope struct {
	DB                     postgres.DB
	Site, Resident, Worker int
	Admin                  bool
	Owner, Actor           string
}

type Command struct {
	Action                                                        string
	ID, Resident, Worker, Service, Minutes, Opens, Closes, Buffer int
	Name, Description, Address, Note, Starts, Reason              string
	Kind, Title, First, Last, Frequency, Due                      string
	Enabled                                                       bool
	Times, Holidays                                               []string
	Services, Residents, Weekdays                                 []int
}

var Invalid = errors.New("请检查填写的内容或操作权限")
var Conflict = errors.New("安排已变更或该时段不可用，请刷新后重试")

//go:embed board.sql
var board string

func (s Scope) Board(ctx context.Context) (json.RawMessage, error) {
	var result json.RawMessage
	err := s.DB.QueryRow(ctx, board, s.Site, s.Resident, s.Worker, s.Admin, s.Owner).Scan(&result)
	return result, err
}

const candidates = ` FROM community.caregivers c
 JOIN community.accounts u ON u.id=c.account AND u.enabled
 JOIN community.memberships m ON m.account=u.id AND m.site=c.site AND m.role='staff'
 JOIN community.services v ON v.site=c.site AND v.id=ANY(c.services) AND v.enabled
 WHERE c.site=$1 AND v.id=$2 AND community.available(c,$3::text::timestamp,v.minutes,$4)`

func (s Scope) Available(ctx context.Context, in Command) (json.RawMessage, error) {
	var result json.RawMessage
	if !validStart(in.Starts) {
		return nil, Invalid
	}
	err := s.DB.QueryRow(ctx, `SELECT coalesce(json_agg(json_build_object('id',u.id,'name',u.name) ORDER BY u.id),'[]')`+candidates+
		` AND ($5=0 OR c.account=$5) AND ($4=0 OR EXISTS(SELECT FROM community.appointments a
 JOIN community.residents p ON p.id=a.resident WHERE a.id=$4 AND p.site=$1 AND ($6=0 OR a.resident=$6) AND ($5=0 OR a.worker=$5)))`,
		s.Site, in.Service, in.Starts, in.ID, s.Worker, s.Resident).Scan(&result)
	return result, err
}

func validStart(t string) bool {
	_, err := time.Parse("2006-01-02T15:04", t)
	return err == nil
}

func (s Scope) Apply(ctx context.Context, in Command) (int, error) {
	switch in.Action {
	case "service", "worker", "unassign":
		if !s.Admin {
			return 0, Invalid
		}
		return s.configure(ctx, in)
	}
	if in.Resident <= 0 || s.Resident != 0 && s.Resident != in.Resident {
		return 0, Invalid
	}
	var ok bool
	err := s.DB.QueryRow(ctx, `SELECT EXISTS(SELECT FROM community.residents p WHERE p.id=$1 AND p.site=$2 AND
 ($3=0 OR EXISTS(SELECT FROM community.caregivers WHERE site=$2 AND account=$3 AND p.id=ANY(residents))
 OR EXISTS(SELECT FROM community.appointments WHERE worker=$3 AND resident=p.id AND state IN ('待服务','服务中'))))`, in.Resident, s.Site, s.Worker).Scan(&ok)
	if err != nil {
		return 0, err
	}
	if !ok {
		return 0, Invalid
	}
	switch in.Action {
	case "book", "cancel", "start", "finish", "absent":
		return s.visit(ctx, in)
	case "rule", "pause", "resume", "remove", "done", "later":
		return s.remind(ctx, in)
	}
	return 0, Invalid
}

func (s Scope) configure(ctx context.Context, in Command) (int, error) {
	if in.Action == "unassign" {
		tag, err := s.DB.Exec(ctx, `DELETE FROM community.caregivers c WHERE site=$1 AND account=$2
 AND NOT EXISTS(SELECT FROM community.appointments a JOIN community.residents p ON p.id=a.resident
 WHERE p.site=c.site AND a.worker=c.account AND a.state IN ('待服务','服务中'))`, s.Site, in.Worker)
		if err == nil && tag.RowsAffected() != 1 {
			return 0, Conflict
		}
		return in.Worker, err
	}
	if in.Action == "service" {
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return 0, Invalid
		}
		var id int
		err := s.DB.QueryRow(ctx, `WITH updated AS (
 UPDATE community.services SET name=$1,description=$2,minutes=$3,enabled=$4 WHERE site=$5 AND id=$6 RETURNING id),
 added AS (INSERT INTO community.services(name,description,minutes,enabled,site)
 SELECT $1,$2,$3,$4,$5 WHERE $6=0 RETURNING id)
 SELECT id FROM added UNION ALL SELECT id FROM updated`, name, in.Description, in.Minutes, in.Enabled, s.Site, in.ID).Scan(&id)
		return id, err
	}
	if len(in.Weekdays) == 0 {
		return 0, Invalid
	}
	for _, d := range in.Weekdays {
		if d < 1 || d > 7 {
			return 0, Invalid
		}
	}
	tag, err := s.DB.Exec(ctx, `INSERT INTO community.caregivers(site,account,enabled,opens,closes,buffer,weekdays,holidays,services,residents)
 SELECT $1,$2,$3,$4,$5,$6,$7,coalesce($8::text[],'{}')::date[],coalesce($9::int[],'{}'),coalesce($10::int[],'{}')
 WHERE EXISTS(SELECT FROM community.memberships WHERE site=$1 AND account=$2 AND role='staff')
 AND NOT EXISTS(SELECT unnest($9::int[]) EXCEPT SELECT id FROM community.services WHERE site=$1)
 AND NOT EXISTS(SELECT unnest($10::int[]) EXCEPT SELECT id FROM community.residents WHERE site=$1)
 ON CONFLICT(site,account) DO UPDATE SET enabled=excluded.enabled,opens=excluded.opens,closes=excluded.closes,
 buffer=excluded.buffer,weekdays=excluded.weekdays,holidays=excluded.holidays,services=excluded.services,residents=excluded.residents`,
		s.Site, in.Worker, in.Enabled, in.Opens, in.Closes, in.Buffer, in.Weekdays, in.Holidays, in.Services, in.Residents)
	if err == nil && tag.RowsAffected() != 1 {
		return 0, Invalid
	}
	return in.Worker, err
}

func StaffOwner(id int) string { return fmt.Sprintf("account:%d", id) }
